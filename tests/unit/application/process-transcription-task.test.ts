import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { ProcessTranscriptionTaskUseCase } from '@/application/use-cases/process-transcription-task.use-case';
import {
  TranscriptionJob,
  TranscriptionResult,
} from '@/domain/entities/transcription-job';
import {
  NotFoundError,
  ValidationError,
} from '@/domain/errors/domain-errors';
import {
  MediaPreparationPort,
  PreparedMedia,
} from '@/application/ports/media-preparation.port';
import {
  MediaChunkingPort,
  MediaChunkSet,
} from '@/application/ports/media-chunking.port';
import { SpeechToTextPort } from '@/application/ports/speech-to-text.port';

describe('ProcessTranscriptionTaskUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let audioStorage: InMemoryAudioStorageAdapter;
  let mediaPreparation: MediaPreparationPort;
  let mediaChunking: MediaChunkingPort;
  let speechToText: SpeechToTextPort;
  let useCase: ProcessTranscriptionTaskUseCase;

  const ownerUserId = 'user-owner-test';
  const otherUserId = 'user-intruder-test';
  const testJobId = 'job-task-process-01';
  const storageUri = `gs://transcritor-adv-paulo.firebasestorage.app/users/${ownerUserId}/transcriptions/${testJobId}/original/audiotest.mp3`;

  // Spies for cleanup verification
  let downloadCleanupSpy: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let prepCleanupSpy: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let chunkCleanupSpy: ReturnType<typeof vi.fn<() => Promise<void>>>;

  beforeEach(async () => {
    repository = new InMemoryTranscriptionRepository();
    audioStorage = new InMemoryAudioStorageAdapter();

    downloadCleanupSpy = vi.fn(async () => {});
    prepCleanupSpy = vi.fn(async () => {});
    chunkCleanupSpy = vi.fn(async () => {});

    // Default mock for MediaPreparationPort
    mediaPreparation = {
      prepare: vi.fn(async (params) => {
        return {
          filePath: params.filePath,
          mimeType: 'audio/flac',
          durationSeconds: 30,
          sourceType: 'audio',
          isDerived: true,
          channels: 1,
          sampleRate: 16000,
          cleanup: prepCleanupSpy,
        } as PreparedMedia;
      }),
      probe: vi.fn(async () => ({
        durationSeconds: 30,
        hasAudio: true,
        hasVideo: false,
        channels: 1,
        sampleRate: 16000,
      })),
    };

    // Default mock for MediaChunkingPort (1 single chunk)
    mediaChunking = {
      chunk: vi.fn(async (params) => {
        return {
          sourceDurationSeconds: params.preparedMedia.durationSeconds,
          chunkDurationSeconds: 1500,
          chunks: [
            {
              chunkIndex: 0,
              filePath: params.preparedMedia.filePath,
              mimeType: 'audio/flac',
              startOffsetSeconds: 0,
              durationSeconds: params.preparedMedia.durationSeconds,
              endOffsetSeconds: params.preparedMedia.durationSeconds,
              isFinalChunk: true,
            },
          ],
          cleanup: chunkCleanupSpy,
        } as MediaChunkSet;
      }),
    };

    // Default mock for SpeechToTextPort
    speechToText = {
      transcribe: vi.fn(async (params) => {
        const offset = params.timeOffsetSeconds ?? 0;
        return {
          fullText: 'Texto da audiência verbatim.',
          segments: [
            {
              id: 'seg-001',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Magistrado',
              startTime: offset,
              endTime: offset + 5,
              text: 'Texto da audiência verbatim.',
              confidence: 0.98,
              words: [
                { word: 'Texto', startTime: offset, endTime: offset + 1, confidence: 0.99 },
                { word: 'da', startTime: offset + 1.1, endTime: offset + 1.5, confidence: 0.99 },
                { word: 'audiência', startTime: offset + 1.6, endTime: offset + 3, confidence: 0.98 },
                { word: 'verbatim.', startTime: offset + 3.1, endTime: offset + 5, confidence: 0.97 },
              ],
            },
          ],
          speakers: [
            {
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Magistrado',
            },
          ],
          summary: null,
        } as TranscriptionResult;
      }),
    };

    // Spy on audioStorage.downloadToFile to wrap cleanup
    const origDownload = audioStorage.downloadToFile.bind(audioStorage);
    vi.spyOn(audioStorage, 'downloadToFile').mockImplementation(async (params) => {
      const downloaded = await origDownload(params);
      const origCleanup = downloaded.cleanup;
      downloaded.cleanup = vi.fn(async () => {
        downloadCleanupSpy();
        await origCleanup();
      });
      return downloaded;
    });

    useCase = new ProcessTranscriptionTaskUseCase(
      repository,
      audioStorage,
      mediaPreparation,
      mediaChunking,
      speechToText
    );

    // Seed a standard job in 'uploaded' state ready for worker processing
    await repository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Audiência de Instrução 01',
        type: 'hearing',
        status: 'uploaded',
        caseReference: '0001234-56.2026.8.26.0100',
        audioMetadata: {
          fileName: 'audiotest.mp3',
          durationSeconds: 0,
          mimeType: 'audio/mpeg',
          fileSizeBytes: 5 * 1024 * 1024,
          storageUri,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 4,
        },
        createdAt: new Date('2026-09-24T10:00:00Z'),
        updatedAt: new Date('2026-09-24T10:05:00Z'),
      })
    );

    // Simulate physical presence of the audio in storage
    audioStorage.simulateUpload(
      storageUri,
      Buffer.alloc(5 * 1024 * 1024),
      'audio/mpeg',
      'audiotest.mp3'
    );
  });

  // ==========================================
  // 19. HAPPY PATH
  // ==========================================
  describe('19. Happy Path Execution', () => {
    it('A. Short file: download -> preparation -> 1 chunk -> transcribe -> persistence -> completed -> cleanup', async () => {
      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
        version: '1.0',
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('completed');
      expect(result.idempotent).toBe(false);
      expect(result.transcriptionId).toBe(testJobId);

      // Verify stages were executed
      expect(audioStorage.downloadToFile).toHaveBeenCalledWith({ storageUri });
      expect(mediaPreparation.prepare).toHaveBeenCalledTimes(1);
      expect(mediaChunking.chunk).toHaveBeenCalledTimes(1);
      expect(speechToText.transcribe).toHaveBeenCalledTimes(1);

      // Verify persisted state in repository
      const updatedJob = await repository.findById(testJobId);
      expect(updatedJob).not.toBeNull();
      expect(updatedJob?.status).toBe('completed');
      expect(updatedJob?.result).not.toBeNull();
      expect(updatedJob?.result?.fullText).toBe('Texto da audiência verbatim.');
      expect(updatedJob?.result?.segments).toHaveLength(1);
      expect(updatedJob?.result?.speakers).toHaveLength(1);

      // Cleanups must be called
      expect(chunkCleanupSpy).toHaveBeenCalledTimes(1);
      expect(prepCleanupSpy).toHaveBeenCalledTimes(1);
      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
    });

    it('B & C. Long file: N chunks sequential, correct timeOffsetSeconds, merge, order guarantee', async () => {
      // Setup chunking to return 3 sequential chunks
      const chunkDurations = [1500, 1500, 600];
      const offsets = [0, 1500, 3000];

      (mediaChunking.chunk as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        sourceDurationSeconds: 3600,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/chunk_0.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: offsets[0],
            durationSeconds: chunkDurations[0],
            endOffsetSeconds: offsets[0] + chunkDurations[0],
            isFinalChunk: false,
          },
          {
            chunkIndex: 1,
            filePath: '/tmp/chunk_1.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: offsets[1],
            durationSeconds: chunkDurations[1],
            endOffsetSeconds: offsets[1] + chunkDurations[1],
            isFinalChunk: false,
          },
          {
            chunkIndex: 2,
            filePath: '/tmp/chunk_2.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: offsets[2],
            durationSeconds: chunkDurations[2],
            endOffsetSeconds: offsets[2] + chunkDurations[2],
            isFinalChunk: true,
          },
        ],
        cleanup: chunkCleanupSpy,
      });

      // Track order and verify sequential execution: chunk 1 cannot start before chunk 0 completes
      let activeTranscribeCall: number | null = null;
      const callLog: { chunkIndex: number; timeOffset: number }[] = [];

      (speechToText.transcribe as ReturnType<typeof vi.fn>).mockImplementation(async (params) => {
        expect(activeTranscribeCall).toBeNull(); // Strict sequential: no concurrent call!

        const currentOffset = params.timeOffsetSeconds ?? 0;
        const currentIdx = offsets.indexOf(currentOffset);
        activeTranscribeCall = currentIdx;

        callLog.push({ chunkIndex: currentIdx, timeOffset: currentOffset });

        // Simulate async duration
        await new Promise((r) => setTimeout(r, 10));

        activeTranscribeCall = null;

        return {
          fullText: `Transcrição do bloco ${currentIdx}.`,
          segments: [
            {
              id: `seg-${currentIdx}`,
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante A',
              startTime: currentOffset,
              endTime: currentOffset + 10,
              text: `Transcrição do bloco ${currentIdx}.`,
              confidence: 0.95,
              words: [
                {
                  word: `Bloco${currentIdx}`,
                  startTime: currentOffset,
                  endTime: currentOffset + 5,
                  confidence: 0.95,
                },
              ],
            },
          ],
          speakers: [
            {
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante A',
            },
          ],
          summary: null,
        };
      });

      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
        version: '1.0',
      });

      expect(result.status).toBe('completed');

      // Verify transcribe called 3 times in strict sequential order with correct timeOffsetSeconds
      expect(speechToText.transcribe).toHaveBeenCalledTimes(3);
      expect(callLog).toEqual([
        { chunkIndex: 0, timeOffset: 0 },
        { chunkIndex: 1, timeOffset: 1500 },
        { chunkIndex: 2, timeOffset: 3000 },
      ]);

      // Verify merged result
      const job = await repository.findById(testJobId);
      expect(job?.result).not.toBeNull();
      expect(job?.result?.fullText).toContain('Transcrição do bloco 0.');
      expect(job?.result?.fullText).toContain('Transcrição do bloco 1.');
      expect(job?.result?.fullText).toContain('Transcrição do bloco 2.');
      expect(job?.result?.segments).toHaveLength(3);

      // Verify speaker IDs are namespaced per chunk
      expect(job?.result?.speakers.some((s) => s.speakerId.includes('chunk_000__spk:0'))).toBe(true);
      expect(job?.result?.speakers.some((s) => s.speakerId.includes('chunk_001__spk:0'))).toBe(true);
      expect(job?.result?.speakers.some((s) => s.speakerId.includes('chunk_002__spk:0'))).toBe(true);

      // Verify cleanup
      expect(chunkCleanupSpy).toHaveBeenCalledTimes(1);
      expect(prepCleanupSpy).toHaveBeenCalledTimes(1);
      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
    });
  });

  // ==========================================
  // 20. IDEMPOTÊNCIA
  // ==========================================
  describe('20. Idempotency & Edge Cases', () => {
    it('A. Job completed: transcribe not called, download not called, idempotent return', async () => {
      // First run to complete the job
      await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      vi.clearAllMocks();

      // Second trigger (e.g. duplicate Cloud Task delivery)
      const secondResult = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      expect(secondResult.success).toBe(true);
      expect(secondResult.status).toBe('completed');
      expect(secondResult.idempotent).toBe(true);

      // Side effects must NOT be repeated
      expect(audioStorage.downloadToFile).not.toHaveBeenCalled();
      expect(speechToText.transcribe).not.toHaveBeenCalled();
      expect(mediaPreparation.prepare).not.toHaveBeenCalled();
    });

    it('Job in active processing: idempotent return without concurrent reprocessing', async () => {
      const job = await repository.findById(testJobId);
      job?.updateStatus('processing');
      job!.updatedAt = new Date(); // Fresh
      await repository.save(job!);

      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('processing');
      expect(result.idempotent).toBe(true);

      expect(audioStorage.downloadToFile).not.toHaveBeenCalled();
      expect(speechToText.transcribe).not.toHaveBeenCalled();
    });

    it('B. Task/job incompatible: returns terminal failure on userId mismatch', async () => {
      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: otherUserId,
        jobType: 'hearing',
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe('failed');
      expect(result.terminal).toBe(true);
      expect(result.error?.code).toBe('FORBIDDEN');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');
      expect(speechToText.transcribe).not.toHaveBeenCalled();
    });

    it('B. Non-existent job throws NotFoundError', async () => {
      await expect(
        useCase.execute({
          transcriptionId: 'non-existent-id-999',
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow(NotFoundError);
    });

    it('C. Storage object missing: STT not called, returns terminal failure', async () => {
      await audioStorage.deleteAudio(storageUri);

      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      expect(result.success).toBe(false);
      expect(result.status).toBe('failed');
      expect(result.terminal).toBe(true);
      expect(result.error?.code).toBe('NOT_FOUND');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');
      expect(speechToText.transcribe).not.toHaveBeenCalled();
    });

    it('Invalid payload throws ValidationError', async () => {
      await expect(
        useCase.execute({
          transcriptionId: '',
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow(ValidationError);
    });
  });

  // ==========================================
  // 21. FALHAS & CLEANUP
  // ==========================================
  describe('21. Failure Handling and Mandatory Cleanup', () => {
    it('A. Download fails: error propagates, job marked failed, completed not persisted, cleanup runs', async () => {
      (audioStorage.downloadToFile as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('GCS connection timeout')
      );

      await expect(
        useCase.execute({
          transcriptionId: testJobId,
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow('GCS connection timeout');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');
      expect(job?.errorMessage).toContain('GCS connection timeout');

      expect(speechToText.transcribe).not.toHaveBeenCalled();
    });

    it('B. Media preparation fails: cleanup runs, job marked failed', async () => {
      (mediaPreparation.prepare as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('FFprobe could not detect audio stream')
      );

      await expect(
        useCase.execute({
          transcriptionId: testJobId,
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow('FFprobe could not detect audio stream');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');
      expect(job?.errorMessage).toContain('FFprobe could not detect audio stream');

      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
      expect(speechToText.transcribe).not.toHaveBeenCalled();
    });

    it('C. Chunking fails: downloaded and prepared media cleaned up, job marked failed', async () => {
      (mediaChunking.chunk as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('FFmpeg segmentation error')
      );

      await expect(
        useCase.execute({
          transcriptionId: testJobId,
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow('FFmpeg segmentation error');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');

      expect(prepCleanupSpy).toHaveBeenCalledTimes(1);
      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
      expect(speechToText.transcribe).not.toHaveBeenCalled();
    });

    it('D. Gemini fails on first chunk: all resources cleaned up, completed never set', async () => {
      (speechToText.transcribe as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('Gemini API 429 ResourceExhausted')
      );

      await expect(
        useCase.execute({
          transcriptionId: testJobId,
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow('Gemini API 429 ResourceExhausted');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');
      expect(job?.result).toBeNull();

      expect(chunkCleanupSpy).toHaveBeenCalledTimes(1);
      expect(prepCleanupSpy).toHaveBeenCalledTimes(1);
      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
    });

    it('E. Gemini fails on intermediate chunk (chunk 1): partial results discarded, cleanup runs', async () => {
      (mediaChunking.chunk as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        sourceDurationSeconds: 3000,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/chunk_0.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 0,
            durationSeconds: 1500,
            endOffsetSeconds: 1500,
            isFinalChunk: false,
          },
          {
            chunkIndex: 1,
            filePath: '/tmp/chunk_1.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 1500,
            durationSeconds: 1500,
            endOffsetSeconds: 3000,
            isFinalChunk: true,
          },
        ],
        cleanup: chunkCleanupSpy,
      });

      // Chunk 0 succeeds, Chunk 1 fails
      (speechToText.transcribe as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          fullText: 'Texto chunk 0',
          segments: [],
          speakers: [],
          summary: null,
        })
        .mockRejectedValueOnce(new Error('Gemini API 503 Service Unavailable'));

      await expect(
        useCase.execute({
          transcriptionId: testJobId,
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow('Gemini API 503 Service Unavailable');

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('failed');
      expect(job?.result).toBeNull(); // No partial result saved!

      expect(chunkCleanupSpy).toHaveBeenCalledTimes(1);
      expect(prepCleanupSpy).toHaveBeenCalledTimes(1);
      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
    });

    it('F. Final persistence fails: cleanup still runs and error propagates', async () => {
      // Force repository.save to fail when saving completed result
      const origSave = repository.save.bind(repository);
      vi.spyOn(repository, 'save').mockImplementation(async (j) => {
        // Allow the initial save('processing') to succeed, fail on save('completed')
        if (j.status === 'completed') {
          throw new Error('Firestore write quota exceeded');
        }
        return origSave(j);
      });

      await expect(
        useCase.execute({
          transcriptionId: testJobId,
          userId: ownerUserId,
          jobType: 'hearing',
        })
      ).rejects.toThrow('Firestore write quota exceeded');

      expect(chunkCleanupSpy).toHaveBeenCalledTimes(1);
      expect(prepCleanupSpy).toHaveBeenCalledTimes(1);
      expect(downloadCleanupSpy).toHaveBeenCalledTimes(1);
    });

    it('Retry of a failed job: transitions failed -> processing -> completed', async () => {
      const job = await repository.findById(testJobId);
      job?.updateStatus('failed', 'Previous failure');
      await repository.save(job!);

      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      expect(result.success).toBe(true);
      expect(result.status).toBe('completed');

      const updatedJob = await repository.findById(testJobId);
      expect(updatedJob?.status).toBe('completed');
      expect(updatedJob?.errorMessage).toBeNull();
    });
  });

  // ==========================================
  // 22. PERSISTÊNCIA & ESTRUTURA DOS DADOS
  // ==========================================
  describe('22. Data Mapping and Persistence Integrity', () => {
    it('verifies segments, speakers, word timestamps and offsets are accurately persisted', async () => {
      await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      const job = await repository.findById(testJobId);
      expect(job?.status).toBe('completed');

      const res = job?.result;
      expect(res).not.toBeNull();
      expect(res?.fullText).toBe('Texto da audiência verbatim.');

      // Check segments
      expect(res?.segments).toHaveLength(1);
      const seg = res!.segments[0];
      expect(seg.id).toBe('seg-001');
      expect(seg.speakerId).toBe('spk:0');
      expect(seg.text).toBe('Texto da audiência verbatim.');
      expect(seg.startTime).toBe(0);
      expect(seg.endTime).toBe(5);
      expect(seg.words).toHaveLength(4);
      expect(seg.words![0].word).toBe('Texto');

      // Check speakers
      expect(res?.speakers).toHaveLength(1);
      expect(res?.speakers[0].speakerId).toBe('spk:0');
      expect(res?.speakers[0].displayName).toBe('Magistrado');

      // Check audioMetadata was updated with real probed duration
      expect(job?.audioMetadata?.durationSeconds).toBe(30);
      expect(job?.audioMetadata?.channels).toBe(1);
      expect(job?.audioMetadata?.sampleRateHertz).toBe(16000);

      // Check progress reached completed with 100%
      expect(job?.progress?.stage).toBe('completed');
      expect(job?.progress?.percent).toBe(100);
      expect(job?.progress?.estimatedRemainingSeconds).toBe(0);
    });

    it('cancels cooperatively when cancellation is requested before execution', async () => {
      const initialJob = await repository.findById(testJobId);
      initialJob!.requestCancellation(false);
      await repository.save(initialJob!);

      const result = await useCase.execute({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'hearing',
      });

      expect(result.status).toBe('cancelled');
      const updated = await repository.findById(testJobId);
      expect(updated?.status).toBe('cancelled');
      expect(updated?.result).toBeNull();
    });
  });
});

