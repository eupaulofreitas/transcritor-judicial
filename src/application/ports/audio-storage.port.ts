import { AudioMetadata } from '@/domain/entities/transcription-job';

export interface SignedUploadUrlResult {
  uploadUrl: string;
  storageUri: string;
  expiresAt: Date;
}

export interface AudioStoragePort {
  generateSignedUploadUrl(fileName: string, mimeType: string): Promise<SignedUploadUrlResult>;
  getAudioMetadata(storageUri: string): Promise<AudioMetadata>;
  deleteAudio(storageUri: string): Promise<void>;
}
