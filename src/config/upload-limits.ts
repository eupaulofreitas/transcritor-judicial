/**
 * Centralized upload configuration for V1
 * Enforces size limits, explicit MIME allowlists, and safe file extension resolution.
 */

export const DEFAULT_MAX_UPLOAD_SIZE_MB = 1024; // 1 GB
export const BYTES_PER_MB = 1024 * 1024;

export function getMaxUploadSizeMb(): number {
  const envMb = process.env.MAX_UPLOAD_SIZE_MB;
  if (envMb) {
    const parsed = parseInt(envMb, 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_MAX_UPLOAD_SIZE_MB;
}

export function getMaxUploadSizeBytes(): number {
  return getMaxUploadSizeMb() * BYTES_PER_MB;
}

export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/aac',
  'audio/m4a',
  'audio/x-m4a',
  'audio/mp4',
  'audio/ogg',
  'audio/webm',
  'audio/flac',
] as const;

export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'video/mpeg',
  'video/avi',
  'video/x-msvideo',
] as const;

export const ALLOWED_MIME_TYPES = [
  ...ALLOWED_AUDIO_MIME_TYPES,
  ...ALLOWED_VIDEO_MIME_TYPES,
] as const;

export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

const MIME_TO_EXTENSION: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/aac': 'aac',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/webm': 'weba',
  'audio/flac': 'flac',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/mpeg': 'mpeg',
  'video/avi': 'avi',
  'video/x-msvideo': 'avi',
};

export function isAllowedMimeType(mimeType: string): boolean {
  if (!mimeType) return false;
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  return ALLOWED_MIME_TYPES.includes(normalized as AllowedMimeType);
}

export function validateUploadSize(sizeBytes: number): boolean {
  if (typeof sizeBytes !== 'number' || isNaN(sizeBytes) || sizeBytes <= 0) {
    return false;
  }
  return sizeBytes <= getMaxUploadSizeBytes();
}

export function getSanitizedExtension(mimeType: string): string {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  return MIME_TO_EXTENSION[normalized] || 'bin';
}

/**
 * Validates whether an incoming HTTP Origin is authorized for direct GCS uploads.
 * In local development, authorizes standard localhost origins (http://localhost:3000 and http://127.0.0.1:3000).
 * In production or custom environments, authorizes origins configured via APP_ORIGIN,
 * NEXT_PUBLIC_APP_URL, or matching the Firebase Auth domain.
 */
export function isAllowedOrigin(origin: string): boolean {
  if (!origin || typeof origin !== 'string') return false;

  const normalized = origin.trim().replace(/\/$/, '');

  // Local development origins
  if (normalized === 'http://localhost:3000' || normalized === 'http://127.0.0.1:3000') {
    return true;
  }

  // Explicitly configured custom/production app origin
  const appOrigin = process.env.APP_ORIGIN || process.env.NEXT_PUBLIC_APP_URL;
  if (appOrigin && normalized === appOrigin.trim().replace(/\/$/, '')) {
    return true;
  }

  // Allowed Firebase web domains
  const firebaseAuthDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  if (firebaseAuthDomain) {
    const cleanAuthDomain = firebaseAuthDomain.trim().replace(/\/$/, '');
    if (
      normalized === `https://${cleanAuthDomain}` ||
      normalized === `https://${cleanAuthDomain.replace('.firebaseapp.com', '.web.app')}`
    ) {
      return true;
    }
  }

  return false;
}

