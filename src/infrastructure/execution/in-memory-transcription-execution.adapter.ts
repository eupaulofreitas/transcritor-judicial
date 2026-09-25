import {
  TranscriptionExecutionPort,
  StartTranscriptionExecutionParams,
  StartedTranscriptionExecution,
} from '@/application/ports/transcription-execution.port';

export class InMemoryTranscriptionExecutionAdapter implements TranscriptionExecutionPort {
  public recordedExecutions: StartTranscriptionExecutionParams[] = [];
  public nextError: Error | null = null;
  public onStart?: (params: StartTranscriptionExecutionParams) => Promise<void> | void;

  public async start(
    params: StartTranscriptionExecutionParams
  ): Promise<StartedTranscriptionExecution> {
    if (this.nextError) {
      const err = this.nextError;
      this.nextError = null;
      throw err;
    }

    this.recordedExecutions.push({ ...params });

    if (this.onStart) {
      await this.onStart(params);
    }

    return {
      executionName: `mock-execution-${Date.now()}-${this.recordedExecutions.length}`,
    };
  }

  public getExecutions(): StartTranscriptionExecutionParams[] {
    return [...this.recordedExecutions];
  }

  public clear(): void {
    this.recordedExecutions = [];
    this.nextError = null;
    this.onStart = undefined;
  }
}
