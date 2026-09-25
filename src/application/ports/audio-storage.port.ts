import { AudioMetadata } from '@/domain/entities/transcription-job';

export interface GenerateResumableUploadSessionParams {
  userId: string;
  transcriptionId: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  origin?: string;
}

export interface ResumableUploadSessionResult {
  uploadUrl: string; // Resumable session URI returned to the client
  storageUri: string;
  expiresAt: Date;
}

export interface StorageObjectMetadata {
  exists: boolean;
  sizeBytes: number;
  contentType: string;
  originalFileName?: string;
  updatedAt?: Date;
}

export interface DownloadedMedia {
  filePath: string;
  mimeType?: string;
  fileSizeBytes: number;
  cleanup: () => Promise<void>;
}

export interface DownloadFileParams {
  storageUri: string;
  destinationDir?: string;
}

export interface AudioStoragePort {
  /**
   * Initiates an authenticated resumable upload session on Google Cloud Storage.
   * Returns a temporary session URI that allows the web client to stream large files
   * directly to Cloud Storage with progress reporting and chunk resumption capabilities.
   */
  createResumableUploadSession(
    params: GenerateResumableUploadSessionParams
  ): Promise<ResumableUploadSessionResult>;
  verifyUploadedObject(storageUri: string): Promise<StorageObjectMetadata>;
  getAudioMetadata(storageUri: string): Promise<AudioMetadata>;
  deleteAudio(storageUri: string): Promise<void>;
  downloadToFile(params: DownloadFileParams): Promise<DownloadedMedia>;
}
