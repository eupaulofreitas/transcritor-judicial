import { randomUUID } from 'crypto';
import {
  AudioStoragePort,
  GenerateResumableUploadSessionParams,
  ResumableUploadSessionResult,
  StorageObjectMetadata,
} from '@/application/ports/audio-storage.port';
import { AudioMetadata } from '@/domain/entities/transcription-job';
import { getSanitizedExtension } from '@/config/upload-limits';

interface MockStoredFile {
  data: Buffer;
  contentType: string;
  originalFileName: string;
  sizeBytes: number;
  updatedAt: Date;
}

export class InMemoryAudioStorageAdapter implements AudioStoragePort {
  private readonly files: Map<string, MockStoredFile> = new Map();
  private readonly bucketName = 'in-memory-audio-bucket';

  public async createResumableUploadSession(
    params: GenerateResumableUploadSessionParams
  ): Promise<ResumableUploadSessionResult> {
    const extension = getSanitizedExtension(params.mimeType);
    const generatedFileName = `${randomUUID()}.${extension}`;
    const objectPath = `users/${params.userId}/transcriptions/${params.transcriptionId}/original/${generatedFileName}`;
    const storageUri = `gs://${this.bucketName}/${objectPath}`;

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    return {
      uploadUrl: `https://storage.googleapis.com/upload/storage/v1/b/${this.bucketName}/o?uploadType=resumable&upload_id=mock-resumable-${params.transcriptionId}`,
      storageUri,
      expiresAt,
    };
  }

  public simulateUpload(
    storageUri: string,
    fileBuffer: Buffer,
    contentType: string,
    originalFileName: string
  ): void {
    this.files.set(storageUri, {
      data: fileBuffer,
      contentType,
      originalFileName,
      sizeBytes: fileBuffer.length,
      updatedAt: new Date(),
    });
  }

  public async verifyUploadedObject(storageUri: string): Promise<StorageObjectMetadata> {
    const file = this.files.get(storageUri);
    if (!file) {
      return {
        exists: false,
        sizeBytes: 0,
        contentType: '',
      };
    }

    return {
      exists: true,
      sizeBytes: file.sizeBytes,
      contentType: file.contentType,
      originalFileName: file.originalFileName,
      updatedAt: file.updatedAt,
    };
  }

  public async getAudioMetadata(storageUri: string): Promise<AudioMetadata> {
    const meta = await this.verifyUploadedObject(storageUri);
    return {
      fileName: meta.originalFileName || 'audio-sample.mp3',
      durationSeconds: 0,
      mimeType: meta.contentType || 'audio/mp3',
      fileSizeBytes: meta.sizeBytes,
      storageUri,
      channels: 1,
      sampleRateHertz: 16000,
    };
  }

  public async deleteAudio(storageUri: string): Promise<void> {
    this.files.delete(storageUri);
  }

  public clear(): void {
    this.files.clear();
  }
}
