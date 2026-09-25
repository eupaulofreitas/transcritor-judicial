import { describe, it, expect, vi } from 'vitest';
import { CloudRunJobsTranscriptionExecutionAdapter } from '@/infrastructure/execution/cloud-run-jobs-execution.adapter';
import type { JobsClient } from '@google-cloud/run';

describe('CloudRunJobsTranscriptionExecutionAdapter', () => {
  const config = {
    projectId: 'test-project-123',
    location: 'southamerica-east1',
    jobName: 'transcription-worker-job',
  };

  it('valida campos obrigatórios no construtor', () => {
    expect(() => new CloudRunJobsTranscriptionExecutionAdapter({ ...config, projectId: '' })).toThrow(
      'projectId é obrigatório'
    );
    expect(() => new CloudRunJobsTranscriptionExecutionAdapter({ ...config, location: '' })).toThrow(
      'location é obrigatório'
    );
    expect(() => new CloudRunJobsTranscriptionExecutionAdapter({ ...config, jobName: '' })).toThrow(
      'jobName é obrigatório'
    );
  });

  it('formata o caminho canônico do job e envia overrides mínimos e seguros de args e env', async () => {
    const mockRunJob = vi.fn().mockResolvedValue([
      {
        name: 'projects/test-project-123/locations/southamerica-east1/jobs/transcription-worker-job/executions/exec-987',
      },
    ]);

    const fakeClient = {
      runJob: mockRunJob,
    } as unknown as JobsClient;

    const adapter = new CloudRunJobsTranscriptionExecutionAdapter(config, fakeClient);

    const result = await adapter.start({
      transcriptionId: 'job-12345',
      userId: 'user-auth-678',
    });

    expect(result.executionName).toBe(
      'projects/test-project-123/locations/southamerica-east1/jobs/transcription-worker-job/executions/exec-987'
    );

    expect(mockRunJob).toHaveBeenCalledTimes(1);
    const callArg = mockRunJob.mock.calls[0][0];

    expect(callArg.name).toBe(
      'projects/test-project-123/locations/southamerica-east1/jobs/transcription-worker-job'
    );

    expect(callArg.overrides?.containerOverrides).toHaveLength(1);
    const override = callArg.overrides.containerOverrides[0];

    expect(override.args).toEqual([
      '--transcriptionId',
      'job-12345',
      '--userId',
      'user-auth-678',
    ]);

    expect(override.env).toEqual([
      { name: 'TRANSCRIPTION_ID', value: 'job-12345' },
      { name: 'USER_ID', value: 'user-auth-678' },
    ]);
  });

  it('re-lança erro original ao falhar na chamada da API Cloud Run', async () => {
    const apiError = new Error('14 UNAVAILABLE: Service unavailable');
    const mockRunJob = vi.fn().mockRejectedValue(apiError);

    const fakeClient = {
      runJob: mockRunJob,
    } as unknown as JobsClient;

    const adapter = new CloudRunJobsTranscriptionExecutionAdapter(config, fakeClient);

    await expect(
      adapter.start({
        transcriptionId: 'job-12345',
        userId: 'user-auth-678',
      })
    ).rejects.toThrow('14 UNAVAILABLE: Service unavailable');
  });
});
