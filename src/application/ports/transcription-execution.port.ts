export interface StartTranscriptionExecutionParams {
  transcriptionId: string;
  userId: string;
}

export interface StartedTranscriptionExecution {
  executionName?: string;
}

export interface TranscriptionExecutionPort {
  start(
    params: StartTranscriptionExecutionParams
  ): Promise<StartedTranscriptionExecution>;
}
