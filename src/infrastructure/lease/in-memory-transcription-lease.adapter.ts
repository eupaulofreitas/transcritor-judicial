import {
  TranscriptionLeasePort,
  ProcessingLease,
  AcquireLeaseResult,
} from '@/application/ports/transcription-lease.port';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';

export class InMemoryTranscriptionLeaseAdapter implements TranscriptionLeasePort {
  private leases = new Map<string, ProcessingLease>();

  constructor(private readonly repository?: TranscriptionRepositoryPort) {}

  public async acquireLease(
    transcriptionId: string,
    ownerId: string,
    ttlSeconds = 900
  ): Promise<AcquireLeaseResult> {
    if (this.repository) {
      const job = await this.repository.findById(transcriptionId);
      if (!job) {
        return { acquired: false, reason: 'not_found' };
      }
      if (job.status === 'completed') {
        return { acquired: false, reason: 'already_completed' };
      }
    }

    const now = new Date();
    const existing = this.leases.get(transcriptionId);

    if (existing) {
      if (existing.expiresAt.getTime() > now.getTime() && existing.ownerId !== ownerId) {
        return {
          acquired: false,
          reason: 'already_leased',
          lease: { ...existing },
        };
      }
    }

    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const lease: ProcessingLease = {
      ownerId,
      acquiredAt: now,
      expiresAt,
    };

    this.leases.set(transcriptionId, lease);

    if (this.repository) {
      const job = await this.repository.findById(transcriptionId);
      if (job && (job.status === 'uploaded' || job.status === 'failed' || job.status === 'pending')) {
        job.updateStatus('processing');
        await this.repository.save(job);
      }
    }

    return {
      acquired: true,
      lease: { ...lease },
    };
  }

  public async renewLease(
    transcriptionId: string,
    ownerId: string,
    extensionSeconds = 900
  ): Promise<boolean> {
    const existing = this.leases.get(transcriptionId);
    if (!existing) return false;

    if (existing.ownerId === ownerId) {
      const now = new Date();
      existing.expiresAt = new Date(now.getTime() + extensionSeconds * 1000);
      this.leases.set(transcriptionId, existing);
      return true;
    }

    return false;
  }

  public async releaseLease(
    transcriptionId: string,
    ownerId: string
  ): Promise<boolean> {
    const existing = this.leases.get(transcriptionId);
    if (!existing) return false;

    if (existing.ownerId === ownerId) {
      this.leases.delete(transcriptionId);
      return true;
    }

    return false;
  }

  public async getLease(transcriptionId: string): Promise<ProcessingLease | null> {
    const existing = this.leases.get(transcriptionId);
    if (!existing) return null;
    return { ...existing };
  }

  public clear(): void {
    this.leases.clear();
  }
}
