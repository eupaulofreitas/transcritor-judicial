import { describe, it, expect, beforeEach, vi } from 'vitest';
import { runTranscriptionJob } from '@/worker/job-runner';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { InMemoryTranscriptionLeaseAdapter } from '@/infrastructure/lease/in-memory-transcription-lease.adapter';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { GeminiTranscriptionError } from '@/infrastructure/ai/gemini-transcription.error';
import { NoAudioStreamError } from '@/domain/errors/media-errors';

describe('Cloud Run Job Runner (runTranscriptionJob)', () => {
  const ownerUserId = 'user-job-owner';
  const testJobId = 'job-runner-test-01';

  let repository: InMemoryTranscriptionRepository;
  let audioStorage: InMemoryAudioStorageAdapter;
  let leaseAdapter: InMemoryTranscriptionLeaseAdapter;

  beforeEach(async () => {
    repository = new InMemoryTranscriptionRepository();
    audioStorage = new InMemoryAudioStorageAdapter();
    leaseAdapter = new InMemoryTranscriptionLeaseAdapter(repository);

    // Salvar mídia fake no storage
    const storageUri = `gs://bucket/users/${ownerUserId}/transcriptions/${testJobId}/original/audio.mp3`;
    audioStorage.simulateUpload(
      storageUri,
      Buffer.from('RIFF....WAVEfmt '),
      'audio/mp3',
      'audio.mp3'
    );

    // Salvar job inicial no repository
    await repository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Audiência de Teste Job Runner',
        type: 'hearing',
        status: 'uploaded',
        audioMetadata: {
          fileName: 'audio.mp3',
          durationSeconds: 10,
          mimeType: 'audio/mp3',
          fileSizeBytes: 1024,
          storageUri: `gs://bucket/users/${ownerUserId}/transcriptions/${testJobId}/original/audio.mp3`,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 2,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );
  });

  // A. Sucesso: exit semantic 0
  it('A. Sucesso no pipeline completo: encerra com exit code 0 e job com status completed', async () => {
    const mockMediaPreparation = {
      prepare: vi.fn().mockResolvedValue({
        filePath: '/tmp/test.flac',
        mimeType: 'audio/flac',
        durationSeconds: 10,
        sourceType: 'audio',
        isDerived: false,
        channels: 1,
        sampleRate: 16000,
        cleanup: vi.fn(),
      }),
      probe: vi.fn(),
    };

    const mockMediaChunking = {
      chunk: vi.fn().mockResolvedValue({
        sourceDurationSeconds: 10,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/chunk0.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 0,
            durationSeconds: 10,
            endOffsetSeconds: 10,
            isFinalChunk: true,
          },
        ],
        cleanup: vi.fn(),
      }),
    };

    const mockSpeechToText = {
      transcribe: vi.fn().mockResolvedValue({
        fullText: 'Texto do depoimento transcrito com sucesso no job.',
        segments: [
          {
            id: 'seg-1',
            speakerId: 'spk-0',
            technicalLabel: 'spk-0',
            displayName: 'Depoente',
            startTime: 0,
            endTime: 10,
            text: 'Texto do depoimento transcrito com sucesso no job.',
            confidence: 0.99,
          },
        ],
        speakers: [
          {
            speakerId: 'spk-0',
            technicalLabel: 'spk-0',
            displayName: 'Depoente',
          },
        ],
        summary: null,
      }),
    };

    const result = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', ownerUserId],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        mediaChunking: mockMediaChunking,
        speechToText: mockSpeechToText,
        leasePort: leaseAdapter,
      }
    );

    expect(result.exitCode).toBe(0);
    expect(result.status).toBe('completed');
    expect(result.terminal).toBeFalsy();

    const savedJob = await repository.findById(testJobId);
    expect(savedJob?.status).toBe('completed');
    expect(savedJob?.result?.fullText).toContain('Texto do depoimento');
  });

  // B. Completed: 0 idempotente
  it('B. Job já completed: encerra com exit code 0 sem reprocessar áudio', async () => {
    const job = await repository.findById(testJobId);
    job!.updateStatus('processing');
    job!.attachResult({
      fullText: 'Texto concluído anteriormente.',
      segments: [],
      speakers: [],
    });
    await repository.save(job!);

    const mockMediaPreparation = {
      prepare: vi.fn(),
      probe: vi.fn(),
    };

    const result = await runTranscriptionJob(
      [],
      {
        TRANSCRIPTION_ID: testJobId,
        USER_ID: ownerUserId,
      },
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        leasePort: leaseAdapter,
      }
    );

    expect(result.exitCode).toBe(0);
    expect(result.status).toBe('completed');
    expect(result.result?.idempotent).toBe(true);
    expect(mockMediaPreparation.prepare).not.toHaveBeenCalled();
  });

  // C. Terminal failure: 0 depois de estado terminal persistido
  it('C. Erro terminal (ex: sem áudio / formato inválido): encerra com exit code 0 após persistir status failed', async () => {
    const mockMediaPreparation = {
      prepare: vi.fn().mockRejectedValue(new NoAudioStreamError('Audio stream not found in container')),
      probe: vi.fn(),
    };

    const result = await runTranscriptionJob(
      [`--transcriptionId=${testJobId}`, `--userId=${ownerUserId}`],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        leasePort: leaseAdapter,
      }
    );

    expect(result.exitCode).toBe(0); // Exit code 0 evita retry infinito inútil pelo Cloud Run Job
    expect(result.status).toBe('failed');
    expect(result.terminal).toBe(true);

    const savedJob = await repository.findById(testJobId);
    expect(savedJob?.status).toBe('failed');
    expect(savedJob?.errorMessage).toContain('Audio stream not found');
  });

  // D. Transient failure: erro/exit semantic != 0
  it('D. Falha transitória (ex: Gemini 5xx / 429): encerra com exit code != 0 para acionar retry do Job', async () => {
    const mockMediaPreparation = {
      prepare: vi.fn().mockResolvedValue({
        filePath: '/tmp/test.flac',
        mimeType: 'audio/flac',
        durationSeconds: 10,
        sourceType: 'audio',
        isDerived: false,
        channels: 1,
        sampleRate: 16000,
        cleanup: vi.fn(),
      }),
      probe: vi.fn(),
    };

    const mockMediaChunking = {
      chunk: vi.fn().mockResolvedValue({
        sourceDurationSeconds: 10,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/chunk0.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 0,
            durationSeconds: 10,
            endOffsetSeconds: 10,
            isFinalChunk: true,
          },
        ],
        cleanup: vi.fn(),
      }),
    };

    const mockSpeechToText = {
      transcribe: vi.fn().mockRejectedValue(
        new GeminiTranscriptionError('503 Service Unavailable: Gemini overloaded', 'INTERACTION_FAILED')
      ),
    };

    const result = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', ownerUserId],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        mediaChunking: mockMediaChunking,
        speechToText: mockSpeechToText,
        leasePort: leaseAdapter,
      }
    );

    expect(result.exitCode).not.toBe(0);
    expect(result.exitCode).toBe(1);
    expect(result.status).toBe('failed');
    expect(result.terminal).toBe(false);
  });

  // E. Parâmetros ausentes: falha terminal segura
  it('E. Parâmetros obrigatórios ausentes: encerra com exit code 0 com falha terminal segura', async () => {
    const result = await runTranscriptionJob([], {});

    expect(result.exitCode).toBe(0);
    expect(result.status).toBe('failed');
    expect(result.terminal).toBe(true);
    expect(result.error?.code).toBe('INVALID_PARAMETERS');
  });

  // F. Lease + Retry automático do Cloud Run Job após erro transitório
  it('F. Lease + Retry do Job: tentativa 1 falha transitoriamente, libera lease, e tentativa 2 assume imediatamente sem bloqueio', async () => {
    const mockMediaPreparation = {
      prepare: vi.fn().mockResolvedValue({
        filePath: '/tmp/prepared.flac',
        mimeType: 'audio/flac',
        durationSeconds: 10,
        sourceType: 'audio',
        isDerived: false,
        channels: 1,
        sampleRate: 16000,
        cleanup: vi.fn(),
      }),
      probe: vi.fn(),
    };

    const mockMediaChunking = {
      chunk: vi.fn().mockResolvedValue({
        sourceDurationSeconds: 10,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/chunk0.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 0,
            durationSeconds: 10,
            endOffsetSeconds: 10,
            isFinalChunk: true,
          },
        ],
        cleanup: vi.fn(),
      }),
    };

    // 1. Tentativa 1: falha transitoriamente com Gemini 503
    const mockSpeechToTextAttempt1 = {
      transcribe: vi.fn().mockRejectedValue(
        new GeminiTranscriptionError('503 Service Unavailable: Gemini overloaded', 'INTERACTION_FAILED')
      ),
    };

    const resultAttempt1 = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', ownerUserId, '--ownerId', 'attempt-1'],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        mediaChunking: mockMediaChunking,
        speechToText: mockSpeechToTextAttempt1,
        leasePort: leaseAdapter,
      }
    );

    expect(resultAttempt1.exitCode).toBe(1);
    expect(resultAttempt1.status).toBe('failed');
    expect(resultAttempt1.terminal).toBe(false);

    // Confirma que a tentativa 1 liberou o lease no finally ao encerrar
    const leaseAfterAttempt1 = await leaseAdapter.getLease(testJobId);
    expect(leaseAfterAttempt1).toBeNull();

    // 2. Tentativa 2 (Retry do Cloud Run Job disparado imediatamente):
    // Desta vez o Gemini responde com sucesso
    const mockSpeechToTextAttempt2 = {
      transcribe: vi.fn().mockResolvedValue({
        fullText: 'Texto recuperado com sucesso na tentativa 2.',
        segments: [],
        speakers: [],
      }),
    };

    const resultAttempt2 = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', ownerUserId, '--ownerId', 'attempt-2'],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        mediaChunking: mockMediaChunking,
        speechToText: mockSpeechToTextAttempt2,
        leasePort: leaseAdapter,
      }
    );

    // Tentativa 2 NÃO ficou bloqueada pelos 10 minutos do lease anterior e teve sucesso!
    expect(resultAttempt2.exitCode).toBe(0);
    expect(resultAttempt2.status).toBe('completed');

    // 3. Segurança de token: tentativa 1 tardia não consegue afetar o job
    const attempt1LateRelease = await leaseAdapter.releaseLease(testJobId, 'attempt-1');
    expect(attempt1LateRelease).toBe(false);
  });

  // G. Crash simulado (sem finally) + expiração do TTL permite recuperação
  it('G. Crash simulado sem execução do finally: lease permanece temporariamente e é recuperado após TTL', async () => {
    // 1. Simula container que caiu abruptamente (SIGKILL) mantendo lease com TTL de 1 segundo
    const crashLease = await leaseAdapter.acquireLease(testJobId, 'crashed-worker', 1);
    expect(crashLease.acquired).toBe(true);

    const mockMediaPreparation = {
      prepare: vi.fn().mockResolvedValue({
        filePath: '/tmp/prepared.flac',
        mimeType: 'audio/flac',
        durationSeconds: 10,
        sourceType: 'audio',
        isDerived: false,
        channels: 1,
        sampleRate: 16000,
        cleanup: vi.fn(),
      }),
      probe: vi.fn(),
    };

    const mockMediaChunking = {
      chunk: vi.fn().mockResolvedValue({
        sourceDurationSeconds: 10,
        chunkDurationSeconds: 1500,
        chunks: [
          {
            chunkIndex: 0,
            filePath: '/tmp/chunk0.flac',
            mimeType: 'audio/flac',
            startOffsetSeconds: 0,
            durationSeconds: 10,
            endOffsetSeconds: 10,
            isFinalChunk: true,
          },
        ],
        cleanup: vi.fn(),
      }),
    };

    const mockSpeechToText = {
      transcribe: vi.fn().mockResolvedValue({
        fullText: 'Texto recuperado após expiração de crash.',
        segments: [],
        speakers: [],
      }),
    };

    // 2. Imediatamente após o crash (TTL ainda ativo): nova tentativa é descartada como já em processamento
    const resultImmediate = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', ownerUserId, '--ownerId', 'retry-worker'],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        mediaChunking: mockMediaChunking,
        speechToText: mockSpeechToText,
        leasePort: leaseAdapter,
      }
    );

    expect(resultImmediate.exitCode).toBe(0);
    expect(resultImmediate.status).toBe('processing'); // Idempotente, não compete com worker tido como ativo

    // 3. Simula passagem do tempo para além do TTL
    await new Promise(resolve => setTimeout(resolve, 1100));

    // 4. Nova tentativa após TTL: consegue assumir o lease e concluir o processamento
    const resultAfterExpiry = await runTranscriptionJob(
      ['--transcriptionId', testJobId, '--userId', ownerUserId, '--ownerId', 'retry-worker-2'],
      {},
      {
        repository,
        audioStorage,
        mediaPreparation: mockMediaPreparation,
        mediaChunking: mockMediaChunking,
        speechToText: mockSpeechToText,
        leasePort: leaseAdapter,
      }
    );

    expect(resultAfterExpiry.exitCode).toBe(0);
    expect(resultAfterExpiry.status).toBe('completed');
  });
});
