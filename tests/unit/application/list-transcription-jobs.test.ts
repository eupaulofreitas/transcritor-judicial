import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { ListTranscriptionJobsUseCase } from '@/application/use-cases/list-transcription-jobs.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { UnauthorizedError } from '@/domain/errors/domain-errors';

describe('ListTranscriptionJobsUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: ListTranscriptionJobsUseCase;

  const userA = 'user-a';
  const userB = 'user-b';

  beforeEach(async () => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new ListTranscriptionJobsUseCase(repository);

    // Seed jobs for userA
    await repository.save(
      new TranscriptionJob({
        id: 'job-a-1',
        userId: userA,
        title: 'Job 1 of User A',
        type: 'general',
        status: 'pending',
        caseReference: 'REF-A-1',
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 2,
        },
        createdAt: new Date(Date.now() - 1000),
        updatedAt: new Date(Date.now() - 1000),
      })
    );

    await repository.save(
      new TranscriptionJob({
        id: 'job-a-2',
        userId: userA,
        title: 'Job 2 of User A',
        type: 'hearing',
        status: 'completed',
        caseReference: null,
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 2,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );

    // Seed jobs for userB
    await repository.save(
      new TranscriptionJob({
        id: 'job-b-1',
        userId: userB,
        title: 'Job 1 of User B',
        type: 'deposition',
        status: 'pending',
        caseReference: null,
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 2,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );
  });

  it('should list only transcriptions belonging to the authenticated user', async () => {
    const result = await useCase.execute(userA);
    expect(result.total).toBe(2);
    expect(result.items.every(j => j.userId === userA)).toBe(true);

    const resultB = await useCase.execute(userB);
    expect(resultB.total).toBe(1);
    expect(resultB.items[0].id).toBe('job-b-1');
  });

  it('should filter transcriptions by type and status for the authenticated user', async () => {
    const result = await useCase.execute(userA, { status: 'completed' });
    expect(result.total).toBe(1);
    expect(result.items[0].id).toBe('job-a-2');
  });

  it('should throw UnauthorizedError when unauthenticated', async () => {
    await expect(useCase.execute('')).rejects.toThrow(UnauthorizedError);
  });
});
