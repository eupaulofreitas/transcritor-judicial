import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { UpdateSpeakerDisplayNameUseCase } from '@/application/use-cases/update-speaker-display-name.use-case';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { NotFoundError } from '@/domain/errors/domain-errors';

describe('UpdateSpeakerDisplayNameUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let useCase: UpdateSpeakerDisplayNameUseCase;

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    useCase = new UpdateSpeakerDisplayNameUseCase(repository);
  });

  it('should update speaker display name on existing completed job', async () => {
    const job = new TranscriptionJob({
      id: 'job-demo-99',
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

    await repository.save(job);

    const updated = await useCase.execute('job-demo-99', {
      speakerId: 'spk-01',
      displayName: 'Participante Alpha',
    });

    expect(updated.result?.speakers[0].displayName).toBe('Participante Alpha');
    expect(updated.result?.segments[0].displayName).toBe('Participante Alpha');
  });

  it('should throw NotFoundError if job does not exist', async () => {
    await expect(
      useCase.execute('non-existent-id', {
        speakerId: 'spk-01',
        displayName: 'Participante Alpha',
      })
    ).rejects.toThrow(NotFoundError);
  });
});
