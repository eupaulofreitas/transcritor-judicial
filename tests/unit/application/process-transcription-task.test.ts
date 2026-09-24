import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { ProcessTranscriptionTaskUseCase } from '@/application/use-cases/process-transcription-task.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/domain/errors/domain-errors';

describe('ProcessTranscriptionTaskUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let audioStorage: InMemoryAudioStorageAdapter;
  let useCase: ProcessTranscriptionTaskUseCase;

  const ownerUserId = 'user-owner-test';
  const otherUserId = 'user-intruder-test';
  const testJobId = 'job-task-process-01';
  const storageUri = `gs://transcritor-adv-paulo.firebasestorage.app/users/${ownerUserId}/transcriptions/${testJobId}/original/audiotest.mp3`;

  beforeEach(async () => {
    repository = new InMemoryTranscriptionRepository();
    audioStorage = new InMemoryAudioStorageAdapter();
    useCase = new ProcessTranscriptionTaskUseCase(repository, audioStorage);

    // Seed a standard job in 'uploaded' state ready for worker processing
    await repository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Audiência de Instrução 01',
        type: 'hearing',
        status: 'uploaded',
        caseReference: '0001234-56.2026.8.26.0100',
        audioMetadata: {
          fileName: 'audiotest.mp3',
          durationSeconds: 0,
          mimeType: 'audio/mpeg',
          fileSizeBytes: 5 * 1024 * 1024,
          storageUri,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 4,
        },
        createdAt: new Date('2026-09-24T10:00:00Z'),
        updatedAt: new Date('2026-09-24T10:05:00Z'),
      })
    );

    // Simulate physical presence of the audio in storage
    audioStorage.simulateUpload(
      storageUri,
      Buffer.alloc(5 * 1024 * 1024),
      'audio/mpeg',
      'audiotest.mp3'
    );
  });

  // 1. Valid payload & correct state update
  it('should successfully process valid payload and update status to processing', async () => {
    const result = await useCase.execute({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'hearing',
      version: '1.0',
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe('processing');
    expect(result.idempotent).toBe(false);
    expect(result.transcriptionId).toBe(testJobId);

    // Verify persisted state in repository
    const updatedJob = await repository.findById(testJobId);
    expect(updatedJob).not.toBeNull();
    expect(updatedJob?.status).toBe('processing');
    expect(updatedJob?.updatedAt.getTime()).toBeGreaterThan(
      new Date('2026-09-24T10:05:00Z').getTime()
    );
  });

  // 2. Invalid payload
  it('should reject invalid payload with ValidationError when transcriptionId is missing', async () => {
    await expect(
      useCase.execute({
        transcriptionId: '',
        userId: ownerUserId,
        jobType: 'hearing',
      })
    ).rejects.toThrow(ValidationError);
  });

  it('should reject invalid payload with ValidationError when userId is missing', async () => {
    await expect(
      useCase.execute({
        transcriptionId: testJobId,
        userId: '',
        jobType: 'hearing',
      })
    ).rejects.toThrow(ValidationError);
  });

  it('should reject invalid payload with ValidationError when jobType is missing', async () => {
    await expect(
      useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: '',
      })
    ).rejects.toThrow(ValidationError);
  });

  // 3. Nonexistent transcription
  it('should throw NotFoundError when transcription does not exist', async () => {
    await expect(
      useCase.execute({
        transcriptionId: 'non-existent-id-999',
        userId: ownerUserId,
        jobType: 'hearing',
      })
    ).rejects.toThrow(NotFoundError);
  });

  // 4. Mismatch of userId
  it('should throw ForbiddenError when payload userId does not match transcription owner', async () => {
    await expect(
      useCase.execute({
        transcriptionId: testJobId,
        userId: otherUserId,
        jobType: 'hearing',
      })
    ).rejects.toThrow(ForbiddenError);
  });

  // 5. Storage object missing
  it('should throw NotFoundError when audio object is absent from Cloud Storage', async () => {
    // Delete/simulate missing object
    await audioStorage.deleteAudio(storageUri);

    await expect(
      useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      })
    ).rejects.toThrow(NotFoundError);
  });

  it('should throw NotFoundError if transcription has no audioMetadata storageUri', async () => {
    const jobWithoutUri = await repository.findById(testJobId);
    if (jobWithoutUri) {
      jobWithoutUri.audioMetadata = null;
      await repository.save(jobWithoutUri);
    }

    await expect(
      useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      })
    ).rejects.toThrow(NotFoundError);
  });

  // 6. Idempotency on retry
  it('should be idempotent and return 2xx result without re-updating when status is already processing', async () => {
    // First trigger: status becomes 'processing'
    const firstResult = await useCase.execute({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'hearing',
    });
    expect(firstResult.status).toBe('processing');
    expect(firstResult.idempotent).toBe(false);

    const spySave = vi.spyOn(repository, 'save');

    // Second trigger (retry by Cloud Tasks): must be idempotent
    const secondResult = await useCase.execute({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'hearing',
    });

    expect(secondResult.success).toBe(true);
    expect(secondResult.status).toBe('processing');
    expect(secondResult.idempotent).toBe(true);
    // Repository.save should NOT have been called again
    expect(spySave).not.toHaveBeenCalled();
  });

  it('should be idempotent when status is already completed', async () => {
    const job = await repository.findById(testJobId);
    job?.updateStatus('processing');
    job?.updateStatus('completed');
    if (job) await repository.save(job);

    const result = await useCase.execute({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'hearing',
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe('completed');
    expect(result.idempotent).toBe(true);
  });

  // 7. Retrying a failed task
  it('should transition from failed to processing when retrying a failed task', async () => {
    const job = await repository.findById(testJobId);
    job?.updateStatus('failed', 'Simulated failure');
    if (job) await repository.save(job);

    const result = await useCase.execute({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'hearing',
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe('processing');
    expect(result.idempotent).toBe(false);

    const updatedJob = await repository.findById(testJobId);
    expect(updatedJob?.status).toBe('processing');
  });
});
