export type MediaSourceType = 'audio' | 'video';

export interface PreparedMedia {
  /**
   * Caminho absoluto do arquivo pronto para transcrição.
   * Pode ser o arquivo original (se áudio compatível) ou um arquivo temporário derivado (ex.: extração FLAC).
   */
  filePath: string;

  /**
   * Tipo MIME normalizado do áudio resultante (ex.: 'audio/flac', 'audio/wav', 'audio/mpeg').
   */
  mimeType: string;

  /**
   * Duração real do arquivo em segundos, comprovada via inspeção técnica do stream de áudio.
   */
  durationSeconds: number;

  /**
   * Identifica se o arquivo de origem fornecido era um vídeo ou um arquivo puramente de áudio.
   */
  sourceType: MediaSourceType;

  /**
   * Indica se o arquivo referenciado em `filePath` é um artefato derivado temporário.
   * Se true, `cleanup()` remove o arquivo derivado.
   * Se false, o arquivo é a fonte original e nunca é apagado pelo cleanup.
   */
  isDerived: boolean;

  /**
   * Quantidade de canais de áudio da mídia (ex.: 1 para mono, 2 para estéreo).
   */
  channels: number;

  /**
   * Taxa de amostragem em Hertz (ex.: 16000, 22050, 44100, 48000).
   */
  sampleRate: number;

  /**
   * Executa a limpeza segura e idempotente do arquivo derivado temporário.
   * Não produz efeito se a mídia não for derivada (arquivo original).
   */
  cleanup: () => Promise<void>;
}

export interface PrepareMediaParams {
  /**
   * Caminho absoluto do arquivo local de mídia a ser inspecionado e preparado.
   */
  filePath: string;

  /**
   * Tipo MIME declarado ou inferido da mídia de entrada.
   */
  mimeType?: string;

  /**
   * Nome original de arquivo (apenas para logging ou rastreabilidade).
   */
  fileName?: string;

  /**
   * Se a diarização de falantes está habilitada (default: true).
   */
  diarizationRequested?: boolean;

  /**
   * Se carimbos de tempo por palavra (word timestamps) estão habilitados (default: true).
   */
  wordTimestampsRequested?: boolean;

  /**
   * Limite de duração máximo tolerado em segundos antes de exigir chunking (default: 1800s / 30 minutos).
   */
  maxAllowedDurationSeconds?: number;
}

export interface MediaProbeResult {
  durationSeconds: number;
  hasAudio: boolean;
  hasVideo: boolean;
  audioCodec?: string;
  channels: number;
  sampleRate: number;
  formatName?: string;
}

export interface MediaPreparationPort {
  /**
   * Inspeciona e prepara mídia de áudio ou vídeo para ingestão segura no motor de transcrição.
   * Extrai a faixa de áudio de vídeos em FLAC lossless sem filtros destrutivos.
   * Preserva arquivos de áudio compatíveis, validando duração e fluxos técnicos.
   * Lança erro explícito caso a duração exceda o limite de 30 minutos com diarização/word timestamps.
   */
  prepare(params: PrepareMediaParams): Promise<PreparedMedia>;

  /**
   * Inspeciona metadados técnicos reais do arquivo (duração, fluxos, codecs, canais).
   */
  probe(filePath: string): Promise<MediaProbeResult>;
}
