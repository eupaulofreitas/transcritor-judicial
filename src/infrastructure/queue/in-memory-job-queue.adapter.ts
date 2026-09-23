import {
  EnqueueJobResult,
  EnqueueTranscriptionJobParams,
  JobQueuePort,
} from '@/application/ports/job-queue.port';

export class InMemoryJobQueueAdapter implements JobQueuePort {
  public readonly enqueuedTasks: Map<
    string,
    { params: EnqueueTranscriptionJobParams; enqueuedAt: Date }
  > = new Map();

  public async enqueueTranscriptionJob(
    params: EnqueueTranscriptionJobParams
  ): Promise<EnqueueJobResult> {
    const taskName = `in-memory/tasks/transcribe-${params.transcriptionId}`;

    // Deterministic task name enforces idempotency
    if (!this.enqueuedTasks.has(taskName)) {
      this.enqueuedTasks.set(taskName, {
        params,
        enqueuedAt: new Date(),
      });
    }

    return {
      taskId: taskName,
      queue: 'in-memory-queue',
      enqueuedAt: this.enqueuedTasks.get(taskName)!.enqueuedAt,
    };
  }

  public clear(): void {
    this.enqueuedTasks.clear();
  }
}

export const defaultJobQueue = new InMemoryJobQueueAdapter();
