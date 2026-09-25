import { describe, it, expect, vi } from 'vitest';
import { GCSAudioStorageAdapter } from '@/infrastructure/storage/gcs-audio-storage.adapter';
import { Storage } from '@google-cloud/storage';

describe('GCSAudioStorageAdapter', () => {
  it('should initiate secure Resumable Upload session and isolate paths under users/{uid}/transcriptions/{id}/original/', async () => {
    let capturedOptions: unknown = null;
    let capturedPath = '';

    const mockFile = {
      createResumableUpload: vi.fn(async (options) => {
        capturedOptions = options;
        return ['https://storage.googleapis.com/upload/storage/v1/b/test-audio-bucket/o?uploadType=resumable&upload_id=xyz'];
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

    const result = await adapter.createResumableUploadSession({
      userId: 'user-auth-55',
      transcriptionId: 'job-999',
      originalFileName: 'gravação_audiência_original.mp3',
      mimeType: 'audio/mpeg',
      fileSizeBytes: 50 * 1024 * 1024,
    });

    expect(result.uploadUrl).toBe('https://storage.googleapis.com/upload/storage/v1/b/test-audio-bucket/o?uploadType=resumable&upload_id=xyz');
    expect(result.storageUri).toContain('gs://test-audio-bucket/users/user-auth-55/transcriptions/job-999/original/');
    expect(result.storageUri).toContain('.mp3');

    // Crucial rule: original file name must NEVER appear in the object path
    expect(capturedPath).not.toContain('gravação');
    expect(capturedPath).not.toContain('audiência');
    expect(capturedPath.startsWith('users/user-auth-55/transcriptions/job-999/original/')).toBe(true);

    const opts = capturedOptions as { origin: string; metadata: { contentType: string; metadata: Record<string, string> } };
    expect(opts.origin).toBe('*');
    expect(opts.metadata.contentType).toBe('audio/mpeg');
    expect(opts.metadata.metadata['user-id']).toBe('user-auth-55');
    expect(opts.metadata.metadata['transcription-id']).toBe('job-999');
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

  it('should forward explicit origin parameter to createResumableUpload options', async () => {
    let capturedOptions: unknown = null;

    const mockFile = {
      createResumableUpload: vi.fn(async (options) => {
        capturedOptions = options;
        return ['https://storage.googleapis.com/upload/storage/v1/b/test-audio-bucket/o?uploadType=resumable&upload_id=abc'];
      }),
    };

    const mockBucket = {
      file: vi.fn(() => mockFile),
    };

    const mockStorage = {
      bucket: vi.fn(() => mockBucket),
    } as unknown as Storage;

    const adapter = new GCSAudioStorageAdapter('test-audio-bucket', mockStorage);

    await adapter.createResumableUploadSession({
      userId: 'user-auth-66',
      transcriptionId: 'job-1000',
      originalFileName: 'depoimento.mp4',
      mimeType: 'video/mp4',
      fileSizeBytes: 20 * 1024 * 1024,
      origin: 'http://localhost:3000',
    });

    const opts = capturedOptions as { origin: string };
    expect(opts.origin).toBe('http://localhost:3000');
  });

  it('should securely download file to temp disk using stream, check size and clean up safely', async () => {
    const fs = await import('node:fs');
    const { Readable } = await import('node:stream');

    const fakeAudioData = Buffer.from('FAKE_AUDIO_SAMPLE_DATA_GCS_DOWNLOAD_TEST');
    const mockFile = {
      exists: vi.fn(async () => [true]),
      getMetadata: vi.fn(async () => [
        {
          size: String(fakeAudioData.length),
          contentType: 'audio/flac',
        },
      ]),
      createReadStream: vi.fn(() => Readable.from([fakeAudioData])),
    };

    const mockBucket = {
      file: vi.fn(() => mockFile),
    };

    const mockStorage = {
      bucket: vi.fn(() => mockBucket),
    } as unknown as Storage;

    const adapter = new GCSAudioStorageAdapter('test-audio-bucket', mockStorage);
    const downloaded = await adapter.downloadToFile({
      storageUri: 'gs://test-audio-bucket/users/u1/transcriptions/j1/original/sample.flac',
    });

    expect(downloaded.fileSizeBytes).toBe(fakeAudioData.length);
    expect(downloaded.mimeType).toBe('audio/flac');
    expect(fs.existsSync(downloaded.filePath)).toBe(true);

    const content = await fs.promises.readFile(downloaded.filePath);
    expect(content.equals(fakeAudioData)).toBe(true);

    // Test cleanup
    await downloaded.cleanup();
    expect(fs.existsSync(downloaded.filePath)).toBe(false);

    // Idempotent cleanup: second call should not throw
    await expect(downloaded.cleanup()).resolves.toBeUndefined();
  });

  it('should reject download from mismatched bucket', async () => {
    const mockStorage = {} as unknown as Storage;
    const adapter = new GCSAudioStorageAdapter('my-safe-bucket', mockStorage);

    await expect(
      adapter.downloadToFile({
        storageUri: 'gs://unauthorized-bucket/path/to/file.mp3',
      })
    ).rejects.toThrow(/Acesso negado ao bucket/);
  });

  it('should reject path traversal in download storageUri', async () => {
    const mockStorage = {} as unknown as Storage;
    const adapter = new GCSAudioStorageAdapter('my-safe-bucket', mockStorage);

    await expect(
      adapter.downloadToFile({
        storageUri: 'gs://my-safe-bucket/users/../../etc/passwd',
      })
    ).rejects.toThrow(/path traversal/);
  });
});

