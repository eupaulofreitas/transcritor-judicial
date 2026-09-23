import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { CreateTranscriptionJobUseCase } from '@/application/use-cases/create-transcription-job.use-case';
import { UnauthorizedError, ValidationError } from '@/domain/errors/domain-errors';

describe('CreateTranscriptionJobUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: CreateTranscriptionJobUseCase;
  const testUserId = 'user-test-01';

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new CreateTranscriptionJobUseCase(repository);
  });

  it('should successfully create a transcription job with valid synthetic inputs', async () => {
    const output = await useCase.execute(testUserId, {
      title: 'Arquivo de demonstração 01',
      type: 'general',
      caseReference: 'REF-DEMO-001',
    });

    expect(output.id).toBeDefined();
    expect(output.userId).toBe(testUserId);
    expect(output.title).toBe('Arquivo de demonstração 01');
    expect(output.status).toBe('pending');
    expect(output.caseReference).toBe('REF-DEMO-001');

    const inDb = await repository.findById(output.id);
    expect(inDb).not.toBeNull();
    expect(inDb?.userId).toBe(testUserId);
    expect(inDb?.title).toBe('Arquivo de demonstração 01');
  });

  it('should reject unauthenticated caller with UnauthorizedError', async () => {
    await expect(
      useCase.execute('', {
        title: 'Arquivo de demonstração 01',
        type: 'general',
      })
    ).rejects.toThrow(UnauthorizedError);
  });

  it('should reject titles shorter than 3 characters with ValidationError', async () => {
    await expect(
      useCase.execute(testUserId, {
        title: 'AB',
        type: 'general',
      })
    ).rejects.toThrow(ValidationError);
  });

  it('should reject case references longer than 100 characters with ValidationError', async () => {
    await expect(
      useCase.execute(testUserId, {
        title: 'Arquivo de demonstração 01',
        caseReference: 'A'.repeat(101),
      })
    ).rejects.toThrow(ValidationError);
  });
});
