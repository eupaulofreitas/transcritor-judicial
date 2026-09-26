import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'http';
import { AddressInfo } from 'net';
import { createWorkerServer } from '@/worker/server';
import {
  defaultTranscriptionRepository,
} from '@/infrastructure/repositories/in-memory-transcription.repository';
import {
  defaultInMemoryExecution,
  defaultInMemoryLease,
  setTranscriptionExecutionForTesting,
  setTranscriptionLeaseForTesting,
} from '@/infrastructure/adapters';
import { TranscriptionJob } from '@/domain/entities/transcription-job';

describe('Standalone Worker Server (src/worker/server.ts)', () => {
  let server: http.Server;
  let baseUrl: string;

  const testJobId = 'server-test-job-01';
  const ownerUserId = 'user-server-owner';

  beforeEach(async () => {
    // Limpar repositório e adaptadores in-memory
    const all = await defaultTranscriptionRepository.findAll();
    for (const item of all.items) {
      await defaultTranscriptionRepository.delete(item.id);
    }
    defaultInMemoryExecution.clear();
    defaultInMemoryLease.clear();
    setTranscriptionExecutionForTesting(defaultInMemoryExecution);
    setTranscriptionLeaseForTesting(defaultInMemoryLease);

    // Seed de job inicial
    await defaultTranscriptionRepository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Audiência Teste Worker Server',
        type: 'hearing',
        status: 'uploaded',
        audioMetadata: {
          fileName: 'audiencia.mp3',
          durationSeconds: 3600,
          mimeType: 'audio/mp3',
          fileSizeBytes: 1024 * 1024,
          storageUri: `gs://bucket/test.mp3`,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 5,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );

    // Iniciar servidor em porta efêmera (0)
    server = createWorkerServer();
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('GET /health responde HTTP 200 com status ok', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: 'ok', service: 'transcription-worker' });
  });

  it('GET / responde HTTP 200 com status ok', async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: 'ok', service: 'transcription-worker' });
  });

  it('GET /desconhecido responde HTTP 404', async () => {
    const res = await fetch(`${baseUrl}/rota-inexistente`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.code).toBe('NOT_FOUND');
  });

  it('POST /tasks/transcribe com JSON inválido responde HTTP 200 terminal (ACK)', async () => {
    const res = await fetch(`${baseUrl}/tasks/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'não-é-um-json-válido',
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.terminal).toBe(true);
    expect(body.error.code).toBe('INVALID_JSON');
  });

  it('POST /tasks/transcribe com payload sem campos obrigatórios responde HTTP 200 terminal (ACK)', async () => {
    const res = await fetch(`${baseUrl}/tasks/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.terminal).toBe(true);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /tasks/transcribe com job válido dispara Cloud Run Job e responde HTTP 200 dispatched', async () => {
    const res = await fetch(`${baseUrl}/tasks/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe('dispatched');
    expect(body.executionName).toBeDefined();

    // Validar que a execução em memória registrou o disparo
    expect(defaultInMemoryExecution.getExecutions()).toEqual([
      { transcriptionId: testJobId, userId: ownerUserId },
    ]);
  });
});
