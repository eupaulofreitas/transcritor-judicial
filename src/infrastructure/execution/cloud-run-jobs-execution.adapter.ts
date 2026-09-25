import { JobsClient } from '@google-cloud/run';
import {
  TranscriptionExecutionPort,
  StartTranscriptionExecutionParams,
  StartedTranscriptionExecution,
} from '@/application/ports/transcription-execution.port';
import { logStructured } from '@/infrastructure/logging/logger';

export interface CloudRunJobsExecutionConfig {
  projectId: string;
  location: string;
  jobName: string;
}

export class CloudRunJobsTranscriptionExecutionAdapter implements TranscriptionExecutionPort {
  private readonly client: JobsClient;
  private readonly projectId: string;
  private readonly location: string;
  private readonly jobName: string;

  constructor(config: CloudRunJobsExecutionConfig, customClient?: JobsClient) {
    if (!config.projectId) {
      throw new Error('Configuração de Cloud Run Jobs inválida: projectId é obrigatório.');
    }
    if (!config.location) {
      throw new Error('Configuração de Cloud Run Jobs inválida: location é obrigatório.');
    }
    if (!config.jobName) {
      throw new Error('Configuração de Cloud Run Jobs inválida: jobName é obrigatório.');
    }

    this.projectId = config.projectId;
    this.location = config.location;
    this.jobName = config.jobName;
    this.client = customClient ?? new JobsClient();
  }

  public async start(
    params: StartTranscriptionExecutionParams
  ): Promise<StartedTranscriptionExecution> {
    const jobFullName = `projects/${this.projectId}/locations/${this.location}/jobs/${this.jobName}`;

    logStructured({
      severity: 'INFO',
      message: 'Disparando execução de Cloud Run Job para transcrição',
      transcriptionId: params.transcriptionId,
      jobFullName,
    });

    try {
      const [operation] = await this.client.runJob({
        name: jobFullName,
        overrides: {
          containerOverrides: [
            {
              args: [
                '--transcriptionId',
                params.transcriptionId,
                '--userId',
                params.userId,
              ],
              env: [
                { name: 'TRANSCRIPTION_ID', value: params.transcriptionId },
                { name: 'USER_ID', value: params.userId },
              ],
            },
          ],
        },
      });

      const executionName = operation?.name || undefined;

      logStructured({
        severity: 'INFO',
        message: 'Execução de Cloud Run Job iniciada com sucesso',
        transcriptionId: params.transcriptionId,
        executionName,
      });

      return { executionName };
    } catch (error: unknown) {
      logStructured({
        severity: 'ERROR',
        message: 'Falha ao disparar Cloud Run Job via SDK oficial',
        transcriptionId: params.transcriptionId,
        jobFullName,
        error: {
          name: error instanceof Error ? error.name : 'CloudRunExecutionError',
          message: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }
  }
}
