import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import {
  AudioStoragePort,
  DownloadedMedia,
} from '@/application/ports/audio-storage.port';
import {
  MediaPreparationPort,
  PreparedMedia,
} from '@/application/ports/media-preparation.port';
import { MediaChunkingPort, MediaChunkSet } from '@/application/ports/media-chunking.port';
import { SpeechToTextPort } from '@/application/ports/speech-to-text.port';
import { VisualDescriptionPort } from '@/application/ports/visual-description.port';
import {
  mergeTranscriptionChunks,
  ChunkTranscriptionItem,
} from '@/application/services/transcription-recomposer';
import {
  ProcessTranscriptionTaskInput,
  ProcessTranscriptionTaskSchema,
} from '@/domain/validation/transcription-schemas';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/domain/errors/domain-errors';
import { classifyError } from '@/domain/errors/error-classification';
import { TranscriptionStatus } from '@/domain/enums/transcription-enums';
import { TranscriptionJob, TranscriptionResult } from '@/domain/entities/transcription-job';
import { logStructured } from '@/infrastructure/logging/logger';
import { TranscriptionLeasePort } from '@/application/ports/transcription-lease.port';
import { LeaseHeartbeat } from '@/infrastructure/lease/lease-heartbeat';

export interface ProcessTranscriptionTaskResult {
  success: boolean;
  transcriptionId: string;
  status: TranscriptionStatus;
  idempotent: boolean;
  terminal?: boolean;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  message: string;
}

export interface ProcessTranscriptionTaskConfig {
  chunkDurationSeconds?: number;
  ownerId?: string;
  leaseTtlSeconds?: number;
}

export class ProcessTranscriptionTaskUseCase {
  constructor(
    private readonly repository: TranscriptionRepositoryPort,
    private readonly audioStorage: AudioStoragePort,
    private readonly mediaPreparation: MediaPreparationPort,
    private readonly mediaChunking: MediaChunkingPort,
    private readonly speechToText: SpeechToTextPort,
    private readonly config?: ProcessTranscriptionTaskConfig,
    private readonly leasePort?: TranscriptionLeasePort,
    private readonly visualDescriptionPort?: VisualDescriptionPort
  ) {}

  public async execute(
    input: ProcessTranscriptionTaskInput
  ): Promise<ProcessTranscriptionTaskResult> {
    const parseResult = ProcessTranscriptionTaskSchema.safeParse(input);
    if (!parseResult.success) {
      const details: Record<string, string[]> = {};
      for (const issue of parseResult.error.issues) {
        const path = issue.path.join('.');
        details[path] = details[path] || [];
        details[path].push(issue.message);
      }
      throw new ValidationError('Payload da tarefa de transcrição inválido.', details);
    }

    const { transcriptionId, userId } = parseResult.data;

    // 1. Retrieve the transcription job from repository
    const job = await this.repository.findById(transcriptionId);
    if (!job) {
      throw new NotFoundError('TranscriptionJob', transcriptionId);
    }

    // 2. Validate strict user ownership
    if (job.userId !== userId) {
      const forbiddenErr = new ForbiddenError(
        'Acesso negado: o userId informado não corresponde ao proprietário da transcrição.'
      );
      await this.markJobFailed(job, forbiddenErr.message);
      return {
        success: false,
        transcriptionId: job.id,
        status: 'failed',
        idempotent: false,
        terminal: true,
        error: { code: 'FORBIDDEN', message: forbiddenErr.message },
        message: forbiddenErr.message,
      };
    }

    // 3. Verify that the original object exists in Cloud Storage
    if (!job.audioMetadata?.storageUri) {
      const missingUriMsg = `Nenhuma URI de armazenamento associada à transcrição "${transcriptionId}".`;
      await this.markJobFailed(job, missingUriMsg);
      return {
        success: false,
        transcriptionId: job.id,
        status: 'failed',
        idempotent: false,
        terminal: true,
        error: { code: 'NOT_FOUND', message: missingUriMsg },
        message: missingUriMsg,
      };
    }

    const objectMeta = await this.audioStorage.verifyUploadedObject(
      job.audioMetadata.storageUri
    );
    if (!objectMeta.exists) {
      const notFoundMsg = `Arquivo de áudio não encontrado no Storage: "${job.audioMetadata.storageUri}".`;
      await this.markJobFailed(job, notFoundMsg);
      return {
        success: false,
        transcriptionId: job.id,
        status: 'failed',
        idempotent: false,
        terminal: true,
        error: { code: 'NOT_FOUND', message: notFoundMsg },
        message: notFoundMsg,
      };
    }

    // 4. Idempotency and Lease checks
    // COMPLETED: never download, never call STT, return idempotent success immediately
    if (job.status === 'completed') {
      logStructured({
        severity: 'INFO',
        message: 'Tarefa de transcrição já concluída anteriormente (idempotente)',
        transcriptionId: job.id,
        status: job.status,
        idempotent: true,
      });
      return {
        success: true,
        transcriptionId: job.id,
        status: 'completed',
        idempotent: true,
        message: 'Tarefa já concluída anteriormente (idempotente).',
      };
    }

    let activeOwnerId: string | null = null;
    let heartbeat: LeaseHeartbeat | null = null;

    if (this.leasePort) {
      activeOwnerId =
        this.config?.ownerId ||
        `worker-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

      const leaseResult = await this.leasePort.acquireLease(
        transcriptionId,
        activeOwnerId,
        this.config?.leaseTtlSeconds
      );

      if (!leaseResult.acquired) {
        if (leaseResult.reason === 'already_completed') {
          return {
            success: true,
            transcriptionId: job.id,
            status: 'completed',
            idempotent: true,
            message: 'Tarefa já concluída anteriormente (idempotente).',
          };
        }

        if (leaseResult.reason === 'already_leased') {
          logStructured({
            severity: 'INFO',
            message:
              'Tarefa já possui lease ativo de processamento por outro worker (duplicata descartada)',
            transcriptionId: job.id,
            status: 'processing',
            idempotent: true,
          });
          return {
            success: true,
            transcriptionId: job.id,
            status: 'processing',
            idempotent: true,
            message: 'Tarefa já em processamento por outra execução ativa (lease válido).',
          };
        }
      }

      heartbeat = new LeaseHeartbeat(this.leasePort, transcriptionId, activeOwnerId);
      heartbeat.start();
    } else {
      // PROCESSING: safe guard against concurrent duplicates during an active worker run (fallback when leasePort is not provided)
      if (job.status === 'processing') {
        logStructured({
          severity: 'INFO',
          message: 'Tarefa já em processamento ativo (idempotente - duplicata descartada)',
          transcriptionId: job.id,
          status: job.status,
          idempotent: true,
        });
        return {
          success: true,
          transcriptionId: job.id,
          status: 'processing',
          idempotent: true,
          message: 'Tarefa já recebida e em processamento (idempotente).',
        };
      }
    }

    // Check cooperative cancellation before advancing to processing
    if (job.cancellationRequested || job.status === 'cancelled') {

      logStructured({
        severity: 'INFO',
        message: 'Tarefa cancelada antes do processamento pesado',
        transcriptionId: job.id,
      });
      if (job.status !== 'cancelled') {
        job.updateStatus('cancelled');
        await this.repository.save(job);
      }
      return {
        success: false,
        transcriptionId: job.id,
        status: 'cancelled',
        idempotent: false,
        terminal: true,
        message: 'Processamento cancelado pelo usuário.',
      };
    }

    // 5. Advance status to 'processing'
    if (job.status !== 'processing') {
      job.updateStatus('processing');
      await this.repository.save(job);
    }

    const jobStartTime = new Date();


    let downloadedMedia: DownloadedMedia | null = null;
    let preparedMedia: PreparedMedia | null = null;
    let chunkSet: MediaChunkSet | null = null;

    try {
      // 6. Download media from Storage to local temp
      const downloadStart = Date.now();
      job.updateProgress({
        stage: 'downloading',
        percent: 8,
        startedAt: jobStartTime,
        updatedAt: new Date(),
        message: 'Baixando arquivo de mídia',
      });
      await this.repository.save(job);

      logStructured({
        severity: 'INFO',
        message: 'Iniciando download do arquivo de mídia do Cloud Storage',
        transcriptionId: job.id,
        etapa: 'download',
      });

      downloadedMedia = await this.audioStorage.downloadToFile({
        storageUri: job.audioMetadata.storageUri,
      });

      logStructured({
        severity: 'INFO',
        message: 'Download da mídia concluído com sucesso',
        transcriptionId: job.id,
        etapa: 'download',
        sizeBytes: downloadedMedia.fileSizeBytes,
        latencyMs: Date.now() - downloadStart,
      });

      // Check cancellation after download
      const afterDownloadCheck = await this.repository.findById(job.id);
      if (afterDownloadCheck?.cancellationRequested || afterDownloadCheck?.status === 'cancelled') {
        job.updateStatus('cancelled');
        job.updateProgress({
          stage: 'cancelled',
          percent: 8,
          startedAt: jobStartTime,
          updatedAt: new Date(),
          message: 'Cancelado pelo usuário',
        });
        await this.repository.save(job);
        return {
          success: false,
          transcriptionId: job.id,
          status: 'cancelled',
          idempotent: false,
          terminal: true,
          message: 'Processamento cancelado pelo usuário.',
        };
      }

      // 7. Prepare media (technical inspection and lossless audio extraction)
      const prepStart = Date.now();
      job.updateProgress({
        stage: 'preparing',
        percent: 14,
        startedAt: jobStartTime,
        updatedAt: new Date(),
        message: 'Preparando mídia técnica',
      });
      await this.repository.save(job);

      logStructured({
        severity: 'INFO',
        message: 'Iniciando preparação técnica da mídia (MediaPreparationPort)',
        transcriptionId: job.id,
        etapa: 'preparation',
      });

      preparedMedia = await this.mediaPreparation.prepare({
        filePath: downloadedMedia.filePath,
        mimeType: job.audioMetadata.mimeType || downloadedMedia.mimeType,
        fileName: job.audioMetadata.fileName,
        diarizationRequested: job.diarizationConfig.enableSpeakerDiarization,
        wordTimestampsRequested: true,
      });

      if (job.audioMetadata) {
        job.audioMetadata.durationSeconds = preparedMedia.durationSeconds;
        job.audioMetadata.channels = preparedMedia.channels;
        job.audioMetadata.sampleRateHertz = preparedMedia.sampleRate;
        await this.repository.save(job);
      }

      logStructured({
        severity: 'INFO',
        message: 'Preparação técnica da mídia concluída com sucesso',
        transcriptionId: job.id,
        etapa: 'preparation',
        durationSeconds: preparedMedia.durationSeconds,
        mimeType: preparedMedia.mimeType,
        channels: preparedMedia.channels,
        sampleRate: preparedMedia.sampleRate,
        latencyMs: Date.now() - prepStart,
      });

      // 8. Chunk media into chronological segments
      const chunkStart = Date.now();
      job.updateProgress({
        stage: 'chunking',
        percent: 18,
        totalDurationSeconds: preparedMedia.durationSeconds,
        startedAt: jobStartTime,
        updatedAt: new Date(),
        message: 'Segmentando áudio',
      });
      await this.repository.save(job);

      logStructured({
        severity: 'INFO',
        message: 'Iniciando segmentação da mídia (MediaChunkingPort)',
        transcriptionId: job.id,
        etapa: 'chunking',
      });

      chunkSet = await this.mediaChunking.chunk({
        preparedMedia,
        chunkDurationSeconds: this.config?.chunkDurationSeconds,
      });

      logStructured({
        severity: 'INFO',
        message: 'Segmentação da mídia concluída',
        transcriptionId: job.id,
        etapa: 'chunking',
        totalChunks: chunkSet.chunks.length,
        latencyMs: Date.now() - chunkStart,
      });

      // 9. Transcribe chunks sequentially (DO NOT parallelize Gemini)
      const chunkTranscriptionItems: ChunkTranscriptionItem[] = [];
      const transcribingStartTime = Date.now();
      const totalChunks = chunkSet.chunks.length;
      const totalAudioDuration = preparedMedia.durationSeconds;

      for (let i = 0; i < totalChunks; i++) {
        // Cooperative cancellation check between chunks
        const freshJob = await this.repository.findById(job.id);
        if (freshJob?.cancellationRequested || freshJob?.status === 'cancelled') {
          logStructured({
            severity: 'INFO',
            message: 'Cancelamento cooperativo acionado durante a transcrição de chunks',
            transcriptionId: job.id,
            chunkIndex: i,
          });
          job.updateStatus('cancelled');
          job.updateProgress({
            stage: 'cancelled',
            percent: job.progress?.percent ?? 18,
            currentChunk: i,
            totalChunks,
            startedAt: jobStartTime,
            updatedAt: new Date(),
            message: 'Cancelado pelo usuário durante transcrição',
          });
          await this.repository.save(job);
          return {
            success: false,
            transcriptionId: job.id,
            status: 'cancelled',
            idempotent: false,
            terminal: true,
            message: 'Processamento cancelado cooperativamente pelo usuário.',
          };
        }

        const chunk = chunkSet.chunks[i];
        const chunkSttStart = Date.now();
        const chunkPercent = Math.min(88, Math.round(20 + (i / totalChunks) * 68));

        let estimatedRemainingSeconds: number | null = null;
        if (i > 0) {
          const elapsedSecs = (Date.now() - transcribingStartTime) / 1000;
          const avgPerChunk = elapsedSecs / i;
          estimatedRemainingSeconds = Math.max(0, Math.round(avgPerChunk * (totalChunks - i)));
        }

        const processedDuration = chunkSet.chunks
          .slice(0, i)
          .reduce((acc, c) => acc + c.durationSeconds, 0);

        job.updateProgress({
          stage: 'transcribing',
          percent: chunkPercent,
          currentChunk: i + 1,
          totalChunks,
          processedDurationSeconds: processedDuration,
          totalDurationSeconds: totalAudioDuration,
          estimatedRemainingSeconds,
          startedAt: jobStartTime,
          updatedAt: new Date(),
          message: `Transcrevendo trecho ${i + 1} de ${totalChunks}`,
        });
        await this.repository.save(job);

        logStructured({
          severity: 'INFO',
          message: 'Transcrevendo chunk de áudio',
          transcriptionId: job.id,
          etapa: 'transcribe',
          chunkIndex: chunk.chunkIndex,
          totalChunks,
          startOffsetSeconds: chunk.startOffsetSeconds,
          durationSeconds: chunk.durationSeconds,
          estimatedRemainingSeconds,
        });

        const chunkResult = await this.speechToText.transcribe({
          filePath: chunk.filePath,
          mimeType: chunk.mimeType,
          timeOffsetSeconds: chunk.startOffsetSeconds,
          mode: 'verbatim',
        });

        chunkTranscriptionItems.push({
          chunkIndex: chunk.chunkIndex,
          startOffsetSeconds: chunk.startOffsetSeconds,
          result: chunkResult,
        });

        logStructured({
          severity: 'INFO',
          message: 'Chunk de áudio transcrito com sucesso',
          transcriptionId: job.id,
          etapa: 'transcribe',
          chunkIndex: chunk.chunkIndex,
          totalChunks,
          latencyMs: Date.now() - chunkSttStart,
        });
      }

      // Check cancellation before recomposition and persistence
      const preSaveCheck = await this.repository.findById(job.id);
      if (preSaveCheck?.cancellationRequested || preSaveCheck?.status === 'cancelled') {
        job.updateStatus('cancelled');
        job.updateProgress({
          stage: 'cancelled',
          percent: 88,
          currentChunk: totalChunks,
          totalChunks,
          startedAt: jobStartTime,
          updatedAt: new Date(),
          message: 'Cancelado pelo usuário antes da gravação final',
        });
        await this.repository.save(job);
        return {
          success: false,
          transcriptionId: job.id,
          status: 'cancelled',
          idempotent: false,
          terminal: true,
          message: 'Processamento cancelado pelo usuário.',
        };
      }

      // 10. Recompose transcription results
      job.updateProgress({
        stage: 'consolidating',
        percent: 92,
        currentChunk: totalChunks,
        totalChunks,
        processedDurationSeconds: totalAudioDuration,
        totalDurationSeconds: totalAudioDuration,
        estimatedRemainingSeconds: 0,
        startedAt: jobStartTime,
        updatedAt: new Date(),
        message: 'Consolidando transcrição',
      });
      await this.repository.save(job);

      let finalResult: TranscriptionResult;
      if (chunkSet.chunks.length === 1) {
        finalResult = chunkTranscriptionItems[0].result;
      } else {
        finalResult = mergeTranscriptionChunks(chunkTranscriptionItems);
      }

      // Visual Description step (optional for videos when requested)
      if (job.includeVisualDescription && this.visualDescriptionPort && downloadedMedia) {
        const isVideo = Boolean(
          job.audioMetadata?.mimeType?.toLowerCase().includes('video') ||
          downloadedMedia.filePath.match(/\.(mp4|mov|mkv|avi|webm)$/i)
        );

        if (isVideo) {
          try {
            logStructured({
              severity: 'INFO',
              message: 'Iniciando descrição visual com Gemini multimodal',
              transcriptionId: job.id,
            });
            const visualEvents = await this.visualDescriptionPort.describeVideo({
              localFilePath: downloadedMedia.filePath,
              mimeType: job.audioMetadata?.mimeType || 'video/mp4',
            });
            finalResult.visualEvents = visualEvents;
            finalResult.visualGeneratedAt = new Date();
            job.visualDescriptionStatus = 'completed';
          } catch (visErr) {
            logStructured({
              severity: 'WARNING',
              message: 'Falha não-bloqueante na descrição visual da gravação',
              transcriptionId: job.id,
              error: visErr instanceof Error ? { message: visErr.message, stack: visErr.stack } : { message: String(visErr) },
            });
            job.visualDescriptionStatus = 'failed';
          }
        }
      }

      // 11. Persist final result and transition status to completed
      job.updateProgress({
        stage: 'saving',
        percent: 97,
        currentChunk: totalChunks,
        totalChunks,
        processedDurationSeconds: totalAudioDuration,
        totalDurationSeconds: totalAudioDuration,
        estimatedRemainingSeconds: 0,
        startedAt: jobStartTime,
        updatedAt: new Date(),
        message: 'Salvando resultado',
      });
      await this.repository.save(job);

      job.attachResult(finalResult);
      job.updateProgress({
        stage: 'completed',
        percent: 100,
        currentChunk: totalChunks,
        totalChunks,
        processedDurationSeconds: totalAudioDuration,
        totalDurationSeconds: totalAudioDuration,
        estimatedRemainingSeconds: 0,
        startedAt: jobStartTime,
        updatedAt: new Date(),
        message: 'Concluído',
      });
      await this.repository.save(job);

      logStructured({
        severity: 'INFO',
        message: 'Pipeline completo de transcrição concluído com sucesso',
        transcriptionId: job.id,
        status: 'completed',
        totalChunks: chunkSet.chunks.length,
      });

      return {

        success: true,
        transcriptionId: job.id,
        status: 'completed',
        idempotent: false,
        message: 'Processamento de transcrição concluído com sucesso.',
      };
    } catch (error: unknown) {
      const classification = classifyError(error);

      logStructured({
        severity: classification.category === 'terminal' ? 'ERROR' : 'WARNING',
        message: `Falha no pipeline de transcrição (${classification.category}): ${classification.message}`,
        transcriptionId: job.id,
        errorCategory: classification.category,
        errorCode: classification.code,
        error: {
          name: error instanceof Error ? error.name : 'UnknownError',
          message: error instanceof Error ? error.message : String(error),
        },
      });

      await this.markJobFailed(job, classification.message);

      // ERRO DEFINITIVO (Terminal):
      // Retornar resultado terminal com HTTP 200 (ACK) para que o Cloud Tasks NÃO tente reenviar
      if (classification.category === 'terminal') {
        return {
          success: false,
          transcriptionId: job.id,
          status: 'failed',
          idempotent: false,
          terminal: true,
          error: {
            code: classification.code,
            message: classification.message,
          },
          message: classification.message,
        };
      }

      // ERRO TRANSITÓRIO (Retryable):
      // Relança o erro para que a rota retorne status não-2xx (HTTP 500 / 503)
      // e o Cloud Tasks acione sua política de retry programada.
      throw error;
    } finally {
      if (heartbeat) {
        heartbeat.stop();
      }

      if (this.leasePort && activeOwnerId) {
        try {
          await this.leasePort.releaseLease(transcriptionId, activeOwnerId);
        } catch (releaseErr) {
          logStructured({
            severity: 'WARNING',
            message: 'Falha ao liberar lease de processamento',
            transcriptionId: job.id,
            error: {
              name: releaseErr instanceof Error ? releaseErr.name : 'LeaseReleaseError',
              message: releaseErr instanceof Error ? releaseErr.message : String(releaseErr),
            },
          });
        }
      }

      // 12. Structured cleanup in reverse dependency order: chunkSet -> preparedMedia -> downloadedMedia
      if (chunkSet) {
        try {
          await chunkSet.cleanup();
        } catch (cleanupErr) {
          logStructured({
            severity: 'WARNING',
            message: 'Falha ao executar cleanup do chunkSet',
            transcriptionId: job.id,
            error: {
              name: cleanupErr instanceof Error ? cleanupErr.name : 'CleanupError',
              message: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
            },
          });
        }
      }

      if (preparedMedia) {
        try {
          await preparedMedia.cleanup();
        } catch (cleanupErr) {
          logStructured({
            severity: 'WARNING',
            message: 'Falha ao executar cleanup da preparedMedia',
            transcriptionId: job.id,
            error: {
              name: cleanupErr instanceof Error ? cleanupErr.name : 'CleanupError',
              message: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
            },
          });
        }
      }

      if (downloadedMedia) {
        try {
          await downloadedMedia.cleanup();
        } catch (cleanupErr) {
          logStructured({
            severity: 'WARNING',
            message: 'Falha ao executar cleanup da downloadedMedia',
            transcriptionId: job.id,
            error: {
              name: cleanupErr instanceof Error ? cleanupErr.name : 'CleanupError',
              message: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
            },
          });
        }
      }
    }
  }

  private async markJobFailed(job: TranscriptionJob, message: string): Promise<void> {
    try {
      const currentStatus = job.status as TranscriptionStatus;
      if (currentStatus !== 'completed') {
        job.updateStatus('failed', message);
        await this.repository.save(job);
      }
    } catch (saveErr) {
      logStructured({
        severity: 'WARNING',
        message: 'Falha ao persistir status de falha no repositório; tentando fallback sem result',
        transcriptionId: job.id,
        error: {
          name: saveErr instanceof Error ? saveErr.name : 'SaveError',
          message: saveErr instanceof Error ? saveErr.message : String(saveErr),
        },
      });

      try {
        // Fallback: strip result so any unexpected serialization issue doesn't freeze the job in processing
        (job as unknown as { _result?: unknown })._result = null;
        await this.repository.save(job);
      } catch (fallbackErr) {
        logStructured({
          severity: 'ERROR',
          message: 'Falha crítica ao persistir status terminal de falha',
          transcriptionId: job.id,
          error: {
            name: fallbackErr instanceof Error ? fallbackErr.name : 'FatalSaveError',
            message: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
          },
        });
      }
    }
  }
}
