import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { GetTranscriptionJobUseCase } from '@/application/use-cases/get-transcription-job.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/domain/errors/domain-errors';

describe('GetTranscriptionJobUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: GetTranscriptionJobUseCase;

  const ownerUserId = 'user-owner-01';
  const otherUserId = 'user-other-02';

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new GetTranscriptionJobUseCase(repository);
  });

  function createJob(id: string, userId: string = ownerUserId) {
    return new TranscriptionJob({
      id,
      userId,
      title: 'Arquivo de Teste',
      type: 'general',
      status: 'pending',
      caseReference: null,
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 2,
      },
      result: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  it('should allow owner to access their own transcription job', async () => {
    const job = createJob('job-001', ownerUserId);
    await repository.save(job);

    const result = await useCase.execute(ownerUserId, 'job-001');
    expect(result.id).toBe('job-001');
    expect(result.userId).toBe(ownerUserId);
  });

  it('should reject access to another user resource with ForbiddenError', async () => {
    const job = createJob('job-001', ownerUserId);
    await repository.save(job);

    await expect(useCase.execute(otherUserId, 'job-001')).rejects.toThrow(ForbiddenError);
  });

  it('should throw NotFoundError if job does not exist', async () => {
    await expect(useCase.execute(ownerUserId, 'non-existent-job')).rejects.toThrow(NotFoundError);
  });

  it('should throw UnauthorizedError if caller is not authenticated', async () => {
    await expect(useCase.execute('', 'job-001')).rejects.toThrow(UnauthorizedError);
  });
});
