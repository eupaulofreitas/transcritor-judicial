export interface EnqueueTranscriptionJobParams {
  transcriptionId: string;
  userId: string;
  jobType: string;
  version?: string;
}

export interface EnqueueJobResult {
  taskId: string;
  queue: string;
  enqueuedAt: Date;
}

export interface JobQueuePort {
  /**
   * Enqueues a transcription processing job.
   * Transports only minimal identifiers (transcriptionId, userId, jobType).
   * MUST NEVER transmit binary media or base64 through the task payload.
   */
  enqueueTranscriptionJob(params: EnqueueTranscriptionJobParams): Promise<EnqueueJobResult>;
}
