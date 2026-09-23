import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import { JobQueuePort } from '@/application/ports/job-queue.port';
import {
  ConfirmUploadInput,
  ConfirmUploadSchema,
} from '@/domain/validation/transcription-schemas';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/domain/errors/domain-errors';
import { isAllowedMimeType, validateUploadSize, getMaxUploadSizeMb } from '@/config/upload-limits';

export class ConfirmUploadUseCase {
  constructor(
    private readonly repository: TranscriptionRepositoryPort,
    private readonly audioStorage: AudioStoragePort,
    private readonly jobQueue: JobQueuePort
  ) {}

  public async execute(
    userId: string,
    input: ConfirmUploadInput
  ): Promise<TranscriptionJobProps> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const parseResult = ConfirmUploadSchema.safeParse(input);
    if (!parseResult.success) {
      const details: Record<string, string[]> = {};
      for (const issue of parseResult.error.issues) {
        const path = issue.path.join('.');
        details[path] = details[path] || [];
        details[path].push(issue.message);
      }
      throw new ValidationError('Identificador de transcrição inválido.', details);
    }

    const { transcriptionId } = parseResult.data;

    const job = await this.repository.findById(transcriptionId);
    if (!job) {
      throw new NotFoundError('TranscriptionJob', transcriptionId);
    }

    // Strict ownership verification: authenticated uid === resource.userId
    if (job.userId !== userId) {
      throw new ForbiddenError('Acesso negado: este trabalho de transcrição pertence a outro usuário.');
    }

    // Idempotency: if already uploaded or past that, return existing job
    if (job.status === 'uploaded' || job.status === 'processing' || job.status === 'completed') {
      return job.toJSON();
    }

    if (!job.audioMetadata?.storageUri) {
      throw new ValidationError('A sessão de transcrição não possui URI de armazenamento associada.');
    }

    // Verify the physical object actually exists and inspect its real metadata in Cloud Storage
    const objectMetadata = await this.audioStorage.verifyUploadedObject(job.audioMetadata.storageUri);

    if (!objectMetadata.exists) {
      throw new ValidationError('Arquivo de mídia não encontrado no armazenamento. O upload direto pode não ter sido concluído.');
    }

    if (!validateUploadSize(objectMetadata.sizeBytes)) {
      const maxMb = getMaxUploadSizeMb();
      throw new ValidationError(`O arquivo gravado no Cloud Storage excede o limite máximo permitido de ${maxMb} MB.`);
    }

    if (!isAllowedMimeType(objectMetadata.contentType)) {
      throw new ValidationError(`O arquivo gravado possui tipo MIME não autorizado: "${objectMetadata.contentType}".`);
    }

    // Update real physical metadata
    job.audioMetadata.fileSizeBytes = objectMetadata.sizeBytes;
    job.audioMetadata.mimeType = objectMetadata.contentType;

    // Advance state to uploaded
    job.updateStatus('uploaded');

    // Enqueue task to Cloud Tasks with minimal identifiers (never binary media)
    await this.jobQueue.enqueueTranscriptionJob({
      transcriptionId: job.id,
      userId: job.userId,
      jobType: job.type,
      version: '1.0',
    });

    await this.repository.save(job);

    return job.toJSON();
  }
}
