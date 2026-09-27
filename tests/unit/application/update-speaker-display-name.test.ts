import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { UpdateSpeakerDisplayNameUseCase } from '@/application/use-cases/update-speaker-display-name.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/domain/errors/domain-errors';

describe('UpdateSpeakerDisplayNameUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: UpdateSpeakerDisplayNameUseCase;
  const ownerUserId = 'user-owner-01';
  const otherUserId = 'user-other-02';

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new UpdateSpeakerDisplayNameUseCase(repository);
  });

  function createSampleJob(jobId: string, userId: string = ownerUserId) {
    return new TranscriptionJob({
      id: jobId,
      userId,
      title: 'Arquivo de demonstração 01',
      type: 'general',
      status: 'completed',
      caseReference: null,
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 2,
      },
      result: {
        fullText: 'Texto sintético de homologação.',
        speakers: [
          {
            speakerId: 'spk-01',
            technicalLabel: 'SPEAKER_00',
            displayName: 'Falante 1',
          },
        ],
        segments: [
          {
            id: 'seg-01',
            speakerId: 'spk-01',
            technicalLabel: 'SPEAKER_00',
            displayName: 'Falante 1',
            startTime: 0,
            endTime: 2.5,
            text: 'Texto sintético de homologação.',
            confidence: 0.99,
            words: [],
          },
        ],
        summary: null,
      },
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  it('should update speaker display name on existing completed job when caller is owner', async () => {
    const job = createSampleJob('job-demo-99', ownerUserId);
    await repository.save(job);

    const updated = await useCase.execute(ownerUserId, 'job-demo-99', {
      speakerId: 'spk-01',
      displayName: 'Participante Alpha',
      role: 'Advogado(a)',
      notes: 'OAB/SP 123.456',
    });

    expect(updated.result?.speakers[0].displayName).toBe('Participante Alpha');
    expect(updated.result?.speakers[0].role).toBe('Advogado(a)');
    expect(updated.result?.speakers[0].notes).toBe('OAB/SP 123.456');
    expect(updated.result?.speakers[0].manuallyConfirmed).toBe(true);
    expect(updated.result?.segments[0].displayName).toBe('Participante Alpha');
    expect(updated.result?.segments[0].role).toBe('Advogado(a)');
  });


  it('should reject modification by another user with ForbiddenError', async () => {
    const job = createSampleJob('job-demo-99', ownerUserId);
    await repository.save(job);

    await expect(
      useCase.execute(otherUserId, 'job-demo-99', {
        speakerId: 'spk-01',
        displayName: 'Participante Inválido',
      })
    ).rejects.toThrow(ForbiddenError);
  });

  it('should throw NotFoundError if job does not exist', async () => {
    await expect(
      useCase.execute(ownerUserId, 'non-existent-id', {
        speakerId: 'spk-01',
        displayName: 'Participante Alpha',
      })
    ).rejects.toThrow(NotFoundError);
  });

  it('should throw UnauthorizedError if caller is not authenticated', async () => {
    await expect(
      useCase.execute('', 'job-demo-99', {
        speakerId: 'spk-01',
        displayName: 'Participante Alpha',
      })
    ).rejects.toThrow(UnauthorizedError);
  });

  it('should allow updating role and notes without displayName, leaving displayName undefined', async () => {
    const job = createSampleJob('job-demo-role-only', ownerUserId);
    await repository.save(job);

    const updated = await useCase.execute(ownerUserId, 'job-demo-role-only', {
      speakerId: 'spk-01',
      displayName: '',
      role: 'Magistrado(a)',
      notes: 'Observações específicas do juiz',
    });

    expect(updated.result?.speakers[0].displayName).toBeUndefined();
    expect(updated.result?.speakers[0].role).toBe('Magistrado(a)');
    expect(updated.result?.speakers[0].notes).toBe('Observações específicas do juiz');
    expect(updated.result?.speakers[0].manuallyConfirmed).toBe(true);
    expect(updated.result?.segments[0].displayName).toBeUndefined();
    expect(updated.result?.segments[0].role).toBe('Magistrado(a)');
  });

  it('should never save technical label (spk:0, Falante 1) as civil displayName', async () => {
    const job = createSampleJob('job-demo-generic-label', ownerUserId);
    await repository.save(job);

    const updated = await useCase.execute(ownerUserId, 'job-demo-generic-label', {
      speakerId: 'spk-01',
      displayName: 'SPEAKER_00',
      role: 'Advogado(a)',
      notes: 'Nota existente',
    });

    expect(updated.result?.speakers[0].displayName).toBeUndefined();
    expect(updated.result?.speakers[0].role).toBe('Advogado(a)');
    expect(updated.result?.speakers[0].notes).toBe('Nota existente');
  });
});

