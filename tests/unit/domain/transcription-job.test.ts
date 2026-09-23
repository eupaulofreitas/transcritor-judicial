import { describe, it, expect } from 'vitest';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { InvalidStateTransitionError } from '@/domain/errors/domain-errors';

describe('TranscriptionJob Entity', () => {
  function createTestJob() {
    return new TranscriptionJob({
      id: 'job-123',
      caseId: null,
      caseNumber: '5001234-56.2024.8.26.0100',
      title: 'Audiência Cível',
      type: 'hearing',
      status: 'pending',
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 5,
      },
      result: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  it('should initialize with correct properties', () => {
    const job = createTestJob();
    expect(job.id).toBe('job-123');
    expect(job.status).toBe('pending');
    expect(job.title).toBe('Audiência Cível');
  });

  it('should allow valid status transitions', () => {
    const job = createTestJob();
    job.updateStatus('uploading');
    expect(job.status).toBe('uploading');

    job.updateStatus('uploaded');
    expect(job.status).toBe('uploaded');

    job.updateStatus('processing');
    expect(job.status).toBe('processing');

    job.updateStatus('failed', 'Falha no codec de áudio');
    expect(job.status).toBe('failed');
    expect(job.errorMessage).toBe('Falha no codec de áudio');
  });

  it('should throw InvalidStateTransitionError on forbidden transition', () => {
    const job = createTestJob();
    // Cannot go directly from pending to completed
    expect(() => job.updateStatus('completed')).toThrow(InvalidStateTransitionError);
  });

  it('should update speaker roles in both detectedSpeakers and segments', () => {
    const job = createTestJob();
    job.updateStatus('uploading');
    job.updateStatus('uploaded');
    job.updateStatus('processing');

    job.attachResult({
      fullText: 'Texto transcrito de teste',
      detectedSpeakers: [
        { speakerTag: 'SPEAKER_01', assignedRole: 'unknown', assignedName: null },
      ],
      segments: [
        {
          id: 'seg-1',
          speakerTag: 'SPEAKER_01',
          speakerRole: 'unknown',
          speakerName: null,
          startTime: 0,
          endTime: 5,
          text: 'Texto transcrito',
          confidence: 0.95,
          words: [],
        },
      ],
      analysis: null,
    });

    expect(job.status).toBe('completed');

    job.updateSpeakerRole('SPEAKER_01', 'judge', 'Dr. Paulo Juiz');

    expect(job.result?.detectedSpeakers[0].assignedRole).toBe('judge');
    expect(job.result?.detectedSpeakers[0].assignedName).toBe('Dr. Paulo Juiz');
    expect(job.result?.segments[0].speakerRole).toBe('judge');
    expect(job.result?.segments[0].speakerName).toBe('Dr. Paulo Juiz');
  });
});
