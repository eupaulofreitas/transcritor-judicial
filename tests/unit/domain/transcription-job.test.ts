import { describe, it, expect } from 'vitest';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { InvalidStateTransitionError } from '@/domain/errors/domain-errors';

describe('TranscriptionJob Entity', () => {
  function createTestJob() {
    return new TranscriptionJob({
      id: 'job-demo-01',
      userId: 'user-test-01',
      title: 'Arquivo de demonstração 01',
      type: 'general',
      status: 'pending',
      caseReference: 'REF-DEMO-01',
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 3,
      },
      result: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  it('should initialize with correct properties', () => {
    const job = createTestJob();
    expect(job.id).toBe('job-demo-01');
    expect(job.userId).toBe('user-test-01');
    expect(job.status).toBe('pending');
    expect(job.title).toBe('Arquivo de demonstração 01');
    expect(job.caseReference).toBe('REF-DEMO-01');
  });

  it('should throw an error when initialized without userId', () => {
    expect(
      () =>
        new TranscriptionJob({
          id: 'job-no-user',
          userId: '',
          title: 'Test Title',
          type: 'general',
          status: 'pending',
          diarizationConfig: {
            languageCode: 'pt-BR',
            enableSpeakerDiarization: true,
            minSpeakers: 1,
            maxSpeakers: 2,
          },
          createdAt: new Date(),
          updatedAt: new Date(),
        })
    ).toThrow('O identificador de usuário (userId) é obrigatório.');
  });

  it('should allow valid status transitions', () => {
    const job = createTestJob();
    job.updateStatus('uploading');
    expect(job.status).toBe('uploading');

    job.updateStatus('uploaded');
    expect(job.status).toBe('uploaded');

    job.updateStatus('processing');
    expect(job.status).toBe('processing');

    job.updateStatus('failed', 'Falha no processamento do arquivo de áudio.');
    expect(job.status).toBe('failed');
    expect(job.errorMessage).toBe('Falha no processamento do arquivo de áudio.');
  });

  it('should throw InvalidStateTransitionError on forbidden transition', () => {
    const job = createTestJob();
    expect(() => job.updateStatus('completed')).toThrow(InvalidStateTransitionError);
  });

  it('should update speaker display name in both speakers list and segments', () => {
    const job = createTestJob();
    job.updateStatus('uploading');
    job.updateStatus('uploaded');
    job.updateStatus('processing');

    job.attachResult({
      fullText: 'Texto sintético de exemplo para homologação.',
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
          endTime: 4.5,
          text: 'Texto sintético de exemplo para homologação.',
          confidence: 0.98,
          words: [],
        },
      ],
      summary: null,
    });

    expect(job.status).toBe('completed');

    job.updateSpeakerDisplayName('spk-01', 'Participante A');

    expect(job.result?.speakers[0].displayName).toBe('Participante A');
    expect(job.result?.segments[0].displayName).toBe('Participante A');
  });
});
