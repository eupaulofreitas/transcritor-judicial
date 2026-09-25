import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/tasks/transcribe/route';
import {
  defaultTranscriptionRepository,
} from '@/infrastructure/repositories/in-memory-transcription.repository';
import {
  defaultInMemoryExecution,
  defaultInMemoryLease,
  setTranscriptionExecutionForTesting,
  setTranscriptionLeaseForTesting,
  setMediaPreparationForTesting,
  setMediaChunkingForTesting,
  setSpeechToTextForTesting,
} from '@/infrastructure/adapters';
import { TranscriptionJob } from '@/domain/entities/transcription-job';

describe('HTTP Route POST /tasks/transcribe (Dispatcher de Cloud Run Jobs)', () => {
  const ownerUserId = 'user-http-owner';
  const otherUserId = 'user-http-other';
  const testJobId = 'job-http-test-01';

  const mockPrepare = vi.fn();
  const mockChunk = vi.fn();
  const mockTranscribe = vi.fn();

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

    // Mocks para verificar que o pipeline pesado NUNCA é executado na requisição HTTP
    mockPrepare.mockReset();
    mockChunk.mockReset();
    mockTranscribe.mockReset();

    setMediaPreparationForTesting({
      prepare: mockPrepare,
      probe: vi.fn(),
    });
    setMediaChunkingForTesting({
      chunk: mockChunk,
    });
    setSpeechToTextForTesting({
      transcribe: mockTranscribe,
    });

    // Seed de job inicial no repositório
    await defaultTranscriptionRepository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Audiência Inicial Teste Dispatcher',
        type: 'hearing',
        status: 'uploaded',
        audioMetadata: {
          fileName: 'audiencia.mp3',
          durationSeconds: 3600,
          mimeType: 'audio/mp3',
          fileSizeBytes: 1024 * 1024 * 50,
          storageUri: `gs://bucket/users/${ownerUserId}/transcriptions/${testJobId}/original/audiencia.mp3`,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 4,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );
  });

  // A. Job novo: start chamado 1 vez, HTTP 2xx, pipeline pesado NÃO executado no request
  it('A. Job novo: dispara Cloud Run Job uma vez, retorna HTTP 2xx e NÃO executa pipeline pesado na requisição', async () => {
    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.status).toBe('dispatched');
    expect(json.transcriptionId).toBe(testJobId);
    expect(json.executionName).toBeDefined();

    // Valida que o start do execution port foi chamado exatamente 1 vez
    const executions = defaultInMemoryExecution.getExecutions();
    expect(executions).toHaveLength(1);
    expect(executions[0]).toEqual({
      transcriptionId: testJobId,
      userId: ownerUserId,
    });

    // CRÍTICO: O endpoint HTTP NÃO pode executar o pipeline pesado (FFmpeg / STT)
    expect(mockPrepare).not.toHaveBeenCalled();
    expect(mockChunk).not.toHaveBeenCalled();
    expect(mockTranscribe).not.toHaveBeenCalled();
  });

  // B. Completed: start não chamado, HTTP 2xx idempotente
  it('B. Job completed: responde HTTP 2xx idempotente e NÃO dispara o Cloud Run Job', async () => {
    const job = await defaultTranscriptionRepository.findById(testJobId);
    expect(job).not.toBeNull();
    job!.updateStatus('processing');
    job!.attachResult({
      fullText: 'Texto previamente transcrito.',
      segments: [],
      speakers: [],
    });
    await defaultTranscriptionRepository.save(job!);

    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.status).toBe('completed');
    expect(json.idempotent).toBe(true);

    // Nenhuma execução deve ter sido disparada
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(0);
    expect(mockPrepare).not.toHaveBeenCalled();
  });

  // C. Start falha transient: HTTP não-2xx, Cloud Tasks poderá repetir
  it('C. Falha transitória ao disparar Job: responde HTTP não-2xx (500/503) para permitir retry do Cloud Tasks', async () => {
    defaultInMemoryExecution.nextError = new Error('14 UNAVAILABLE: Cloud Run service is temporarily unavailable');

    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.success).toBe(false);
    expect(json.retryable).toBe(true);
    expect(json.error).toContain('UNAVAILABLE');
  });

  it('C2. Falha transitória por Rate Limit / Quota: responde HTTP 503 para permitir retry do Cloud Tasks', async () => {
    const rateLimitError = new Error('Resource has been exhausted (e.g. check quota)');
    (rateLimitError as unknown as { code: number }).code = 8; // RESOURCE_EXHAUSTED
    defaultInMemoryExecution.nextError = rateLimitError;

    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  // D. Duplicate request: não cria processamento concorrente
  it('D. Duplicate request quando já processing com lease ativo: responde HTTP 200 idempotente e não dispara segundo Job', async () => {
    // Simula que um worker já adquiriu o lease ativamente
    await defaultInMemoryLease.acquireLease(testJobId, 'active-worker-1', 900);

    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.status).toBe('processing');
    expect(json.idempotent).toBe(true);

    // Nenhum segundo job disparado
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(0);
  });

  // E. Payload inválido: política terminal/ACK coerente com Marco 3A
  it('E1. Payload JSON malformado: responde HTTP 200 terminal (ACK) para evitar retries inúteis', async () => {
    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-json-content{{{',
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(false);
    expect(json.terminal).toBe(true);
    expect(json.error.code).toBe('INVALID_JSON');
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(0);
  });

  it('E2. Payload sem campos obrigatórios: responde HTTP 200 terminal (ACK)', async () => {
    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // transcriptionId ausente
        userId: ownerUserId,
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(false);
    expect(json.terminal).toBe(true);
    expect(json.error.code).toBe('VALIDATION_ERROR');
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(0);
  });

  it('E3. Job inexistente: responde HTTP 200 terminal (ACK)', async () => {
    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: 'job-nao-existe',
        userId: ownerUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(false);
    expect(json.terminal).toBe(true);
    expect(json.error.code).toBe('NOT_FOUND');
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(0);
  });

  it('E4. UserId divergente do proprietário: responde HTTP 200 terminal (ACK)', async () => {
    const req = new NextRequest('http://localhost:3000/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcriptionId: testJobId,
        userId: otherUserId,
        jobType: 'transcribe',
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(false);
    expect(json.terminal).toBe(true);
    expect(json.error.code).toBe('FORBIDDEN');
    expect(defaultInMemoryExecution.getExecutions()).toHaveLength(0);
  });
});
