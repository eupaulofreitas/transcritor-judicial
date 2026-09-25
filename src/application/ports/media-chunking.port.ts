import { PreparedMedia } from './media-preparation.port';

export interface MediaChunk {
  /**
   * Índice sequencial do chunk, iniciando em 0 até N-1.
   */
  chunkIndex: number;

  /**
   * Caminho absoluto do arquivo do chunk (áudio FLAC).
   */
  filePath: string;

  /**
   * Tipo MIME do áudio do chunk (sempre canônico, ex.: 'audio/flac').
   */
  mimeType: string;

  /**
   * Deslocamento inicial do chunk na linha temporal global da mídia em segundos (>= 0).
   */
  startOffsetSeconds: number;

  /**
   * Duração real do chunk em segundos (> 0).
   */
  durationSeconds: number;

  /**
   * Deslocamento final do chunk na linha temporal global da mídia (startOffsetSeconds + durationSeconds).
   */
  endOffsetSeconds: number;

  /**
   * Indica se este é o último chunk da sequência.
   */
  isFinalChunk: boolean;
}

export interface MediaChunkSet {
  /**
   * Duração total da mídia de origem em segundos.
   */
  sourceDurationSeconds: number;

  /**
   * Duração máxima alvo configurada para cada chunk em segundos.
   */
  chunkDurationSeconds: number;

  /**
   * Lista ordenada de chunks que cobrem a mídia inteira sem gaps ou overlaps.
   */
  chunks: MediaChunk[];

  /**
   * Remove com idempotência e segurança todos os arquivos de chunks derivados temporários gerados.
   * Não apaga a mídia original/preparada de entrada.
   */
  cleanup: () => Promise<void>;
}

export interface ChunkMediaParams {
  /**
   * Mídia previamente inspecionada e preparada pela porta MediaPreparationPort.
   */
  preparedMedia: PreparedMedia;

  /**
   * Duração alvo de cada chunk em segundos (default: DEFAULT_CHUNK_DURATION_SECONDS = 1500s).
   */
  chunkDurationSeconds?: number;
}

export interface MediaChunkingPort {
  /**
   * Segmenta uma mídia previamente preparada em blocos cronológicos seguros para transcrição.
   * Se a duração for menor ou igual à duração alvo, retorna um único chunk sem recodificação.
   * Em caso de mídia longa, gera chunks FLAC lossless com recorte temporal exato.
   */
  chunk(params: ChunkMediaParams): Promise<MediaChunkSet>;
}
