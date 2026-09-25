import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { RequestUploadUrlUseCase } from '@/application/use-cases/request-upload-url.use-case';
import { UnauthorizedError, ValidationError } from '@/domain/errors/domain-errors';

describe('RequestUploadUrlUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let audioStorage: InMemoryAudioStorageAdapter;
  let useCase: RequestUploadUrlUseCase;

  const testUserId = 'user-test-uuid-123';

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    audioStorage = new InMemoryAudioStorageAdapter();
    useCase = new RequestUploadUrlUseCase(repository, audioStorage);
  });

  it('should successfully issue a resumable upload session URI for valid audio file and create job in uploading state', async () => {
    const output = await useCase.execute(testUserId, {
      title: 'Audiência Inicial',
      type: 'hearing',
      caseReference: 'REF-2026-001',
      originalFileName: 'audiencia_01_original.mp3',
      mimeType: 'audio/mpeg',
      fileSizeBytes: 50 * 1024 * 1024, // 50 MB
    });

    expect(output.transcriptionId).toBeDefined();
    expect(output.uploadUrl).toBeDefined();
    expect(output.uploadUrl).toContain('uploadType=resumable');
    expect(output.storageUri).toBeDefined();
    expect(output.expiresAt).toBeInstanceOf(Date);

    // Verify secure path generation: users/{uid}/transcriptions/{transcriptionId}/original/{uuid}.mp3
    expect(output.storageUri).toContain(`users/${testUserId}/transcriptions/${output.transcriptionId}/original/`);
    // Ensure original file name is NEVER used as path
    expect(output.storageUri).not.toContain('audiencia_01_original');

    // Verify job in database
    const savedJob = await repository.findById(output.transcriptionId);
    expect(savedJob).not.toBeNull();
    expect(savedJob?.userId).toBe(testUserId);
    expect(savedJob?.status).toBe('uploading');
    expect(savedJob?.audioMetadata?.fileName).toBe('audiencia_01_original.mp3');
  });

  it('should accept valid video format (mp4)', async () => {
    const output = await useCase.execute(testUserId, {
      title: 'Oitiva em Vídeo',
      type: 'deposition',
      originalFileName: 'video_depoimento.mp4',
      mimeType: 'video/mp4',
      fileSizeBytes: 200 * 1024 * 1024, // 200 MB
    });

    expect(output.transcriptionId).toBeDefined();
    expect(output.storageUri).toContain('.mp4');
  });

  it('should reject unauthorized MIME types with ValidationError', async () => {
    const invalidMimes = [
      'application/pdf',
      'text/plain',
      'image/png',
      'application/zip',
      'application/octet-stream',
      'application/x-executable',
    ];

    for (const mimeType of invalidMimes) {
      await expect(
        useCase.execute(testUserId, {
          title: 'Arquivo Invalido',
          originalFileName: 'documento.pdf',
          mimeType,
          fileSizeBytes: 1024 * 1024,
        })
      ).rejects.toThrow(ValidationError);
    }
  });

  it('should reject declared file size exceeding limit (default 1024 MB) with ValidationError', async () => {
    const oversizedBytes = 1025 * 1024 * 1024; // 1025 MB

    await expect(
      useCase.execute(testUserId, {
        title: 'Arquivo Gigante',
        originalFileName: 'arquivo_enorme.mp4',
        mimeType: 'video/mp4',
        fileSizeBytes: oversizedBytes,
      })
    ).rejects.toThrow(ValidationError);
  });

  it('should reject unauthenticated caller with UnauthorizedError', async () => {
    await expect(
      useCase.execute('', {
        title: 'Sem Login',
        originalFileName: 'teste.mp3',
        mimeType: 'audio/mpeg',
        fileSizeBytes: 1024 * 1024,
      })
    ).rejects.toThrow(UnauthorizedError);
  });

  it('should propagate authorized origin option to audioStorage.createResumableUploadSession', async () => {
    const spy = vi.spyOn(audioStorage, 'createResumableUploadSession');

    const output = await useCase.execute(
      testUserId,
      {
        title: 'Audiência com Origin',
        type: 'hearing',
        originalFileName: 'audiencia.mp3',
        mimeType: 'audio/mpeg',
        fileSizeBytes: 10 * 1024 * 1024,
      },
      { origin: 'http://localhost:3000' }
    );

    expect(output.transcriptionId).toBeDefined();
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: 'http://localhost:3000',
      })
    );
  });

  it('should reject unauthorized origin with ValidationError', async () => {
    await expect(
      useCase.execute(
        testUserId,
        {
          title: 'Audiência Maliciosa',
          type: 'hearing',
          originalFileName: 'audiencia.mp3',
          mimeType: 'audio/mpeg',
          fileSizeBytes: 10 * 1024 * 1024,
        },
        { origin: 'http://malicious-origin.com' }
      )
    ).rejects.toThrow(ValidationError);
  });

  it('should allow execution without options.origin for backward compatibility', async () => {
    const spy = vi.spyOn(audioStorage, 'createResumableUploadSession');

    const output = await useCase.execute(testUserId, {
      title: 'Audiência Sem Origin',
      type: 'hearing',
      originalFileName: 'audiencia.mp3',
      mimeType: 'audio/mpeg',
      fileSizeBytes: 10 * 1024 * 1024,
    });

    expect(output.transcriptionId).toBeDefined();
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: undefined,
      })
    );
  });
});

