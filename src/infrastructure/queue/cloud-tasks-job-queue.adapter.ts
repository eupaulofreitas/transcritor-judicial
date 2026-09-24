import { CloudTasksClient, protos } from '@google-cloud/tasks';
import {
  EnqueueJobResult,
  EnqueueTranscriptionJobParams,
  JobQueuePort,
} from '@/application/ports/job-queue.port';

export interface CloudTasksConfig {
  projectId?: string;
  location?: string;
  queue?: string;
  workerUrl?: string;
  audience?: string;
  serviceAccountEmail?: string;
}

function extractServiceBaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return url;
  }
}

export class CloudTasksJobQueueAdapter implements JobQueuePort {
  private readonly client: CloudTasksClient;
  private readonly projectId: string;
  private readonly location: string;
  private readonly queue: string;
  private readonly workerUrl: string;
  private readonly audience: string;
  private readonly serviceAccountEmail?: string;

  constructor(config?: CloudTasksConfig, customClient?: CloudTasksClient) {
    this.projectId =
      config?.projectId ||
      process.env.GCP_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.FIREBASE_PROJECT_ID ||
      'transcritor-adv-paulo';
    this.location =
      config?.location || process.env.CLOUD_TASKS_LOCATION || 'southamerica-east1';
    this.queue =
      config?.queue || process.env.CLOUD_TASKS_QUEUE || 'transcription-tasks';
    this.workerUrl =
      config?.workerUrl ||
      process.env.WORKER_URL ||
      'https://worker-internal-url.run.app/tasks/transcribe';
    this.audience =
      config?.audience ||
      process.env.WORKER_AUDIENCE ||
      extractServiceBaseUrl(this.workerUrl);
    this.serviceAccountEmail =
      config?.serviceAccountEmail ||
      process.env.WORKER_SERVICE_ACCOUNT_EMAIL ||
      'transcription-task-invoker@transcritor-adv-paulo.iam.gserviceaccount.com';

    this.client = customClient || new CloudTasksClient();
  }

  public async enqueueTranscriptionJob(
    params: EnqueueTranscriptionJobParams
  ): Promise<EnqueueJobResult> {
    const parent = this.client.queuePath(
      this.projectId,
      this.location,
      this.queue
    );

    // Deterministic task name enforces Cloud Tasks-level idempotency
    const taskName = `${parent}/tasks/transcribe-${params.transcriptionId}`;

    // STRICT RULE: Only minimal identifiers. Never transmit binary media or base64.
    const minimalPayload = {
      transcriptionId: params.transcriptionId,
      userId: params.userId,
      jobType: params.jobType,
      version: params.version || '1.0',
    };

    const task: protos.google.cloud.tasks.v2.ITask = {
      name: taskName,
      httpRequest: {
        httpMethod: protos.google.cloud.tasks.v2.HttpMethod.POST,
        url: this.workerUrl,
        headers: {
          'Content-Type': 'application/json',
        },
        body: Buffer.from(JSON.stringify(minimalPayload)).toString('base64'),
        // OIDC Authentication with Google Service Account for private Cloud Run Worker
        ...(this.serviceAccountEmail
          ? {
              oidcToken: {
                serviceAccountEmail: this.serviceAccountEmail,
                audience: this.audience,
              },
            }
          : {}),
      },
    };

    try {
      const [response] = await this.client.createTask({ parent, task });
      return {
        taskId: response.name || taskName,
        queue: this.queue,
        enqueuedAt: new Date(),
      };
    } catch (err: unknown) {
      const gcpError = err as { code?: number; message?: string };
      // GCP code 6 is ALREADY_EXISTS (idempotency safeguard)
      if (gcpError.code === 6) {
        return {
          taskId: taskName,
          queue: this.queue,
          enqueuedAt: new Date(),
        };
      }
      console.error('Falha ao enfileirar tarefa no Cloud Tasks:', err);
      throw err;
    }
  }
}
