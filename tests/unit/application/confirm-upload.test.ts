import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { InMemoryJobQueueAdapter } from '@/infrastructure/queue/in-memory-job-queue.adapter';
import { ConfirmUploadUseCase } from '@/application/use-cases/confirm-upload.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/domain/errors/domain-errors';

describe('ConfirmUploadUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let audioStorage: InMemoryAudioStorageAdapter;
  let jobQueue: InMemoryJobQueueAdapter;
  let useCase: ConfirmUploadUseCase;

  const ownerUserId = 'user-owner-100';
  const otherUserId = 'user-other-200';
  const testJobId = 'job-upload-test-01';
  const storageUri = 'gs://in-memory-audio-bucket/users/user-owner-100/transcriptions/job-upload-test-01/original/file.mp3';

  beforeEach(async () => {
    repository = new InMemoryTranscriptionRepository();
    audioStorage = new InMemoryAudioStorageAdapter();
    jobQueue = new InMemoryJobQueueAdapter();
    useCase = new ConfirmUploadUseCase(repository, audioStorage, jobQueue);

    // Seed a job in uploading state
    await repository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Depoimento Testemunha 01',
        type: 'deposition',
        status: 'uploading',
        caseReference: null,
        audioMetadata: {
          fileName: 'depoimento_real.mp3',
          durationSeconds: 0,
          mimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
          storageUri,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 3,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );
  });

  it('should successfully confirm upload, advance status to uploaded, and enqueue minimal job task', async () => {
    // Simulate real object in storage
    const fakeAudioBuffer = Buffer.alloc(10 * 1024 * 1024); // 10 MB
    audioStorage.simulateUpload(storageUri, fakeAudioBuffer, 'audio/mpeg', 'depoimento_real.mp3');

    const result = await useCase.execute(ownerUserId, {
      transcriptionId: testJobId,
    });

    expect(result.status).toBe('uploaded');
    expect(result.audioMetadata?.fileSizeBytes).toBe(10 * 1024 * 1024);

    // Verify task queue
    expect(jobQueue.enqueuedTasks.size).toBe(1);
    const taskEntry = Array.from(jobQueue.enqueuedTasks.values())[0];
    expect(taskEntry.params.transcriptionId).toBe(testJobId);
    expect(taskEntry.params.userId).toBe(ownerUserId);
    expect(taskEntry.params.jobType).toBe('deposition');
    // Ensure media binary is NEVER passed to the queue
    expect((taskEntry.params as unknown as Record<string, unknown>).data).toBeUndefined();
    expect((taskEntry.params as unknown as Record<string, unknown>).audioBase64).toBeUndefined();
  });

  it('should reject confirmation when physical object does NOT exist in Storage', async () => {
    // Object was never uploaded to Storage
    await expect(
      useCase.execute(ownerUserId, {
        transcriptionId: testJobId,
      })
    ).rejects.toThrow('Arquivo de mídia não encontrado no armazenamento.');
  });

  it('should reject confirmation if physical object exceeds limit (default 1024 MB)', async () => {
    // Simulate an object that physically exceeds limit
    audioStorage.simulateUpload(
      storageUri,
      Buffer.alloc(100), // mock buffer
      'audio/mpeg',
      'depoimento_real.mp3'
    );
    // Artificially modify verified size to 1025 MB
    const origVerify = audioStorage.verifyUploadedObject.bind(audioStorage);
    audioStorage.verifyUploadedObject = async (uri: string) => {
      const res = await origVerify(uri);
      return { ...res, sizeBytes: 1025 * 1024 * 1024 };
    };

    await expect(
      useCase.execute(ownerUserId, {
        transcriptionId: testJobId,
      })
    ).rejects.toThrow('excede o limite máximo permitido de 1024 MB');
  });

  it('should reject confirmation if physical object has unauthorized MIME type', async () => {
    audioStorage.simulateUpload(
      storageUri,
      Buffer.alloc(1024),
      'application/pdf',
      'falso_audio.pdf'
    );

    await expect(
      useCase.execute(ownerUserId, {
        transcriptionId: testJobId,
      })
    ).rejects.toThrow('tipo MIME não autorizado');
  });

  it('should reject confirmation by another user with ForbiddenError', async () => {
    audioStorage.simulateUpload(storageUri, Buffer.alloc(1024), 'audio/mpeg', 'audio.mp3');

    await expect(
      useCase.execute(otherUserId, {
        transcriptionId: testJobId,
      })
    ).rejects.toThrow(ForbiddenError);
  });

  it('should be idempotent if called again after successful upload', async () => {
    audioStorage.simulateUpload(storageUri, Buffer.alloc(1024), 'audio/mpeg', 'audio.mp3');

    // First call
    const firstResult = await useCase.execute(ownerUserId, { transcriptionId: testJobId });
    expect(firstResult.status).toBe('uploaded');
    expect(jobQueue.enqueuedTasks.size).toBe(1);

    // Second call (idempotency check)
    const secondResult = await useCase.execute(ownerUserId, { transcriptionId: testJobId });
    expect(secondResult.status).toBe('uploaded');
    // Task should NOT have been re-enqueued
    expect(jobQueue.enqueuedTasks.size).toBe(1);
  });

  it('should throw NotFoundError if transcription does not exist', async () => {
    await expect(
      useCase.execute(ownerUserId, { transcriptionId: 'non-existent' })
    ).rejects.toThrow(NotFoundError);
  });

  it('should throw UnauthorizedError if user is not authenticated', async () => {
    await expect(
      useCase.execute('', { transcriptionId: testJobId })
    ).rejects.toThrow(UnauthorizedError);
  });
});
