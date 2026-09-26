import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import {
  AudioStoragePort,
  DownloadedMedia,
} from '@/application/ports/audio-storage.port';
import {
  MediaPreparationPort,
  PreparedMedia,
} from '@/application/ports/media-preparation.port';
import {
  MediaChunkingPort,
  MediaChunkSet,
} from '@/application/ports/media-chunking.port';
import { SpeechToTextPort } from '@/application/ports/speech-to-text.port';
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
    private readonly leasePort?: TranscriptionLeasePort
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

    // 5. Advance status to 'processing'
    if (job.status !== 'processing') {
      job.updateStatus('processing');
      await this.repository.save(job);
    }

    let downloadedMedia: DownloadedMedia | null = null;
    let preparedMedia: PreparedMedia | null = null;
    let chunkSet: MediaChunkSet | null = null;

    try {
      // 6. Download media from Storage to local temp
      const downloadStart = Date.now();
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

      // 7. Prepare media (technical inspection and lossless audio extraction)
      const prepStart = Date.now();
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

      for (let i = 0; i < chunkSet.chunks.length; i++) {
        const chunk = chunkSet.chunks[i];
        const chunkSttStart = Date.now();

        logStructured({
          severity: 'INFO',
          message: 'Transcrevendo chunk de áudio',
          transcriptionId: job.id,
          etapa: 'transcribe',
          chunkIndex: chunk.chunkIndex,
          totalChunks: chunkSet.chunks.length,
          startOffsetSeconds: chunk.startOffsetSeconds,
          durationSeconds: chunk.durationSeconds,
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
          totalChunks: chunkSet.chunks.length,
          latencyMs: Date.now() - chunkSttStart,
        });
      }

      // 10. Recompose transcription results
      let finalResult: TranscriptionResult;
      if (chunkSet.chunks.length === 1) {
        finalResult = chunkTranscriptionItems[0].result;
      } else {
        finalResult = mergeTranscriptionChunks(chunkTranscriptionItems);
      }

      // 11. Persist final result and transition status to completed
      job.attachResult(finalResult);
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
        message: 'Falha ao persistir status de falha no repositório',
        transcriptionId: job.id,
        error: {
          name: saveErr instanceof Error ? saveErr.name : 'SaveError',
          message: saveErr instanceof Error ? saveErr.message : String(saveErr),
        },
      });
    }
  }
}
