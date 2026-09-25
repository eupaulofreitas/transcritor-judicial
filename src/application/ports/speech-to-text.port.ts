import {
  DiarizationConfig,
  TranscriptionResult,
} from '@/domain/entities/transcription-job';

export interface TranscribeAudioParams {
  audioBuffer?: Buffer | Uint8Array;
  filePath?: string;
  storageUri?: string;
  mimeType: string;
  fileName?: string;
  diarizationConfig?: DiarizationConfig;
  mode?: 'verbatim';
  timeOffsetSeconds?: number;
}

export interface SpeechToTextPort {
  /**
   * Transcreve uma unidade de áudio no motor fonético (e.g. Gemini 3.5 Transcribe).
   * Opera estritamente no modo verbatim com diarização de falantes e timestamps por palavra/segmento.
   */
  transcribe(params: TranscribeAudioParams): Promise<TranscriptionResult>;
}
