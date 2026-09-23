import { TranscriptSegment } from '@/domain/entities/transcription-job';

export interface AiSummarizerPort {
  summarizeTranscription(params: {
    fullText: string;
    segments: TranscriptSegment[];
  }): Promise<{ summary: string }>;
}
