import {
  DiarizationConfig,
  TranscriptionResult,
} from '@/domain/entities/transcription-job';

export interface SubmitTranscriptionParams {
  jobId: string;
  storageUri: string;
  diarizationConfig: DiarizationConfig;
}

export interface SpeechToTextStatusResult {
  isCompleted: boolean;
  isFailed: boolean;
  errorMessage?: string;
  result?: TranscriptionResult;
}

export interface SpeechToTextPort {
  submitTranscription(params: SubmitTranscriptionParams): Promise<{ remoteOperationId: string }>;
  checkStatus(remoteOperationId: string): Promise<SpeechToTextStatusResult>;
}
