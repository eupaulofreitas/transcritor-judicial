import {
  DiarizationConfig,
  TranscriptionResult,
} from '@/domain/entities/transcription-job';

export interface SubmitTranscriptionParams {
  jobId: string;
  storageUri: string;
  diarizationConfig: DiarizationConfig;
  mode?: 'verbatim';
  chunkIndex?: number;
  totalChunks?: number;
  timeOffsetSeconds?: number;
}

export interface SpeechToTextStatusResult {
  isCompleted: boolean;
  isFailed: boolean;
  errorMessage?: string;
  result?: TranscriptionResult;
}

export interface SpeechToTextPort {
  /**
   * Submits audio to the transcription engine (e.g. Gemini 3.5 Transcribe).
   * Mode: Verbatim, with mandatory diarization and word/segment timestamps.
   */
  submitTranscription(params: SubmitTranscriptionParams): Promise<{ remoteOperationId: string }>;

  /**
   * Checks processing status of the remote transcription operation.
   */
  checkStatus(remoteOperationId: string): Promise<SpeechToTextStatusResult>;
}
