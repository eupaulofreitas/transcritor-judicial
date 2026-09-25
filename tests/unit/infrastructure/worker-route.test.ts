import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/tasks/transcribe/route';
import {
  defaultTranscriptionRepository,
} from '@/infrastructure/repositories/in-memory-transcription.repository';
import {
  defaultInMemoryAudioStorage,
  setMediaPreparationForTesting,
  setMediaChunkingForTesting,
  setSpeechToTextForTesting,
} from '@/infrastructure/adapters';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { GeminiTranscriptionError } from '@/infrastructure/ai/gemini-transcription.error';

describe('HTTP Route POST /tasks/transcribe', () => {
  const ownerUserId = 'user-http-owner';
  const otherUserId = 'user-http-other';
  const testJobId = 'job-http-test-01';
  const storageUri = `gs://transcritor-adv-paulo.firebasestorage.app/users/${ownerUserId}/transcriptions/${testJobId}/original/sample.mp3`;

  beforeEach(async () => {
    // Clear in-memory repository
    const all = await defaultTranscriptionRepository.findAll();
    for (const item of all.items) {
      await defaultTranscriptionRepository.delete(item.id);
    }

    // Mock processing ports for HTTP route isolation
    setMediaPreparationForTesting({
      prepare: async () => ({
        filePath: '/tmp/test.flac',
        mimeType: 'audio/flac',
        durationSeconds: 10,
        sourceType: 'audio',
        isDerived: false,
        channels: 1,
        sampleRate: 16000,
        cleanup: async () => {},
      }),
      probe: async () => ({
        durationSeconds: 10,
        hasAudio: true,
        hasVideo: false,
        channels: 1,
        sampleRate: 16000,
      }),
    });

    setMediaChunkingForTesting({
      chunk: async () => ({
        sourceDurationSeconds: 10,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/test.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 0,
            durationSeconds: 10,
            endOffsetSeconds: 10,
            isFinalChunk: true,
          },
        ],
        cleanup: async () => {},
      }),
    });

    setSpeechToTextForTesting({
      transcribe: async () => ({
        fullText: 'Depoimento transcrito com sucesso.',
        segments: [
          {
            id: 'seg-1',
            speakerId: 'spk-0',
            technicalLabel: 'spk-0',
            displayName: 'Testemunha',
            startTime: 0,
            endTime: 10,
            text: 'Depoimento transcrito com sucesso.',
            confidence: 1.0,
          },
        ],
        speakers: [
          {
            speakerId: 'spk-0',
            technicalLabel: 'spk-0',
            displayName: 'Testemunha',
          },
        ],
        summary: null,
      }),
    });

    // Seed test job
    await defaultTranscriptionRepository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Depoimento HTTP Test',
        type: 'deposition',
        status: 'uploaded',
        caseReference: null,
        audioMetadata: {
          fileName: 'sample.mp3',
          durationSeconds: 0,
          mimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
          storageUri,
          channels: 1,
          sampleRateHertz: 16000,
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

    defaultInMemoryAudioStorage.simulateUpload(
      storageUri,
      Buffer.alloc(1024),
      'audio/mpeg',
      'sample.mp3'
    );
  });

  afterEach(() => {
    setMediaPreparationForTesting(null);
    setMediaChunkingForTesting(null);
    setSpeechToTextForTesting(null);
  });

  function createJsonRequest(body: unknown): NextRequest {
    return new NextRequest('http://localhost:8080/tasks/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  // =========================================================================
  // SEÇÃO 11: TESTES DE CLOUD TASK ACK (A até G)
  // =========================================================================

  it('A. Sucesso: HTTP 2xx (200 OK com status completed)', async () => {
    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
      version: '1.0',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.status).toBe('completed');
    expect(json.idempotent).toBe(false);

    const job = await defaultTranscriptionRepository.findById(testJobId);
    expect(job?.status).toBe('completed');
  });

  it('B. Job já completed: HTTP 2xx (200 OK idempotente)', async () => {
    // Primeira execução (conclui o job)
    const req1 = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });
    const res1 = await POST(req1);
    expect(res1.status).toBe(200);

    // Segunda execução (duplicata / retry após sucesso)
    const req2 = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });
    const res2 = await POST(req2);
    expect(res2.status).toBe(200);

    const json2 = await res2.json();
    expect(json2.success).toBe(true);
    expect(json2.idempotent).toBe(true);
    expect(json2.status).toBe('completed');
  });

  it('C. Erro terminal (ex: ownership inválido / userId mismatch): job fica terminal failed e task recebe HTTP 2xx para ACK', async () => {
    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: otherUserId, // Usuário sem permissão
      jobType: 'deposition',
    });

    const res = await POST(req);
    // Cloud Tasks DEVE receber 2xx para dar ACK e não reentregar erro definitivo
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.status).toBe('failed');
    expect(json.terminal).toBe(true);
    expect(json.error?.code).toBe('FORBIDDEN');

    // Job no banco deve estar marcado como failed
    const job = await defaultTranscriptionRepository.findById(testJobId);
    expect(job?.status).toBe('failed');
    expect(job?.errorMessage).toContain('Acesso negado');
  });

  it('C2. Erro terminal (payload JSON malformado): task recebe HTTP 2xx para ACK', async () => {
    const req = new NextRequest('http://localhost:8080/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-json-content-malformed',
    });

    const res = await POST(req);
    // Cloud Tasks recebe 200 para dar ACK em payload sintaticamente impossível
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.terminal).toBe(true);
    expect(json.error?.code).toBe('INVALID_JSON');
  });

  it('D. Gemini 429: resposta não-2xx (HTTP 503) para permitir retry do Cloud Tasks', async () => {
    setSpeechToTextForTesting({
      transcribe: async () => {
        throw new GeminiTranscriptionError(
          'Gemini quota exceeded: 429 Resource has been exhausted',
          'QUOTA_EXCEEDED',
          { status: 429 }
        );
      },
    });

    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    // Cloud Tasks DEVE receber resposta não-2xx (503 Service Unavailable)
    expect(res.status).toBe(503);

    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.retryable).toBe(true);
    expect(json.code).toBe('GEMINI_429');
  });

  it('E. Gemini 5xx: resposta não-2xx (HTTP 500) para permitir retry do Cloud Tasks', async () => {
    setSpeechToTextForTesting({
      transcribe: async () => {
        throw new GeminiTranscriptionError(
          'Gemini internal error 500: backend failure',
          'INTERACTION_FAILED',
          { status: 500 }
        );
      },
    });

    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    // Cloud Tasks DEVE receber resposta não-2xx (500 Internal Server Error)
    expect(res.status).toBe(500);

    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.retryable).toBe(true);
    expect(json.code).toBe('GEMINI_500');
  });

  it('F. Falha transitória Firestore: resposta não-2xx (HTTP 500) para permitir retry do Cloud Tasks', async () => {
    // Simula falha transitória do Firestore durante o findById
    vi.spyOn(defaultTranscriptionRepository, 'findById').mockRejectedValueOnce(
      new Error('14 UNAVAILABLE: Firestore service is temporarily unavailable')
    );

    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    // Cloud Tasks DEVE receber resposta não-2xx para retentar quando o banco voltar
    expect(res.status).toBe(500);

    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.retryable).toBe(true);

    vi.restoreAllMocks();
  });

  it('G. Mídia definitivamente inexistente no Storage: estado terminal + HTTP 2xx para ACK', async () => {
    // Apaga a mídia do storage
    await defaultInMemoryAudioStorage.deleteAudio(storageUri);

    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    // Cloud Tasks recebe 200 (ACK) porque o arquivo não existe e retentativa seria inútil
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.status).toBe('failed');
    expect(json.terminal).toBe(true);
    expect(json.error?.code).toBe('NOT_FOUND');

    // Job fica terminalmente failed no repositório
    const job = await defaultTranscriptionRepository.findById(testJobId);
    expect(job?.status).toBe('failed');
    expect(job?.errorMessage).toContain('não encontrado no Storage');
  });

  // =========================================================================
  // SEÇÃO 12: TESTES DE IDEMPOTÊNCIA E RETRY TRANSITÓRIO
  // =========================================================================

  it('Idempotência: duplicata concorrente enquanto status=processing é descartada sem retrabalho', async () => {
    const job = await defaultTranscriptionRepository.findById(testJobId);
    job?.updateStatus('processing');
    await defaultTranscriptionRepository.save(job!);

    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.status).toBe('processing');
    expect(json.idempotent).toBe(true);
  });

  it('Retry transitório: recomeça com segurança após falha transitória prévia', async () => {
    // Simula que a primeira tentativa falhou por transient error e marcou job como failed
    const job = await defaultTranscriptionRepository.findById(testJobId);
    job?.updateStatus('failed', 'Gemini 429 quota transitória anterior');
    await defaultTranscriptionRepository.save(job!);

    // O retry do Cloud Tasks chega
    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.status).toBe('completed');
    expect(json.idempotent).toBe(false);

    // Job foi recuperado e completado com sucesso
    const updatedJob = await defaultTranscriptionRepository.findById(testJobId);
    expect(updatedJob?.status).toBe('completed');
  });
});
