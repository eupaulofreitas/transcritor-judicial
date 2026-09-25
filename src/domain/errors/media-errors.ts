import { DomainError } from './domain-errors';

export class MediaPreparationError extends DomainError {
  public readonly code: string;

  constructor(message: string, code: string = 'MEDIA_PREPARATION_ERROR') {
    super(message);
    this.code = code;
  }
}

export class MediaNotFoundError extends MediaPreparationError {
  constructor(filePath?: string) {
    super(
      `Arquivo de mídia não encontrado para preparação${filePath ? `: "${filePath}"` : '.'}`,
      'MEDIA_NOT_FOUND'
    );
  }
}

export class InvalidMediaFileError extends MediaPreparationError {
  constructor(message: string = 'Arquivo de mídia inválido ou corrompido.') {
    super(message, 'INVALID_MEDIA_FILE');
  }
}

export class NoAudioStreamError extends MediaPreparationError {
  constructor(message: string = 'Nenhum fluxo de áudio identificado no arquivo de mídia.') {
    super(message, 'NO_AUDIO_STREAM');
  }
}

export class MediaRequiresChunkingError extends MediaPreparationError {
  public readonly durationSeconds: number;
  public readonly maxAllowedSeconds: number;

  constructor(durationSeconds: number, maxAllowedSeconds: number = 1800) {
    super(
      `Mídia com duração de ${durationSeconds.toFixed(1)}s excede o limite máximo de ${maxAllowedSeconds}s para diarização/word timestamps. Requer segmentação prévia (chunking).`,
      'MEDIA_REQUIRES_CHUNKING'
    );
    this.durationSeconds = durationSeconds;
    this.maxAllowedSeconds = maxAllowedSeconds;
  }
}

export class FfprobeProcessError extends MediaPreparationError {
  constructor(message: string) {
    super(`Falha ao inspecionar mídia via ffprobe: ${message}`, 'FFPROBE_ERROR');
  }
}

export class FfmpegProcessError extends MediaPreparationError {
  constructor(message: string) {
    super(`Falha ao processar mídia via ffmpeg: ${message}`, 'FFMPEG_ERROR');
  }
}

export class InvalidMediaDurationError extends MediaPreparationError {
  constructor(message: string = 'Duração da mídia é inválida ou menor/igual a zero.') {
    super(message, 'INVALID_MEDIA_DURATION');
  }
}

export class UnsupportedMediaFormatError extends MediaPreparationError {
  constructor(format: string) {
    super(`Formato de mídia não suportado: ${format}`, 'UNSUPPORTED_MEDIA_FORMAT');
  }
}

export class ChunkingFailedError extends MediaPreparationError {
  constructor(message: string) {
    super(`Falha na segmentação de mídia: ${message}`, 'CHUNKING_FAILED');
  }
}

export class InvalidChunkDurationError extends MediaPreparationError {
  constructor(message: string) {
    super(`Duração inválida para chunking: ${message}`, 'INVALID_CHUNK_DURATION');
  }
}

export class InvalidChunkTimelineError extends MediaPreparationError {
  constructor(message: string) {
    super(`Inconsistência na linha temporal dos chunks: ${message}`, 'INVALID_CHUNK_TIMELINE');
  }
}

export class ChunkProbeFailedError extends MediaPreparationError {
  constructor(message: string) {
    super(`Falha ao inspecionar chunk gerado: ${message}`, 'CHUNK_PROBE_FAILED');
  }
}

export class InvalidTranscriptionChunkOrderError extends DomainError {
  public readonly code: string;

  constructor(message: string) {
    super(`Ordem inválida dos blocos de transcrição: ${message}`);
    this.code = 'INVALID_TRANSCRIPTION_CHUNK_ORDER';
  }
}

export class InvalidMergedTimelineError extends DomainError {
  public readonly code: string;

  constructor(message: string) {
    super(`Linha do tempo inválida na recomposição da transcrição: ${message}`);
    this.code = 'INVALID_MERGED_TIMELINE';
  }
}

