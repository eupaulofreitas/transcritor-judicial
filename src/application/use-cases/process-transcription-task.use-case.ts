import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import {
  ProcessTranscriptionTaskInput,
  ProcessTranscriptionTaskSchema,
} from '@/domain/validation/transcription-schemas';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/domain/errors/domain-errors';
import { TranscriptionStatus } from '@/domain/enums/transcription-enums';

export interface ProcessTranscriptionTaskResult {
  success: boolean;
  transcriptionId: string;
  status: TranscriptionStatus;
  idempotent: boolean;
  message: string;
}

export class ProcessTranscriptionTaskUseCase {
  constructor(
    private readonly repository: TranscriptionRepositoryPort,
    private readonly audioStorage: AudioStoragePort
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
      throw new ForbiddenError(
        'Acesso negado: o userId informado não corresponde ao proprietário da transcrição.'
      );
    }

    // 3. Verify that the original object exists in Cloud Storage
    if (!job.audioMetadata?.storageUri) {
      throw new NotFoundError(
        'AudioFile',
        `Nenhuma URI de armazenamento associada à transcrição "${transcriptionId}".`
      );
    }

    const objectMeta = await this.audioStorage.verifyUploadedObject(
      job.audioMetadata.storageUri
    );
    if (!objectMeta.exists) {
      throw new NotFoundError('AudioFile', job.audioMetadata.storageUri);
    }

    // 4. Idempotency safeguard: if already received and in processing (or completed), return 2xx without duplicate side effects
    if (job.status === 'processing' || job.status === 'completed') {
      return {
        success: true,
        transcriptionId: job.id,
        status: job.status,
        idempotent: true,
        message: 'Tarefa já recebida e em processamento (idempotente).',
      };
    }

    // 5. Advance status to 'processing' to signal worker has been triggered
    job.updateStatus('processing');
    await this.repository.save(job);

    return {
      success: true,
      transcriptionId: job.id,
      status: job.status,
      idempotent: false,
      message: 'Worker acionado com sucesso. Processamento iniciado.',
    };
  }
}
