import { randomUUID } from 'crypto';
import { TranscriptionJob, TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import {
  RequestUploadUrlInput,
  RequestUploadUrlSchema,
} from '@/domain/validation/transcription-schemas';
import { ValidationError, UnauthorizedError } from '@/domain/errors/domain-errors';
import { isAllowedMimeType, validateUploadSize } from '@/config/upload-limits';

export interface RequestUploadUrlResult {
  transcriptionId: string;
  job: TranscriptionJobProps;
  uploadUrl: string;
  storageUri: string;
  expiresAt: Date;
}

export class RequestUploadUrlUseCase {
  constructor(
    private readonly repository: TranscriptionRepositoryPort,
    private readonly audioStorage: AudioStoragePort
  ) {}

  public async execute(
    userId: string,
    input: RequestUploadUrlInput
  ): Promise<RequestUploadUrlResult> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const parseResult = RequestUploadUrlSchema.safeParse(input);
    if (!parseResult.success) {
      const details: Record<string, string[]> = {};
      for (const issue of parseResult.error.issues) {
        const path = issue.path.join('.');
        details[path] = details[path] || [];
        details[path].push(issue.message);
      }
      throw new ValidationError('Dados inválidos para solicitação de upload.', details);
    }

    const validData = parseResult.data;

    // Validate MIME allowlist
    if (!isAllowedMimeType(validData.mimeType)) {
      throw new ValidationError('Tipo de mídia não permitido. Apenas formatos de áudio e vídeo autorizados são suportados.', {
        mimeType: [`O tipo MIME "${validData.mimeType}" não está na lista de formatos suportados.`],
      });
    }

    // Validate declared file size (V1: <= 2 GB)
    if (!validateUploadSize(validData.fileSizeBytes)) {
      throw new ValidationError('O tamanho do arquivo excede o limite máximo permitido de 2 GB.', {
        fileSizeBytes: ['O tamanho máximo permitido para upload é de 2 GB (2048 MB).'],
      });
    }

    const transcriptionId = randomUUID();
    const now = new Date();

    // Generate secure temporary Signed URL V4 directly to Google Cloud Storage
    const signedUrlResult = await this.audioStorage.generateSignedUploadUrl({
      userId,
      transcriptionId,
      originalFileName: validData.originalFileName,
      mimeType: validData.mimeType,
    });

    const job = new TranscriptionJob({
      id: transcriptionId,
      userId,
      title: validData.title,
      type: validData.type,
      status: 'uploading',
      caseReference: validData.caseReference ?? null,
      audioMetadata: {
        fileName: validData.originalFileName,
        durationSeconds: 0,
        mimeType: validData.mimeType,
        fileSizeBytes: validData.fileSizeBytes,
        storageUri: signedUrlResult.storageUri,
        channels: 1,
        sampleRateHertz: 16000,
      },
      diarizationConfig: validData.diarizationConfig,
      result: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });

    await this.repository.save(job);

    return {
      transcriptionId,
      job: job.toJSON(),
      uploadUrl: signedUrlResult.uploadUrl,
      storageUri: signedUrlResult.storageUri,
      expiresAt: signedUrlResult.expiresAt,
    };
  }
}
