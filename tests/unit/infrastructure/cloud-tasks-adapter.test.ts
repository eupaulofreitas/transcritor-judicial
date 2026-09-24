import { describe, it, expect, vi } from 'vitest';
import { CloudTasksJobQueueAdapter } from '@/infrastructure/queue/cloud-tasks-job-queue.adapter';
import { CloudTasksClient } from '@google-cloud/tasks';

describe('CloudTasksJobQueueAdapter', () => {
  it('should format deterministic task name and only send minimal identifiers in payload', async () => {
    let capturedRequest: unknown = null;

    const mockClient = {
      queuePath: vi.fn((project, location, queue) => `projects/${project}/locations/${location}/queues/${queue}`),
      createTask: vi.fn(async (req) => {
        capturedRequest = req;
        return [{ name: req.task.name }];
      }),
    } as unknown as CloudTasksClient;

    const adapter = new CloudTasksJobQueueAdapter(
      {
        projectId: 'test-gcp-project',
        location: 'southamerica-east1',
        queue: 'transcription-queue',
        workerUrl: 'https://worker-private.run.app/jobs/transcribe',
        serviceAccountEmail: 'invoker@test-gcp-project.iam.gserviceaccount.com',
      },
      mockClient
    );

    const result = await adapter.enqueueTranscriptionJob({
      transcriptionId: 'transcription-uuid-456',
      userId: 'user-789',
      jobType: 'hearing',
      version: '1.0',
    });

    const expectedTaskName =
      'projects/test-gcp-project/locations/southamerica-east1/queues/transcription-queue/tasks/transcribe-transcription-uuid-456';

    expect(result.taskId).toBe(expectedTaskName);

    // Verify captured request
    const req = capturedRequest as { parent: string; task: { name: string; httpRequest: { url: string; body: string; oidcToken?: { serviceAccountEmail: string } } } };
    expect(req.task.name).toBe(expectedTaskName);
    expect(req.task.httpRequest.url).toBe('https://worker-private.run.app/jobs/transcribe');
    expect(req.task.httpRequest.oidcToken?.serviceAccountEmail).toBe('invoker@test-gcp-project.iam.gserviceaccount.com');
    expect((req.task.httpRequest.oidcToken as { audience?: string })?.audience).toBe('https://worker-private.run.app');

    // Decode body and verify STRICT minimalism (no media)
    const decodedPayload = JSON.parse(Buffer.from(req.task.httpRequest.body, 'base64').toString('utf-8'));
    expect(decodedPayload).toEqual({
      transcriptionId: 'transcription-uuid-456',
      userId: 'user-789',
      jobType: 'hearing',
      version: '1.0',
    });
    expect(decodedPayload.audio).toBeUndefined();
    expect(decodedPayload.media).toBeUndefined();
    expect(decodedPayload.base64).toBeUndefined();
  });

  it('should handle GCP code 6 (ALREADY_EXISTS) gracefully for idempotency', async () => {
    const mockClient = {
      queuePath: vi.fn((project, location, queue) => `projects/${project}/locations/${location}/queues/${queue}`),
      createTask: vi.fn(async () => {
        const error = new Error('Task already exists') as Error & { code: number };
        error.code = 6;
        throw error;
      }),
    } as unknown as CloudTasksClient;

    const adapter = new CloudTasksJobQueueAdapter(
      {
        projectId: 'test-gcp-project',
        location: 'us-central1',
        queue: 'transcription-tasks',
      },
      mockClient
    );

    const result = await adapter.enqueueTranscriptionJob({
      transcriptionId: 'job-duplicate-1',
      userId: 'user-1',
      jobType: 'general',
    });

    expect(result.taskId).toContain('tasks/transcribe-job-duplicate-1');
  });
});
