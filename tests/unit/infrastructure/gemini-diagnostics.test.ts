import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  sanitizeUpstreamString,
  extractGeminiErrorDiagnostics,
} from '@/infrastructure/ai/gemini-diagnostics';
import { GeminiSpeechToTextAdapter, GeminiClientLike } from '@/infrastructure/ai/gemini-speech-to-text.adapter';
import { GeminiTranscriptionError } from '@/infrastructure/ai/gemini-transcription.error';
import * as loggerModule from '@/infrastructure/logging/logger';

describe('Gemini Upstream Diagnostics and Sanitization', () => {
  const originalEnvKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'real-secret-gemini-key-1234567890';
  });

  afterEach(() => {
    process.env.GEMINI_API_KEY = originalEnvKey;
    vi.restoreAllMocks();
  });

  describe('sanitizeUpstreamString', () => {
    it('redacts process.env.GEMINI_API_KEY if present in string', () => {
      const input = 'Error contacting service with key real-secret-gemini-key-1234567890 failed';
      const sanitized = sanitizeUpstreamString(input);
      expect(sanitized).not.toContain('real-secret-gemini-key-1234567890');
      expect(sanitized).toContain('[REDACTED_API_KEY]');
    });

    it('redacts standard Google AIza API keys', () => {
      const input = 'Invalid key AIzaSyD12345678901234567890123456789012 passed to API';
      const sanitized = sanitizeUpstreamString(input);
      expect(sanitized).not.toContain('AIzaSyD12345678901234567890123456789012');
      expect(sanitized).toContain('[REDACTED_API_KEY]');
    });

    it('redacts URL query parameters containing keys or tokens', () => {
      const url = 'https://generativelanguage.googleapis.com/upload/v1beta/files?key=AIzaSyXYZ1234567890123456789012345678901&uploadType=resumable';
      const sanitized = sanitizeUpstreamString(url);
      expect(sanitized).not.toContain('AIzaSyXYZ1234567890123456789012345678901');
      expect(sanitized).toContain('key=[REDACTED]');
      expect(sanitized).toContain('uploadType=resumable');
    });

    it('redacts Authorization and x-goog-api-key headers', () => {
      const input = 'Request headers: x-goog-api-key: AIzaSySecret1234567890123456789012345, authorization: Bearer ya29.a0AfH6SM...';
      const sanitized = sanitizeUpstreamString(input);
      expect(sanitized).not.toContain('AIzaSySecret1234567890123456789012345');
      expect(sanitized).not.toContain('ya29.a0AfH6SM');
      expect(sanitized).toContain('x-goog-api-key: [REDACTED]');
      expect(sanitized).toContain('authorization: [REDACTED]');
    });

    it('preserves benign diagnostic messages untouched', () => {
      const input = 'Connection reset by peer at generativelanguage.googleapis.com';
      const sanitized = sanitizeUpstreamString(input);
      expect(sanitized).toBe(input);
    });
  });

  describe('extractGeminiErrorDiagnostics', () => {
    it('extracts status, code, reason, and sanitized message from Google RPC JSON error', () => {
      const rawApiError = {
        name: 'ApiError',
        status: 400,
        message: JSON.stringify({
          error: {
            code: 400,
            message: 'API key not valid. Please pass a valid API key.',
            status: 'INVALID_ARGUMENT',
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                reason: 'API_KEY_INVALID',
                domain: 'googleapis.com',
                metadata: {
                  service: 'generativelanguage.googleapis.com',
                },
              },
            ],
          },
        }),
      };

      const diag = extractGeminiErrorDiagnostics(rawApiError, 'gemini_files_upload');
      expect(diag.operation).toBe('gemini_files_upload');
      expect(diag.name).toBe('ApiError');
      expect(diag.status).toBe(400);
      expect(diag.code).toBe('INVALID_ARGUMENT');
      expect(diag.reason).toBe('API_KEY_INVALID');
      expect(diag.message).toBe('API key not valid. Please pass a valid API key.');
      expect(diag.details).toBeDefined();
    });

    it('handles standard Error with status and code properties', () => {
      const err = Object.assign(new Error('Quota exceeded for metric'), {
        name: 'GoogleQuotaError',
        status: 429,
        code: 'RESOURCE_EXHAUSTED',
      });

      const diag = extractGeminiErrorDiagnostics(err, 'gemini_files_upload');
      expect(diag.name).toBe('GoogleQuotaError');
      expect(diag.status).toBe(429);
      expect(diag.code).toBe('RESOURCE_EXHAUSTED');
      expect(diag.message).toBe('Quota exceeded for metric');
    });

    it('handles network error without status', () => {
      const err = Object.assign(new Error('getaddrinfo ENOTFOUND generativelanguage.googleapis.com'), {
        name: 'FetchError',
        code: 'ENOTFOUND',
      });

      const diag = extractGeminiErrorDiagnostics(err, 'gemini_files_upload');
      expect(diag.name).toBe('FetchError');
      expect(diag.status).toBeUndefined();
      expect(diag.code).toBe('ENOTFOUND');
      expect(diag.message).toContain('ENOTFOUND');
    });
  });

  describe('Integration with GeminiSpeechToTextAdapter', () => {
    it('logs structured error and includes diagnostics in GeminiTranscriptionError on files.upload failure', async () => {
      const logSpy = vi.spyOn(loggerModule, 'logStructured');

      const mockUpload = vi.fn().mockRejectedValue({
        name: 'ApiError',
        status: 403,
        message: JSON.stringify({
          error: {
            code: 403,
            message: 'Permission denied on resource projects/test/keys/AIzaSySecret1234567890123456789012345',
            status: 'PERMISSION_DENIED',
            details: [
              {
                reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
                domain: 'googleapis.com',
              },
            ],
          },
        }),
      });

      const client: GeminiClientLike = {
        files: {
          upload: mockUpload,
          delete: vi.fn(),
        },
        interactions: {
          create: vi.fn(),
        },
      };

      const adapter = new GeminiSpeechToTextAdapter(client);

      let thrownError: unknown;
      try {
        await adapter.transcribe({
          audioBuffer: Buffer.from('test-audio'),
          mimeType: 'audio/flac',
          fileName: 'audio.flac',
        });
      } catch (err) {
        thrownError = err;
      }

      // 1. Throws GeminiTranscriptionError with FILES_UPLOAD_FAILED
      expect(thrownError).toBeInstanceOf(GeminiTranscriptionError);
      const gErr = thrownError as GeminiTranscriptionError;
      expect(gErr.code).toBe('FILES_UPLOAD_FAILED');
      // 2. User-facing message is generic
      expect(gErr.message).toBe('Falha no upload do áudio para a Gemini Files API.');

      // 3. Diagnostics attached to error
      expect(gErr.diagnostics).toBeDefined();
      expect(gErr.diagnostics?.status).toBe(403);
      expect(gErr.diagnostics?.code).toBe('PERMISSION_DENIED');
      expect(gErr.diagnostics?.reason).toBe('ACCESS_TOKEN_SCOPE_INSUFFICIENT');
      // 4. API key was redacted from diagnostics message
      expect(gErr.diagnostics?.message).not.toContain('AIzaSySecret1234567890123456789012345');
      expect(gErr.diagnostics?.message).toContain('[REDACTED_API_KEY]');

      // 5. logStructured was called with operation gemini_files_upload
      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'ERROR',
          operation: 'gemini_files_upload',
          upstreamStatus: 403,
          upstreamReason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
        })
      );
    });
  });
});
