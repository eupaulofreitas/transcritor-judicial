import { AudioMetadata } from '@/domain/entities/transcription-job';

export interface GenerateSignedUploadUrlParams {
  userId: string;
  transcriptionId: string;
  originalFileName: string;
  mimeType: string;
}

export interface SignedUploadUrlResult {
  uploadUrl: string;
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

export interface AudioStoragePort {
  generateSignedUploadUrl(params: GenerateSignedUploadUrlParams): Promise<SignedUploadUrlResult>;
  verifyUploadedObject(storageUri: string): Promise<StorageObjectMetadata>;
  getAudioMetadata(storageUri: string): Promise<AudioMetadata>;
  deleteAudio(storageUri: string): Promise<void>;
}
