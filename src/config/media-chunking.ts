/**
 * Configurações centrais para segmentação de mídia (Marco 2C).
 */

/**
 * Duração padrão do chunk em segundos (25 minutos).
 * Adota margem operacional de segurança em relação ao limite estrito de 30 minutos (1800s)
 * do Gemini 3.5 Transcribe com diarização de falantes e carimbos de tempo por palavra.
 */
export const DEFAULT_CHUNK_DURATION_SECONDS = 1500; // 25 minutos

/**
 * Tolerância numérica em segundos para validações de consistência temporal e arredondamentos de ponto flutuante.
 * Utilizado exclusivamente em validações de fronteira de timeline (gaps/overlaps/somas).
 */
export const TIMELINE_EPSILON_SECONDS = 0.05; // 50 milissegundos
