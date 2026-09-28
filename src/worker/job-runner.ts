import {
  getTranscriptionRepository,
  getAudioStorage,
  getMediaPreparation,
  getMediaChunking,
  getSpeechToText,
  getTranscriptionLease,
  getVisualDescription,
} from '@/infrastructure/adapters';
import {
  ProcessTranscriptionTaskUseCase,
  ProcessTranscriptionTaskResult,
  ProcessTranscriptionTaskConfig,
} from '@/application/use-cases/process-transcription-task.use-case';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import { MediaPreparationPort } from '@/application/ports/media-preparation.port';
import { MediaChunkingPort } from '@/application/ports/media-chunking.port';
import { SpeechToTextPort } from '@/application/ports/speech-to-text.port';
import { TranscriptionLeasePort } from '@/application/ports/transcription-lease.port';
import { classifyError, ClassifiedError } from '@/domain/errors/error-classification';
import { GeminiTranscriptionError } from '@/infrastructure/ai/gemini-transcription.error';
import { logStructured } from '@/infrastructure/logging/logger';
import { VisualDescriptionPort } from '@/application/ports/visual-description.port';

export interface JobRunnerDependencies {
  repository: TranscriptionRepositoryPort;
  audioStorage: AudioStoragePort;
  mediaPreparation: MediaPreparationPort;
  mediaChunking: MediaChunkingPort;
  speechToText: SpeechToTextPort;
  leasePort: TranscriptionLeasePort;
  visualDescriptionPort?: VisualDescriptionPort;
  config?: ProcessTranscriptionTaskConfig;
}

export interface JobRunnerResult {
  exitCode: number;
  status: string;
  terminal?: boolean;
  result?: ProcessTranscriptionTaskResult;
  error?: ClassifiedError | { code: string; message: string };
  message: string;
}

export function parseJobArgs(
  args: string[],
  env: Record<string, string | undefined>
): { transcriptionId?: string; userId?: string; ownerId?: string } {
  let transcriptionId: string | undefined = env.TRANSCRIPTION_ID?.trim();
  let userId: string | undefined = env.USER_ID?.trim();
  let ownerId: string | undefined = env.OWNER_ID?.trim();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--transcriptionId' && i + 1 < args.length) {
      transcriptionId = args[i + 1]?.trim();
      i++;
    } else if (arg.startsWith('--transcriptionId=')) {
      transcriptionId = arg.split('=')[1]?.trim();
    } else if (arg === '--userId' && i + 1 < args.length) {
      userId = args[i + 1]?.trim();
      i++;
    } else if (arg.startsWith('--userId=')) {
      userId = arg.split('=')[1]?.trim();
    } else if (arg === '--ownerId' && i + 1 < args.length) {
      ownerId = args[i + 1]?.trim();
      i++;
    } else if (arg.startsWith('--ownerId=')) {
      ownerId = arg.split('=')[1]?.trim();
    }
  }

  return { transcriptionId, userId, ownerId };
}

export async function runTranscriptionJob(
  rawArgs: string[] = process.argv.slice(2),
  rawEnv: Record<string, string | undefined> = process.env,
  deps?: Partial<JobRunnerDependencies>
): Promise<JobRunnerResult> {
  const startTime = Date.now();
  const { transcriptionId, userId, ownerId } = parseJobArgs(rawArgs, rawEnv);

  logStructured({
    severity: 'INFO',
    message: 'Iniciando runner do Cloud Run Job para transcrição',
    transcriptionId,
    userId,
    ownerId,
  });

  // Validação estrita de parâmetros de entrada
  if (!transcriptionId || !userId) {
    const message = 'Parâmetros obrigatórios ausentes para o Cloud Run Job: transcriptionId e userId são requeridos.';
    logStructured({
      severity: 'WARNING',
      message,
      transcriptionId,
      userId,
      latencyMs: Date.now() - startTime,
    });

    return {
      exitCode: 0, // Erro terminal: parâmetros inválidos não devem gerar loop infinito de retries
      status: 'failed',
      terminal: true,
      error: { code: 'INVALID_PARAMETERS', message },
      message,
    };
  }

  try {
    const repository = deps?.repository ?? getTranscriptionRepository();
    const audioStorage = deps?.audioStorage ?? getAudioStorage();
    const mediaPreparation = deps?.mediaPreparation ?? getMediaPreparation();
    const mediaChunking = deps?.mediaChunking ?? getMediaChunking();
    const speechToText = deps?.speechToText ?? getSpeechToText();
    const leasePort = deps?.leasePort ?? getTranscriptionLease();
    const visualDescriptionPort = deps?.visualDescriptionPort ?? getVisualDescription();

    const resolvedOwnerId =
      ownerId ||
      deps?.config?.ownerId ||
      `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const useCase = new ProcessTranscriptionTaskUseCase(
      repository,
      audioStorage,
      mediaPreparation,
      mediaChunking,
      speechToText,
      {
        ...deps?.config,
        ownerId: resolvedOwnerId,
      },
      leasePort,
      visualDescriptionPort
    );

    const result = await useCase.execute({
      transcriptionId,
      userId,
      jobType: 'transcribe',
    });

    const latencyMs = Date.now() - startTime;
    logStructured({
      severity: 'INFO',
      message: result.idempotent
        ? 'Cloud Run Job finalizado com sucesso (idempotente)'
        : result.terminal
        ? 'Cloud Run Job finalizado com erro terminal persistido'
        : 'Cloud Run Job concluído com sucesso',
      transcriptionId,
      status: result.status,
      idempotent: result.idempotent,
      terminal: result.terminal,
      latencyMs,
    });

    return {
      exitCode: 0,
      status: result.status,
      terminal: result.terminal,
      result,
      message: result.message,
    };
  } catch (error: unknown) {
    const latencyMs = Date.now() - startTime;
    const classification = classifyError(error);
    const upstreamDiagnostics =
      error instanceof GeminiTranscriptionError ? error.diagnostics : undefined;

    if (classification.category === 'terminal') {
      logStructured({
        severity: 'WARNING',
        message: `Cloud Run Job encerrou com erro terminal: ${classification.message}`,
        transcriptionId,
        error: { code: classification.code, message: classification.message },
        upstreamDiagnostics,
        latencyMs,
      });

      return {
        exitCode: 0, // Erro terminal já registrado: encerra sem retry inútil
        status: 'failed',
        terminal: true,
        error: classification,
        message: classification.message,
      };
    }

    logStructured({
      severity: 'ERROR',
      message: `Erro transitório no Cloud Run Job (permitindo retry do Job): ${classification.message}`,
      transcriptionId,
      error: { code: classification.code, message: classification.message },
      upstreamDiagnostics,
      latencyMs,
    });

    return {
      exitCode: 1, // Erro transitório: exit code não-zero permite retry do Cloud Run Job
      status: 'failed',
      terminal: false,
      error: classification,
      message: classification.message,
    };
  }
}
