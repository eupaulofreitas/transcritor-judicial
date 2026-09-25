import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Storage } from '@google-cloud/storage';
import { randomUUID } from 'crypto';
import {
  AudioStoragePort,
  DownloadedMedia,
  DownloadFileParams,
  GenerateResumableUploadSessionParams,
  ResumableUploadSessionResult,
  StorageObjectMetadata,
} from '@/application/ports/audio-storage.port';
import { AudioMetadata } from '@/domain/entities/transcription-job';
import { NotFoundError } from '@/domain/errors/domain-errors';
import { getSanitizedExtension } from '@/config/upload-limits';

export class GCSAudioStorageAdapter implements AudioStoragePort {
  private readonly storage: Storage;
  private readonly bucketName: string;

  constructor(bucketName?: string, customStorage?: Storage) {
    this.bucketName =
      bucketName ||
      process.env.GCS_AUDIO_BUCKET ||
      'legal-transcriber-audio-private';
    this.storage = customStorage || new Storage();
  }

  public async createResumableUploadSession(
    params: GenerateResumableUploadSessionParams
  ): Promise<ResumableUploadSessionResult> {
    const extension = getSanitizedExtension(params.mimeType);
    const generatedFileName = `${randomUUID()}.${extension}`;

    // Secure object path: users/{uid}/transcriptions/{transcriptionId}/original/{generatedFileName}
    const objectPath = `users/${params.userId}/transcriptions/${params.transcriptionId}/original/${generatedFileName}`;
    const file = this.storage.bucket(this.bucketName).file(objectPath);

    // Resumable upload session URI expiration (GCS default is 1 week; tracking 24 hours)
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const [uploadUrl] = await file.createResumableUpload({
      origin: params.origin || '*',
      metadata: {
        contentType: params.mimeType,
        metadata: {
          'original-name': encodeURIComponent(params.originalFileName),
          'user-id': params.userId,
          'transcription-id': params.transcriptionId,
        },
      },
    });

    return {
      uploadUrl,
      storageUri: `gs://${this.bucketName}/${objectPath}`,
      expiresAt,
    };
  }

  public async verifyUploadedObject(storageUri: string): Promise<StorageObjectMetadata> {
    const { bucket, path } = this.parseStorageUri(storageUri);
    const file = this.storage.bucket(bucket).file(path);

    try {
      const [exists] = await file.exists();
      if (!exists) {
        return {
          exists: false,
          sizeBytes: 0,
          contentType: '',
        };
      }

      const [metadata] = await file.getMetadata();
      const sizeBytes = parseInt(String(metadata.size ?? '0'), 10);
      const contentType = metadata.contentType || 'application/octet-stream';
      const rawOriginalName = metadata.metadata?.['original-name'];
      const originalFileName = typeof rawOriginalName === 'string' ? decodeURIComponent(rawOriginalName) : undefined;
      const updatedAt = metadata.updated ? new Date(metadata.updated) : undefined;

      return {
        exists: true,
        sizeBytes,
        contentType,
        originalFileName,
        updatedAt,
      };
    } catch (err) {
      console.error(`Erro ao verificar metadados no Cloud Storage para ${storageUri}:`, err);
      return {
        exists: false,
        sizeBytes: 0,
        contentType: '',
      };
    }
  }

  public async getAudioMetadata(storageUri: string): Promise<AudioMetadata> {
    const meta = await this.verifyUploadedObject(storageUri);
    const { path } = this.parseStorageUri(storageUri);
    const fileName = meta.originalFileName || path.split('/').pop() || 'audio-file';

    return {
      fileName,
      durationSeconds: 0,
      mimeType: meta.contentType,
      fileSizeBytes: meta.sizeBytes,
      storageUri,
      channels: 1,
      sampleRateHertz: 16000,
    };
  }

  public async deleteAudio(storageUri: string): Promise<void> {
    const { bucket, path } = this.parseStorageUri(storageUri);
    const file = this.storage.bucket(bucket).file(path);
    await file.delete({ ignoreNotFound: true });
  }

  public async downloadToFile(params: DownloadFileParams): Promise<DownloadedMedia> {
    const { bucket, path: objectPath } = this.parseStorageUri(params.storageUri);

    if (bucket !== this.bucketName) {
      throw new Error(
        `Acesso negado ao bucket "${bucket}". O adapter está configurado para operar exclusivamente no bucket "${this.bucketName}".`
      );
    }

    const file = this.storage.bucket(bucket).file(objectPath);
    const [exists] = await file.exists();
    if (!exists) {
      throw new NotFoundError('AudioFile', params.storageUri);
    }

    const [metadata] = await file.getMetadata();
    const sizeBytes = parseInt(String(metadata.size ?? '0'), 10);
    if (sizeBytes <= 0) {
      throw new Error(`O objeto ${params.storageUri} possui tamanho inválido ou zero bytes.`);
    }

    const tempDir = params.destinationDir || os.tmpdir();
    const tempFilePath = path.join(tempDir, `gcs-${randomUUID()}.tmp`);

    const writeStream = fs.createWriteStream(tempFilePath);
    const readStream = file.createReadStream();

    try {
      await pipeline(readStream, writeStream);
    } catch (err) {
      try {
        if (fs.existsSync(tempFilePath)) {
          await fs.promises.unlink(tempFilePath);
        }
      } catch {
        // Safe partial cleanup
      }
      throw err;
    }

    const stats = await fs.promises.stat(tempFilePath);
    if (stats.size === 0) {
      try {
        await fs.promises.unlink(tempFilePath);
      } catch {
        // Safe cleanup
      }
      throw new Error('Falha no download da mídia: arquivo gerado possui zero bytes.');
    }

    let isCleanedUp = false;
    const cleanup = async () => {
      if (isCleanedUp) return;
      isCleanedUp = true;
      try {
        await fs.promises.unlink(tempFilePath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw err;
        }
      }
    };

    return {
      filePath: tempFilePath,
      mimeType: metadata.contentType || undefined,
      fileSizeBytes: stats.size,
      cleanup,
    };
  }

  private parseStorageUri(storageUri: string): { bucket: string; path: string } {
    if (!storageUri.startsWith('gs://')) {
      throw new Error(`URI de armazenamento inválida: ${storageUri}`);
    }
    const clean = storageUri.replace('gs://', '');
    const slashIdx = clean.indexOf('/');
    if (slashIdx === -1) {
      throw new Error(`Caminho de objeto inválido na URI: ${storageUri}`);
    }
    const bucket = clean.substring(0, slashIdx);
    const objectPath = clean.substring(slashIdx + 1);

    if (
      objectPath.includes('..') ||
      objectPath.startsWith('/') ||
      objectPath.includes('\\')
    ) {
      throw new Error(`Tentativa de path traversal detectada na URI: ${storageUri}`);
    }

    return { bucket, path: objectPath };
  }
}
