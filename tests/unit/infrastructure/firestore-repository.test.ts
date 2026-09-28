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
  it('should clean up obsolete blocks and speakers on retry after a previous partial attempt', async () => {
    // Simulated Firestore store tracking active document paths
    const firestoreStore = new Map<string, unknown>();

    // Pre-populate store with partial writes from a failed attempt 1:
    // Attempt 1 wrote 3 blocks and 2 speakers, but failed before completing
    firestoreStore.set('transcriptions/job-retry-1/blocks/seg-1', { id: 'seg-1', text: 'Primeiro bloco' });
    firestoreStore.set('transcriptions/job-retry-1/blocks/seg-2', { id: 'seg-2', text: 'Segundo bloco obsoleto' });
    firestoreStore.set('transcriptions/job-retry-1/blocks/seg-3', { id: 'seg-3', text: 'Terceiro bloco obsoleto' });
    firestoreStore.set('transcriptions/job-retry-1/speakers/spk-1', { speakerId: 'spk-1', displayName: 'Juiz' });
    firestoreStore.set('transcriptions/job-retry-1/speakers/spk-2', { speakerId: 'spk-2', displayName: 'Testemunha B' });

    const createMockDocRef = (path: string) => {
      const parts = path.split('/');
      const id = parts[parts.length - 1];
      return {
        id,
        path,
        collection: (subName: string) => {
          const subPathPrefix = `${path}/${subName}/`;
          return {
            doc: (subId: string) => createMockDocRef(`${path}/${subName}/${subId}`),
            listDocuments: vi.fn(async () => {
              const matchingRefs: Array<{ id: string; path: string }> = [];
              for (const storedPath of firestoreStore.keys()) {
                if (storedPath.startsWith(subPathPrefix)) {
                  matchingRefs.push(createMockDocRef(storedPath));
                }
              }
              return matchingRefs;
            }),
          };
        },
      };
    };

    const mockBatch = {
      set: vi.fn((ref: { path: string }, data: unknown) => {
        firestoreStore.set(ref.path, data);
      }),
      delete: vi.fn((ref: { path: string }) => {
        firestoreStore.delete(ref.path);
      }),
      commit: vi.fn(async () => {}),
    };

    const mockDb = {
      collection: vi.fn(() => ({
        doc: vi.fn((jobId: string) => createMockDocRef(`transcriptions/${jobId}`)),
      })),
      batch: vi.fn(() => mockBatch),
    } as unknown as Firestore;

    const repository = new FirestoreTranscriptionRepository(mockDb);

    // Attempt 2: Canonical result contains only seg-1 and spk-1 (a smaller/refined set)
    const jobAttempt2 = new TranscriptionJob({
      id: 'job-retry-1',
      userId: 'user-retry-123',
      title: 'Audiência de Instrução',
      type: 'hearing',
      status: 'completed',
      caseReference: '0001-2026',
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 2,
      },
      result: {
        fullText: 'Texto canônico final.',
        speakers: [
          { speakerId: 'spk-1', technicalLabel: 'SPEAKER_00', displayName: 'Juiz' },
        ],
        segments: [
          {
            id: 'seg-1',
            speakerId: 'spk-1',
            technicalLabel: 'SPEAKER_00',
            displayName: 'Juiz',
            startTime: 0,
            endTime: 10,
            text: 'Texto canônico final.',
            confidence: 0.99,
          },
        ],
        summary: 'Resumo canônico.',
      },
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await repository.save(jobAttempt2);

    // Verify batch.delete was invoked for the obsolete documents
    expect(mockBatch.delete).toHaveBeenCalled();

    // Verify canonical documents exist
    expect(firestoreStore.has('transcriptions/job-retry-1/blocks/seg-1')).toBe(true);
    expect(firestoreStore.has('transcriptions/job-retry-1/speakers/spk-1')).toBe(true);
    expect(firestoreStore.has('transcriptions/job-retry-1/analyses/summary')).toBe(true);

    // CRITICAL: Obsolete documents from Attempt 1 MUST NOT exist in Firestore
    expect(firestoreStore.has('transcriptions/job-retry-1/blocks/seg-2')).toBe(false);
    expect(firestoreStore.has('transcriptions/job-retry-1/blocks/seg-3')).toBe(false);
    expect(firestoreStore.has('transcriptions/job-retry-1/speakers/spk-2')).toBe(false);

    // Total blocks remaining in store must be exactly 1
    const remainingBlocks = Array.from(firestoreStore.keys()).filter(k =>
      k.startsWith('transcriptions/job-retry-1/blocks/')
    );
    expect(remainingBlocks).toEqual(['transcriptions/job-retry-1/blocks/seg-1']);
  });

  it('RACE CONDITION GUARD: should ignore late worker save (processing, completed, failed) when session is cancelled', async () => {
    let commitCount = 0;
    const mockDocRef = {
      get: vi.fn(async () => ({
        exists: true,
        data: () => ({
          id: 'job-race-01',
          status: 'cancelled',
          cancelledAt: Timestamp.now(),
        }),
      })),
      collection: vi.fn(() => ({
        listDocuments: vi.fn(async () => []),
      })),
    };

    const mockBatch = {
      set: vi.fn(() => {}),
      commit: vi.fn(async () => {
        commitCount++;
      }),
    };

    const mockDb = {
      collection: vi.fn(() => ({
        doc: vi.fn(() => mockDocRef),
      })),
      batch: vi.fn(() => mockBatch),
    } as unknown as Firestore;

    const repository = new FirestoreTranscriptionRepository(mockDb);

    const statusesToTest: Array<'processing' | 'completed' | 'failed'> = ['processing', 'completed', 'failed'];

    for (const testStatus of statusesToTest) {
      const lateWorkerJob = new TranscriptionJob({
        id: 'job-race-01',
        userId: 'user-race-test',
        title: 'Audiência Cancelada pelo Usuário',
        type: 'hearing',
        status: testStatus,
        caseReference: null,
        audioMetadata: null,
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 2,
        },
        result: testStatus === 'completed' ? {
          fullText: 'Texto tardio do worker.',
          speakers: [],
          segments: [],
        } : null,
        errorMessage: testStatus === 'failed' ? 'Erro simulado no worker' : null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await repository.save(lateWorkerJob);
    }

    // None of processing, completed, or failed must commit or overwrite cancelled
    expect(commitCount).toBe(0);
    expect(mockBatch.commit).not.toHaveBeenCalled();
  });

  it('REGRESSÃO: sanitiza campos opcionais undefined em visualEvents (como visibleText) impedindo erro do Firestore', async () => {
    let capturedData: Record<string, unknown> | null = null;
    const mockDocRef = {
      collection: vi.fn(() => ({
        listDocuments: vi.fn(async () => []),
      })),
    };

    const mockBatch = {
      set: vi.fn((_ref: unknown, data: unknown) => {
        capturedData = data as Record<string, unknown>;
      }),
      commit: vi.fn(async () => {}),
    };

    const mockDb = {
      collection: vi.fn(() => ({
        doc: vi.fn(() => mockDocRef),
      })),
      batch: vi.fn(() => mockBatch),
    } as unknown as Firestore;

    const repository = new FirestoreTranscriptionRepository(mockDb);

    const jobWithUndefinedVisualEvent = new TranscriptionJob({
      id: 'job-undefined-visual-test',
      userId: 'user-undefined-test',
      title: 'Audiência de Instrução - Valmor X Marcos',
      type: 'hearing',
      status: 'completed',
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 2,
      },
      includeVisualDescription: true,
      visualDescriptionStatus: 'completed',
      result: {
        fullText: 'Texto com descrição visual.',
        speakers: [],
        segments: [],
        visualEvents: [
          {
            startTimeSeconds: 10,
            endTimeSeconds: 15,
            description: 'Juiz consulta processo no monitor',
            needsReview: false,
            visibleText: undefined, // OPTIONAL FIELD THAT CRASHED PRODUCTION
          },
        ],
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await repository.save(jobWithUndefinedVisualEvent);

    expect(mockBatch.commit).toHaveBeenCalled();
    expect(capturedData).not.toBeNull();
    const resultObj = (capturedData as unknown as Record<string, unknown>).result as Record<string, unknown>;
    expect(resultObj).toBeDefined();
    const events = resultObj.visualEvents as Array<Record<string, unknown>>;
    expect(events.length).toBe(1);
    // CRITICAL: visibleText MUST NOT be undefined in the saved object
    expect('visibleText' in events[0] && events[0].visibleText === undefined).toBe(false);
  });
});
