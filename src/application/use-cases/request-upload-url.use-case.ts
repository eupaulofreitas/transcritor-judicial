import { randomUUID } from 'crypto';
import { TranscriptionJob, TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import {
  RequestUploadUrlInput,
  RequestUploadUrlSchema,
} from '@/domain/validation/transcription-schemas';
import { ValidationError, UnauthorizedError } from '@/domain/errors/domain-errors';
import { isAllowedMimeType, validateUploadSize, getMaxUploadSizeMb, isAllowedOrigin } from '@/config/upload-limits';

export interface RequestUploadUrlResult {
  transcriptionId: string;
  job: TranscriptionJobProps;
  uploadUrl: string;
  storageUri: string;
  expiresAt: Date;
}

export interface RequestUploadUrlOptions {
  origin?: string;
}

export class RequestUploadUrlUseCase {
  constructor(
    private readonly repository: TranscriptionRepositoryPort,
    private readonly audioStorage: AudioStoragePort
  ) {}

  public async execute(
    userId: string,
    input: RequestUploadUrlInput,
    options?: RequestUploadUrlOptions
  ): Promise<RequestUploadUrlResult> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    if (options?.origin && !isAllowedOrigin(options.origin)) {
      throw new ValidationError('Origem da requisição não autorizada para upload direto.', {
        origin: [`A origem "${options.origin}" não está autorizada para gerar sessões de upload.`],
      });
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

    // Validate declared file size (V1: <= MAX_UPLOAD_SIZE_MB, default 1024 MB)
    const maxMb = getMaxUploadSizeMb();
    if (!validateUploadSize(validData.fileSizeBytes)) {
      throw new ValidationError(`O tamanho do arquivo excede o limite máximo permitido de ${maxMb} MB.`, {
        fileSizeBytes: [`O tamanho máximo permitido para upload é de ${maxMb} MB.`],
      });
    }

    const transcriptionId = randomUUID();
    const now = new Date();

    // Generate secure temporary Resumable Upload session URI directly on Google Cloud Storage
    const sessionResult = await this.audioStorage.createResumableUploadSession({
      userId,
      transcriptionId,
      originalFileName: validData.originalFileName,
      mimeType: validData.mimeType,
      fileSizeBytes: validData.fileSizeBytes,
      origin: options?.origin,
    });

    const job = new TranscriptionJob({
      id: transcriptionId,
      userId,
      title: validData.title,
      type: validData.type,
      status: 'uploading',
      caseReference: validData.caseReference ?? null,
      context: validData.context ?? null,
      eventDate: validData.eventDate ?? null,
      audioMetadata: {
        fileName: validData.originalFileName,
        durationSeconds: 0,
        mimeType: validData.mimeType,
        fileSizeBytes: validData.fileSizeBytes,
        storageUri: sessionResult.storageUri,
        channels: 1,
        sampleRateHertz: 16000,
      },
      diarizationConfig: validData.diarizationConfig,
      result: null,
      errorMessage: null,
      includeVisualDescription: Boolean(validData.includeVisualDescription),
      visualDescriptionStatus: validData.includeVisualDescription ? 'idle' : null,
      createdAt: now,
      updatedAt: now,
    });

    await this.repository.save(job);

    return {
      transcriptionId,
      job: job.toJSON(),
      uploadUrl: sessionResult.uploadUrl,
      storageUri: sessionResult.storageUri,
      expiresAt: sessionResult.expiresAt,
    };
  }
}
