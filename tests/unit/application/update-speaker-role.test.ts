import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { UpdateSpeakerRoleUseCase } from '@/application/use-cases/update-speaker-role.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { NotFoundError } from '@/domain/errors/domain-errors';

describe('UpdateSpeakerRoleUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: UpdateSpeakerRoleUseCase;

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new UpdateSpeakerRoleUseCase(repository);
  });

  it('should update speaker role and name on existing completed job', async () => {
    const job = new TranscriptionJob({
      id: 'job-abc',
      caseId: null,
      caseNumber: null,
      title: 'Depoimento Pessoal',
      type: 'deposition',
      status: 'completed',
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 3,
      },
      result: {
        fullText: 'Sim senhor juiz.',
        detectedSpeakers: [
          { speakerTag: 'SPEAKER_01', assignedRole: 'unknown', assignedName: null },
        ],
        segments: [
          {
            id: 's1',
            speakerTag: 'SPEAKER_01',
            speakerRole: 'unknown',
            speakerName: null,
            startTime: 0,
            endTime: 2,
            text: 'Sim senhor juiz.',
            confidence: 0.99,
            words: [],
          },
        ],
        analysis: null,
      },
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await repository.save(job);

    const updated = await useCase.execute('job-abc', {
      speakerTag: 'SPEAKER_01',
      assignedRole: 'defendant',
      assignedName: 'Carlos Eduardo (Réu)',
    });

    expect(updated.result?.detectedSpeakers[0].assignedRole).toBe('defendant');
    expect(updated.result?.detectedSpeakers[0].assignedName).toBe('Carlos Eduardo (Réu)');
    expect(updated.result?.segments[0].speakerRole).toBe('defendant');
  });

  it('should throw NotFoundError if job does not exist', async () => {
    await expect(
      useCase.execute('non-existent-id', {
        speakerTag: 'SPEAKER_01',
        assignedRole: 'judge',
      })
    ).rejects.toThrow(NotFoundError);
  });
});
