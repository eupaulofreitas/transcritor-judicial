import { describe, it, expect, vi } from 'vitest';
import { FirestoreTranscriptionRepository } from '@/infrastructure/repositories/firestore-transcription.repository';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { Firestore, Timestamp } from 'firebase-admin/firestore';

describe('FirestoreTranscriptionRepository', () => {
  it('should save job to Firestore with subcollections and userId', async () => {
    let capturedDocData: unknown = null;
    const capturedSubcollections: { path: string; data: unknown }[] = [];

    const mockDocRef = {
      collection: vi.fn((subName: string) => ({
        doc: vi.fn((subId: string) => {
          const path = `transcriptions/job-fs-1/${subName}/${subId}`;
          return {
            path,
            set: vi.fn((data) => {
              capturedSubcollections.push({ path, data });
            }),
          };
        }),
      })),
    };

    const mockBatch = {
      set: vi.fn((ref, data) => {
        if (!ref.path) {
          capturedDocData = data;
        } else {
          capturedSubcollections.push({ path: ref.path, data });
        }
      }),
      commit: vi.fn(async () => {}),
    };

    const mockCollection = {
      doc: vi.fn(() => mockDocRef),
    };

    const mockDb = {
      collection: vi.fn(() => mockCollection),
      batch: vi.fn(() => mockBatch),
    } as unknown as Firestore;

    const repository = new FirestoreTranscriptionRepository(mockDb);

    const job = new TranscriptionJob({
      id: 'job-fs-1',
      userId: 'user-firestore-test',
      title: 'Audiência Trabalhista',
      type: 'hearing',
      status: 'completed',
      caseReference: 'RT-001',
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 3,
      },
      result: {
        fullText: 'Texto integral da audiência.',
        speakers: [
          { speakerId: 'spk-1', technicalLabel: 'SPEAKER_00', displayName: 'Magistrado' },
        ],
        segments: [
          {
            id: 'seg-1',
            speakerId: 'spk-1',
            technicalLabel: 'SPEAKER_00',
            displayName: 'Magistrado',
            startTime: 0,
            endTime: 5,
            text: 'Texto integral da audiência.',
            confidence: 0.99,
          },
        ],
        summary: 'Resumo sintético.',
      },
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await repository.save(job);

    expect(mockBatch.commit).toHaveBeenCalled();
    const docData = capturedDocData as { id: string; userId: string; status: string };
    expect(docData.id).toBe('job-fs-1');
    expect(docData.userId).toBe('user-firestore-test');
    expect(docData.status).toBe('completed');

    // Verify subcollections stored in batch
    expect(capturedSubcollections.some(s => s.path.includes('/speakers/spk-1'))).toBe(true);
    expect(capturedSubcollections.some(s => s.path.includes('/blocks/seg-1'))).toBe(true);
    expect(capturedSubcollections.some(s => s.path.includes('/analyses/summary'))).toBe(true);
  });

  it('should find job by id and correctly map Firestore doc data to domain entity', async () => {
    const mockSnapshot = {
      exists: true,
      data: () => ({
        id: 'job-found-01',
        userId: 'user-owner-55',
        title: 'Depoimento Pessoal',
        type: 'deposition',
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
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      }),
    };

    const mockDocRef = {
      get: vi.fn(async () => mockSnapshot),
    };

    const mockDb = {
      collection: vi.fn(() => ({
        doc: vi.fn(() => mockDocRef),
      })),
    } as unknown as Firestore;

    const repository = new FirestoreTranscriptionRepository(mockDb);
    const job = await repository.findById('job-found-01');

    expect(job).not.toBeNull();
    expect(job?.id).toBe('job-found-01');
    expect(job?.userId).toBe('user-owner-55');
    expect(job?.title).toBe('Depoimento Pessoal');
  });
});
