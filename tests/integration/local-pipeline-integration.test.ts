import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { FFmpegMediaPreparationAdapter } from '@/infrastructure/media/ffmpeg-media-preparation.adapter';
import { FFmpegMediaChunkingAdapter } from '@/infrastructure/media/ffmpeg-media-chunking.adapter';
import { ProcessTranscriptionTaskUseCase } from '@/application/use-cases/process-transcription-task.use-case';
import {
  SpeechToTextPort,
  TranscribeAudioParams,
} from '@/application/ports/speech-to-text.port';
import {
  TranscriptionJob,
  TranscriptionResult,
} from '@/domain/entities/transcription-job';

describe('Marco 3A - Local Functional Integration Test (Real FFmpeg + Pure Orchestration)', () => {
  let fixturesDir: string;
  let syntheticWavPath: string;
  let wavBuffer: Buffer;

  beforeAll(() => {
    // Locate system/bundled ffmpeg binary
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ffmpegBinPath = require('@ffmpeg-installer/ffmpeg').path;

    fixturesDir = path.join(os.tmpdir(), `integration-pipeline-${Date.now()}`);
    fs.mkdirSync(fixturesDir, { recursive: true });
    syntheticWavPath = path.join(fixturesDir, 'synthetic_6s.wav');

    // Generate a valid 6.0 second 48kHz mono 16-bit PCM WAV audio
    execFileSync(
      ffmpegBinPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:sample_rate=48000:duration=6.0',
        '-c:a',
        'pcm_s16le',
        syntheticWavPath,
      ],
      { stdio: 'ignore' }
    );

    wavBuffer = fs.readFileSync(syntheticWavPath);
  });

  afterAll(async () => {
    try {
      if (fs.existsSync(fixturesDir)) {
        await fs.promises.rm(fixturesDir, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
  });

  it('should run full end-to-end local orchestration: Storage -> MediaPreparation -> MediaChunking (3 chunks) -> Fake STT -> Recomposer -> Repository -> Completed', async () => {
    const repository = new InMemoryTranscriptionRepository();
    const audioStorage = new InMemoryAudioStorageAdapter();
    const mediaPreparation = new FFmpegMediaPreparationAdapter();
    const mediaChunking = new FFmpegMediaChunkingAdapter();

    const testJobId = 'job-integration-01';
    const testUserId = 'user-adv-paulo';
    const storageUri = `gs://in-memory-audio-bucket/users/${testUserId}/transcriptions/${testJobId}/original/synthetic_6s.wav`;

    // 1. Seed job in 'uploaded' state
    await repository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: testUserId,
        title: 'Audiência de Instrução - Marco 3A',
        type: 'hearing',
        status: 'uploaded',
        caseReference: '0009999-12.2026.8.26.0100',
        audioMetadata: {
          fileName: 'synthetic_6s.wav',
          durationSeconds: 6,
          mimeType: 'audio/wav',
          fileSizeBytes: wavBuffer.length,
          storageUri,
          channels: 1,
          sampleRateHertz: 48000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 3,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );

    // 2. Simulate presence of audio in in-memory storage
    audioStorage.simulateUpload(storageUri, wavBuffer, 'audio/wav', 'synthetic_6s.wav');

    // 3. Deterministic fake STT conforming strictly to SpeechToTextPort contract
    const sttInvocations: {
      filePath: string;
      mimeType: string;
      timeOffsetSeconds: number;
    }[] = [];

    const fakeSpeechToText: SpeechToTextPort = {
      transcribe: async (params: TranscribeAudioParams): Promise<TranscriptionResult> => {
        const offset = params.timeOffsetSeconds ?? 0;
        const chunkIndex = Math.round(offset / 2.0);

        sttInvocations.push({
          filePath: params.filePath!,
          mimeType: params.mimeType,
          timeOffsetSeconds: offset,
        });

        // Verify that chunk file physically exists on disk when transcribe is invoked
        expect(fs.existsSync(params.filePath!)).toBe(true);
        expect(params.mimeType).toBe('audio/flac');

        return {
          fullText: `Transcrição fiel do bloco ${chunkIndex}.`,
          segments: [
            {
              id: `seg-chunk-${chunkIndex}`,
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Magistrado',
              startTime: offset + 0.1,
              endTime: offset + 1.8,
              text: `Transcrição fiel do bloco ${chunkIndex}.`,
              confidence: 0.98,
              words: [
                {
                  word: 'Transcrição',
                  startTime: offset + 0.1,
                  endTime: offset + 0.5,
                  confidence: 0.99,
                },
                {
                  word: 'fiel',
                  startTime: offset + 0.55,
                  endTime: offset + 0.8,
                  confidence: 0.98,
                },
                {
                  word: 'do',
                  startTime: offset + 0.85,
                  endTime: offset + 1.0,
                  confidence: 0.99,
                },
                {
                  word: `bloco${chunkIndex}.`,
                  startTime: offset + 1.05,
                  endTime: offset + 1.8,
                  confidence: 0.97,
                },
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
        };
      },
    };

    // 4. Instantiate use case configuring chunkDurationSeconds: 2.0s
    // A 6.0s file divided by 2.0s creates exactly 3 chunks without gaps or overlaps
    const useCase = new ProcessTranscriptionTaskUseCase(
      repository,
      audioStorage,
      mediaPreparation,
      mediaChunking,
      fakeSpeechToText,
      { chunkDurationSeconds: 2.0 }
    );

    // 5. Execute pipeline
    const result = await useCase.execute({
      transcriptionId: testJobId,
      userId: testUserId,
      jobType: 'hearing',
      version: '1.0',
    });

    // 6. Verify use case result
    expect(result.success).toBe(true);
    expect(result.status).toBe('completed');
    expect(result.idempotent).toBe(false);
    expect(result.transcriptionId).toBe(testJobId);

    // 7. Verify STT was invoked exactly 3 times with strictly increasing timeOffsetSeconds
    expect(sttInvocations).toHaveLength(3);
    expect(sttInvocations[0].timeOffsetSeconds).toBe(0);
    expect(sttInvocations[1].timeOffsetSeconds).toBe(2);
    expect(sttInvocations[2].timeOffsetSeconds).toBe(4);

    // 8. Verify persisted state in repository
    const completedJob = await repository.findById(testJobId);
    expect(completedJob).not.toBeNull();
    expect(completedJob?.status).toBe('completed');
    expect(completedJob?.errorMessage).toBeNull();

    const transcriptionResult = completedJob?.result;
    expect(transcriptionResult).toBeDefined();

    // Verify fullText recomposition
    expect(transcriptionResult?.fullText).toContain('Transcrição fiel do bloco 0.');
    expect(transcriptionResult?.fullText).toContain('Transcrição fiel do bloco 1.');
    expect(transcriptionResult?.fullText).toContain('Transcrição fiel do bloco 2.');

    // Verify 3 distinct segments in correct chronological order
    expect(transcriptionResult?.segments).toHaveLength(3);
    const [seg0, seg1, seg2] = transcriptionResult!.segments;

    expect(seg0.startTime).toBeCloseTo(0.1, 1);
    expect(seg0.endTime).toBeCloseTo(1.8, 1);
    expect(seg1.startTime).toBeCloseTo(2.1, 1);
    expect(seg1.endTime).toBeCloseTo(3.8, 1);
    expect(seg2.startTime).toBeCloseTo(4.1, 1);
    expect(seg2.endTime).toBeCloseTo(5.8, 1);

    // Verify speaker IDs are namespaced per chunk according to Marco 2C rules
    expect(seg0.speakerId).toBe('chunk_000__spk:0');
    expect(seg1.speakerId).toBe('chunk_001__spk:0');
    expect(seg2.speakerId).toBe('chunk_002__spk:0');

    expect(transcriptionResult?.speakers).toHaveLength(3);
    expect(transcriptionResult?.speakers.map((s) => s.speakerId)).toEqual([
      'chunk_000__spk:0',
      'chunk_001__spk:0',
      'chunk_002__spk:0',
    ]);

    // 9. Verify cleanup: all temporary chunk files must be deleted after execution
    for (const inv of sttInvocations) {
      expect(fs.existsSync(inv.filePath)).toBe(false);
    }

    // 10. Idempotency test: second execution returns completed immediately without reprocessing
    const idempotentResult = await useCase.execute({
      transcriptionId: testJobId,
      userId: testUserId,
      jobType: 'hearing',
    });

    expect(idempotentResult.success).toBe(true);
    expect(idempotentResult.status).toBe('completed');
    expect(idempotentResult.idempotent).toBe(true);

    // STT invocations must remain 3 (no new STT calls!)
    expect(sttInvocations).toHaveLength(3);
  }, 30000);

  it('Marco 3B: full local flow (Cloud Tasks Dispatcher -> InMemoryExecution -> Local Job Runner -> Real FFmpeg -> Fake STT -> Completed)', async () => {
    const { NextRequest } = await import('next/server');
    const { POST: dispatchPost } = await import('@/app/tasks/transcribe/route');
    const { defaultTranscriptionRepository } = await import(
      '@/infrastructure/repositories/in-memory-transcription.repository'
    );
    const {
      defaultInMemoryAudioStorage,
      defaultInMemoryExecution,
      defaultInMemoryLease,
      setTranscriptionExecutionForTesting,
      setTranscriptionLeaseForTesting,
    } = await import('@/infrastructure/adapters');
    const { runTranscriptionJob } = await import('@/worker/job-runner');

    const testJobId = 'job-integration-3b-01';
    const testUserId = 'user-adv-paulo-3b';
    const storageUri = `gs://in-memory-audio-bucket/users/${testUserId}/transcriptions/${testJobId}/original/synthetic_6s.wav`;

    // 1. Limpar e configurar adaptadores compartilhados
    defaultInMemoryExecution.clear();
    defaultInMemoryLease.clear();
    setTranscriptionExecutionForTesting(defaultInMemoryExecution);
    setTranscriptionLeaseForTesting(defaultInMemoryLease);

    // Salvar mídia no storage in-memory
    defaultInMemoryAudioStorage.simulateUpload(
      storageUri,
      wavBuffer,
      'audio/wav',
      'synthetic_6s.wav'
    );

    // Salvar job em estado 'uploaded'
    await defaultTranscriptionRepository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: testUserId,
        title: 'Audiência de Instrução - Marco 3B',
        type: 'hearing',
        status: 'uploaded',
        caseReference: '0001234-56.2026.8.26.0100',
        audioMetadata: {
          fileName: 'synthetic_6s.wav',
          durationSeconds: 6,
          mimeType: 'audio/wav',
          fileSizeBytes: wavBuffer.length,
          storageUri,
          channels: 1,
          sampleRateHertz: 48000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 3,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );

    // 2. Simular chegada da Cloud Task no Dispatcher HTTP (/tasks/transcribe)
    const dispatchReq = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: testUserId,
        jobType: 'transcribe',
      }),
    });

    const dispatchRes = await dispatchPost(dispatchReq);
    const dispatchJson = await dispatchRes.json();

    // 3. Verificar que o Dispatcher respondeu HTTP 200 rápido com status 'dispatched'
    expect(dispatchRes.status).toBe(200);
    expect(dispatchJson.success).toBe(true);
    expect(dispatchJson.status).toBe('dispatched');
    expect(dispatchJson.executionName).toBeDefined();

    const executions = defaultInMemoryExecution.getExecutions();
    expect(executions).toHaveLength(1);
    expect(executions[0]).toEqual({
      transcriptionId: testJobId,
      userId: testUserId,
    });

    // 4. Executar o Job runner localmente usando FFmpeg real e Fake STT
    const mediaPreparation = new FFmpegMediaPreparationAdapter();
    const mediaChunking = new FFmpegMediaChunkingAdapter();
    const sttCalls: Array<{ chunkIndex: number; timeOffsetSeconds: number }> = [];

    const fakeStt: SpeechToTextPort = {
      transcribe: async (params: TranscribeAudioParams): Promise<TranscriptionResult> => {
        const offset = params.timeOffsetSeconds ?? 0;
        const chunkIdx = Math.round(offset / 2);
        sttCalls.push({ chunkIndex: chunkIdx, timeOffsetSeconds: offset });

        return {
          fullText: `Depoimento do trecho ${chunkIdx}.`,
          segments: [
            {
              id: `block-${chunkIdx}`,
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Testemunha',
              startTime: offset + 0.1,
              endTime: offset + 1.8,
              text: `Depoimento do trecho ${chunkIdx}.`,
              confidence: 0.98,
            },
          ],
          speakers: [
            {
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Testemunha',
            },
          ],
          summary: null,
        };
      },
    };

    const jobResult = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', testUserId],
      {},
      {
        repository: defaultTranscriptionRepository,
        audioStorage: defaultInMemoryAudioStorage,
        mediaPreparation,
        mediaChunking,
        speechToText: fakeStt,
        leasePort: defaultInMemoryLease,
        config: { chunkDurationSeconds: 2 },
      }
    );

    // 5. Verificar término do Job com sucesso
    expect(jobResult.exitCode).toBe(0);
    expect(jobResult.status).toBe('completed');
    expect(sttCalls).toHaveLength(3);

    // 6. Verificar persistência do job completado no repositório
    const completedJob = await defaultTranscriptionRepository.findById(testJobId);
    expect(completedJob?.status).toBe('completed');
    expect(completedJob?.result?.fullText).toContain('Depoimento do trecho 0.');
    expect(completedJob?.result?.fullText).toContain('Depoimento do trecho 1.');
    expect(completedJob?.result?.fullText).toContain('Depoimento do trecho 2.');
    expect(completedJob?.result?.segments).toHaveLength(3);

    // 7. Verificar que o lease foi devidamente liberado após a conclusão
    const leaseAfterCompletion = await defaultInMemoryLease.getLease(testJobId);
    expect(leaseAfterCompletion).toBeNull();

    // 8. Teste de Dispatch duplicado: requisição após completion retorna 200 idempotente sem novo Job
    const duplicateDispatchReq = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: testUserId,
        jobType: 'transcribe',
      }),
    });

    const dupRes = await dispatchPost(duplicateDispatchReq);
    const dupJson = await dupRes.json();

    expect(dupRes.status).toBe(200);
    expect(dupJson.success).toBe(true);
    expect(dupJson.status).toBe('completed');
    expect(dupJson.idempotent).toBe(true);

    // Nenhuma execução adicional disparada
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(1);
  }, 30000);
});
