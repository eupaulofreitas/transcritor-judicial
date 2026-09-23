import { LegalAnalysis, TranscriptSegment } from '@/domain/entities/transcription-job';

export interface LegalAiAnalyzerPort {
  analyzeTranscription(params: {
    fullText: string;
    segments: TranscriptSegment[];
    caseContext?: string | null;
  }): Promise<LegalAnalysis>;
}
