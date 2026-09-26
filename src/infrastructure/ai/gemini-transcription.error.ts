import { UpstreamErrorDiagnostics } from './gemini-diagnostics';

export type GeminiTranscriptionErrorCode =
  | 'FILES_UPLOAD_FAILED'
  | 'INTERACTION_FAILED'
  | 'EMPTY_RESPONSE'
  | 'MISSING_SPEAKER'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_TIMESTAMP_SEQUENCE'
  | 'INVALID_BYTE_OFFSET'
  | 'UNAUTHORIZED'
  | 'QUOTA_EXCEEDED'
  | 'INVALID_MEDIA'
  | 'INVALID_PARAMETER'
  | 'UNKNOWN_ERROR';

/**
 * Custom infrastructure error for Gemini 3.5 Transcribe operations.
 * Protects internal sensitive values (API keys, internal headers, system stacks)
 * from being leaked while retaining structured codes and diagnostic messages for server logs.
 */
export class GeminiTranscriptionError extends Error {
  public readonly code: GeminiTranscriptionErrorCode;
  public readonly originalError?: unknown;
  public readonly diagnostics?: UpstreamErrorDiagnostics;
  public readonly timestamp: string;

  constructor(
    message: string,
    code: GeminiTranscriptionErrorCode = 'UNKNOWN_ERROR',
    originalError?: unknown,
    diagnostics?: UpstreamErrorDiagnostics
  ) {
    super(message);
    this.name = 'GeminiTranscriptionError';
    this.code = code;
    this.originalError = originalError;
    this.diagnostics = diagnostics;
    this.timestamp = new Date().toISOString();
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
