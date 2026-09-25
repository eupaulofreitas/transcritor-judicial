import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTranscriptionLeaseAdapter } from '@/infrastructure/lease/in-memory-transcription-lease.adapter';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { TranscriptionJob } from '@/domain/entities/transcription-job';

describe('Distributed Transcription Lease (InMemoryTranscriptionLeaseAdapter)', () => {
  const testJobId = 'job-lease-test-01';
  const ownerUserId = 'user-owner-01';
  let repository: InMemoryTranscriptionRepository;
  let leaseAdapter: InMemoryTranscriptionLeaseAdapter;

  beforeEach(async () => {
    repository = new InMemoryTranscriptionRepository();
    leaseAdapter = new InMemoryTranscriptionLeaseAdapter(repository);

    await repository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Audiência para Testes de Lease',
        type: 'hearing',
        status: 'uploaded',
        audioMetadata: {
          fileName: 'audiencia.mp3',
          durationSeconds: 120,
          mimeType: 'audio/mp3',
          fileSizeBytes: 2048,
          storageUri: `gs://bucket/users/${ownerUserId}/transcriptions/${testJobId}/original/audiencia.mp3`,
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

  // A. Primeira execução adquire
  it('A. Primeira execução adquire o lease com sucesso', async () => {
    const result = await leaseAdapter.acquireLease(testJobId, 'worker-A', 300);

    expect(result.acquired).toBe(true);
    expect(result.lease).toBeDefined();
    expect(result.lease?.ownerId).toBe('worker-A');
    expect(result.lease?.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const currentLease = await leaseAdapter.getLease(testJobId);
    expect(currentLease?.ownerId).toBe('worker-A');

    // Valida que status do job avançou para processing
    const job = await repository.findById(testJobId);
    expect(job?.status).toBe('processing');
  });

  // B. Segunda execução com lease válido não processa
  it('B. Segunda execução com lease válido mantido por outro worker não processa (already_leased)', async () => {
    // Worker A adquire o lease por 300s
    await leaseAdapter.acquireLease(testJobId, 'worker-A', 300);

    // Worker B tenta adquirir o mesmo lease
    const resultB = await leaseAdapter.acquireLease(testJobId, 'worker-B', 300);

    expect(resultB.acquired).toBe(false);
    expect(resultB.reason).toBe('already_leased');
    expect(resultB.lease?.ownerId).toBe('worker-A');
  });

  // C. Lease expirado pode ser adquirido novamente
  it('C. Lease expirado pode ser adquirido por novo worker', async () => {
    // Worker A adquire lease com TTL negativo ou zero (expirado imediatamente)
    await leaseAdapter.acquireLease(testJobId, 'worker-A', -10);

    // Worker B tenta adquirir lease
    const resultB = await leaseAdapter.acquireLease(testJobId, 'worker-B', 300);

    expect(resultB.acquired).toBe(true);
    expect(resultB.lease?.ownerId).toBe('worker-B');

    const currentLease = await leaseAdapter.getLease(testJobId);
    expect(currentLease?.ownerId).toBe('worker-B');
  });

  // D. Owner antigo não libera lease do novo owner
  it('D. Owner antigo que perdeu lease por expiração não consegue liberar lease de novo owner', async () => {
    // Worker A adquiriu no passado, mas expirou
    await leaseAdapter.acquireLease(testJobId, 'worker-A', -5);

    // Worker B assume a titularidade legítima do lease
    await leaseAdapter.acquireLease(testJobId, 'worker-B', 300);

    // Worker A acorda tardiamente de um freeze/crash e tenta dar releaseLease
    const releasedByOld = await leaseAdapter.releaseLease(testJobId, 'worker-A');
    expect(releasedByOld).toBe(false);

    // O lease do Worker B permanece intacto
    const leaseAfterAttempt = await leaseAdapter.getLease(testJobId);
    expect(leaseAfterAttempt?.ownerId).toBe('worker-B');

    // Worker B consegue liberar com sucesso
    const releasedByCurrent = await leaseAdapter.releaseLease(testJobId, 'worker-B');
    expect(releasedByCurrent).toBe(true);

    const leaseFinal = await leaseAdapter.getLease(testJobId);
    expect(leaseFinal).toBeNull();
  });

  // E. Completed nunca adquire novo lease
  it('E. Job completed nunca adquire novo lease (already_completed)', async () => {
    const job = await repository.findById(testJobId);
    job!.updateStatus('processing');
    job!.attachResult({
      fullText: 'Transcrição finalizada.',
      segments: [],
      speakers: [],
    });
    await repository.save(job!);

    const result = await leaseAdapter.acquireLease(testJobId, 'worker-new', 300);

    expect(result.acquired).toBe(false);
    expect(result.reason).toBe('already_completed');
  });

  // F. Crash simulado + expiração → recuperação possível
  it('F. Crash simulado com status processing + expiração do lease permite recuperação íntegra', async () => {
    // 1. Worker 1 inicia e cai abruptamente (process crash sem liberar lease)
    const acquire1 = await leaseAdapter.acquireLease(testJobId, 'worker-crashed-1', 1);
    expect(acquire1.acquired).toBe(true);

    const jobWhileProcessing = await repository.findById(testJobId);
    expect(jobWhileProcessing?.status).toBe('processing');

    // 2. Imediatamente após o crash, outro worker tenta mas o lease ainda não expirou
    const acquireImmediate = await leaseAdapter.acquireLease(testJobId, 'worker-retry-2', 300);
    expect(acquireImmediate.acquired).toBe(false);
    expect(acquireImmediate.reason).toBe('already_leased');

    // 3. Simula avanço no tempo (após expiração do TTL)
    await new Promise(resolve => setTimeout(resolve, 1100));

    // 4. Worker de retry tenta novamente e agora consegue recuperar o job com segurança
    const acquireAfterExpiry = await leaseAdapter.acquireLease(testJobId, 'worker-retry-2', 300);
    expect(acquireAfterExpiry.acquired).toBe(true);
    expect(acquireAfterExpiry.lease?.ownerId).toBe('worker-retry-2');
  });

  it('G. Renovação de lease funciona somente para o titular ativo', async () => {
    await leaseAdapter.acquireLease(testJobId, 'worker-A', 300);

    const renewByOther = await leaseAdapter.renewLease(testJobId, 'worker-B', 600);
    expect(renewByOther).toBe(false);

    const renewByOwner = await leaseAdapter.renewLease(testJobId, 'worker-A', 600);
    expect(renewByOwner).toBe(true);
  });
});
