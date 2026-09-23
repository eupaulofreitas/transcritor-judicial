import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { CreateTranscriptionJobUseCase } from '@/application/use-cases/create-transcription-job.use-case';
import { ValidationError } from '@/domain/errors/domain-errors';

describe('CreateTranscriptionJobUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: CreateTranscriptionJobUseCase;

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new CreateTranscriptionJobUseCase(repository);
  });

  it('should successfully create a transcription job with valid inputs', async () => {
    const output = await useCase.execute({
      title: 'Audiência de Conciliação',
      type: 'hearing',
      caseNumber: '5001234-83.2024.8.26.0100',
    });

    expect(output.id).toBeDefined();
    expect(output.title).toBe('Audiência de Conciliação');
    expect(output.status).toBe('pending');
    expect(output.caseNumber).toBe('5001234-83.2024.8.26.0100');

    const inDb = await repository.findById(output.id);
    expect(inDb).not.toBeNull();
    expect(inDb?.title).toBe('Audiência de Conciliação');
  });

  it('should reject titles shorter than 3 characters with ValidationError', async () => {
    await expect(
      useCase.execute({
        title: 'AB',
        type: 'hearing',
      })
    ).rejects.toThrow(ValidationError);
  });

  it('should reject invalid CNJ process numbers with ValidationError', async () => {
    await expect(
      useCase.execute({
        title: 'Audiência de Julgamento',
        type: 'hearing',
        caseNumber: '5001234-99.2024.8.26.0100', // Invalid check digit
      })
    ).rejects.toThrow(ValidationError);
  });
});
