import { TranscriptionJob } from '@/domain/entities/transcription-job';
import {
  TranscriptionFilter,
  TranscriptionRepositoryPort,
} from '@/application/ports/transcription-repository.port';

export class InMemoryTranscriptionRepository implements TranscriptionRepositoryPort {
  private readonly jobs: Map<string, TranscriptionJob> = new Map();

  public async save(job: TranscriptionJob): Promise<void> {
    this.jobs.set(job.id, job);
  }

  public async findById(id: string): Promise<TranscriptionJob | null> {
    const job = this.jobs.get(id);
    return job ? this.clone(job) : null;
  }

  public async findAll(filter?: TranscriptionFilter): Promise<{ items: TranscriptionJob[]; total: number }> {
    let items = Array.from(this.jobs.values());

    if (filter?.userId) {
      items = items.filter(j => j.userId === filter.userId);
    }

    if (filter?.status) {
      items = items.filter(j => j.status === filter.status);
    }

    if (filter?.type) {
      items = items.filter(j => j.type === filter.type);
    }

    if (filter?.search) {
      const q = filter.search.toLowerCase();
      items = items.filter(
        j =>
          j.title.toLowerCase().includes(q) ||
          (j.caseReference && j.caseReference.toLowerCase().includes(q))
      );
    }

    // Sort descending by createdAt
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const total = items.length;
    const offset = filter?.offset ?? 0;
    const limit = filter?.limit ?? 20;

    const paginated = items.slice(offset, offset + limit).map(j => this.clone(j));

    return {
      items: paginated,
      total,
    };
  }

  public async delete(id: string): Promise<void> {
    this.jobs.delete(id);
  }

  public clear(): void {
    this.jobs.clear();
  }

  private clone(job: TranscriptionJob): TranscriptionJob {
    return new TranscriptionJob(job.toJSON());
  }
}

// Global singleton for development / local demo
const globalForRepo = globalThis as unknown as {
  inMemoryTranscriptionRepository?: InMemoryTranscriptionRepository;
};

export const defaultTranscriptionRepository =
  globalForRepo.inMemoryTranscriptionRepository ??
  new InMemoryTranscriptionRepository();

if (process.env.NODE_ENV !== 'production') {
  globalForRepo.inMemoryTranscriptionRepository = defaultTranscriptionRepository;
}
