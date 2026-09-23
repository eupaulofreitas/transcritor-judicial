import { describe, it, expect, vi } from 'vitest';
import { GCSAudioStorageAdapter } from '@/infrastructure/storage/gcs-audio-storage.adapter';
import { Storage } from '@google-cloud/storage';

describe('GCSAudioStorageAdapter', () => {
  it('should generate secure V4 signed upload URL and isolate paths under users/{uid}/transcriptions/{id}/original/', async () => {
    let capturedOptions: unknown = null;
    let capturedPath = '';

    const mockFile = {
      getSignedUrl: vi.fn(async (options) => {
        capturedOptions = options;
        return ['https://storage.googleapis.com/test-bucket/signed-url?token=xyz'];
      }),
    };

    const mockBucket = {
      file: vi.fn((path: string) => {
        capturedPath = path;
        return mockFile;
      }),
    };

    const mockStorage = {
      bucket: vi.fn(() => mockBucket),
    } as unknown as Storage;

    const adapter = new GCSAudioStorageAdapter('test-audio-bucket', mockStorage);

    const result = await adapter.generateSignedUploadUrl({
      userId: 'user-auth-55',
      transcriptionId: 'job-999',
      originalFileName: 'gravação_audiência_original.mp3',
      mimeType: 'audio/mpeg',
    });

    expect(result.uploadUrl).toBe('https://storage.googleapis.com/test-bucket/signed-url?token=xyz');
    expect(result.storageUri).toContain('gs://test-audio-bucket/users/user-auth-55/transcriptions/job-999/original/');
    expect(result.storageUri).toContain('.mp3');

    // Crucial rule: original file name must NEVER appear in the object path
    expect(capturedPath).not.toContain('gravação');
    expect(capturedPath).not.toContain('audiência');
    expect(capturedPath.startsWith('users/user-auth-55/transcriptions/job-999/original/')).toBe(true);

    const opts = capturedOptions as { version: string; action: string; contentType: string };
    expect(opts.version).toBe('v4');
    expect(opts.action).toBe('write');
    expect(opts.contentType).toBe('audio/mpeg');
  });

  it('should verify uploaded object existence, size, and MIME from storage metadata', async () => {
    const mockFile = {
      exists: vi.fn(async () => [true]),
      getMetadata: vi.fn(async () => [
        {
          size: '15400200',
          contentType: 'audio/wav',
          updated: '2026-09-23T12:00:00.000Z',
          metadata: {
            'original-name': encodeURIComponent('depoimento.wav'),
          },
        },
      ]),
    };

    const mockBucket = {
      file: vi.fn(() => mockFile),
    };

    const mockStorage = {
      bucket: vi.fn(() => mockBucket),
    } as unknown as Storage;

    const adapter = new GCSAudioStorageAdapter('test-bucket', mockStorage);
    const meta = await adapter.verifyUploadedObject('gs://test-bucket/users/u1/transcriptions/j1/original/uuid.wav');

    expect(meta.exists).toBe(true);
    expect(meta.sizeBytes).toBe(15400200);
    expect(meta.contentType).toBe('audio/wav');
    expect(meta.originalFileName).toBe('depoimento.wav');
  });

  it('should return exists: false when physical object does not exist', async () => {
    const mockFile = {
      exists: vi.fn(async () => [false]),
    };

    const mockBucket = {
      file: vi.fn(() => mockFile),
    };

    const mockStorage = {
      bucket: vi.fn(() => mockBucket),
    } as unknown as Storage;

    const adapter = new GCSAudioStorageAdapter('test-bucket', mockStorage);
    const meta = await adapter.verifyUploadedObject('gs://test-bucket/users/u1/transcriptions/j1/original/missing.wav');

    expect(meta.exists).toBe(false);
    expect(meta.sizeBytes).toBe(0);
  });
});
