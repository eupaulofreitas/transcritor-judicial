import {
  TranscriptionResult,
  TranscriptSegment,
  Speaker,
  WordTimestamp,
} from '@/domain/entities/transcription-job';
import {
  InvalidTranscriptionChunkOrderError,
  InvalidMergedTimelineError,
} from '@/domain/errors/media-errors';
import { TIMELINE_EPSILON_SECONDS } from '@/config/media-chunking';

export interface ChunkTranscriptionItem {
  chunkIndex: number;
  startOffsetSeconds: number;
  result: TranscriptionResult;
}

export interface MergedTranscriptionResult extends TranscriptionResult {
  totalChunks: number;
}

/**
 * Recompõe determinística e cronologicamente resultados de transcrição provenientes
 * de múltiplos chunks de áudio (Marco 2C).
 *
 * Regras fundamentais de fidelidade probatória:
 * 1. Não unifica automaticamente speaker IDs entre chunks (namespacing por chunk).
 * 2. Não funde segmentos entre fronteiras de chunks.
 * 3. Une o fullText global usando quebra de linha ('\n') sem fusão de palavras ou retoque textual.
 * 4. Valida monotonia temporal estrita dos carimbos de tempo por palavra.
 */
export function mergeTranscriptionChunks(
  items: ChunkTranscriptionItem[]
): MergedTranscriptionResult {
  if (!items || items.length === 0) {
    return {
      fullText: '',
      segments: [],
      speakers: [],
      summary: null,
      totalChunks: 0,
    };
  }

  // 1. Validação estrita da ordenação estrutural dos chunks
  let lastStartOffset = -1;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    if (item.chunkIndex !== i) {
      throw new InvalidTranscriptionChunkOrderError(
        `Esperado chunk com índice ${i}, mas recebido índice ${item.chunkIndex}. A sequência de chunks deve ser estritamente contínua e ordenada.`
      );
    }

    if (item.startOffsetSeconds < 0) {
      throw new InvalidTranscriptionChunkOrderError(
        `Chunk ${item.chunkIndex} possui startOffsetSeconds negativo (${item.startOffsetSeconds}s).`
      );
    }

    if (item.startOffsetSeconds < lastStartOffset) {
      throw new InvalidTranscriptionChunkOrderError(
        `Chunk ${item.chunkIndex} possui startOffsetSeconds (${item.startOffsetSeconds}s) anterior ao chunk precedente (${lastStartOffset}s).`
      );
    }

    lastStartOffset = item.startOffsetSeconds;
  }

  const mergedSegments: TranscriptSegment[] = [];
  const speakersMap = new Map<string, Speaker>();
  const fullTextParts: string[] = [];
  let lastWordEndTime = 0;

  for (const item of items) {
    const { chunkIndex, result } = item;
    const chunkPrefix = `chunk_${String(chunkIndex).padStart(3, '0')}`;

    // Processa fullText preservando o texto literal do chunk
    if (result.fullText && result.fullText.trim().length > 0) {
      fullTextParts.push(result.fullText.trim());
    }

    // Processa segmentos do chunk
    const segments = Array.isArray(result.segments) ? result.segments : [];

    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      const seg = segments[segIdx];

      // Regra crítica de diarização:
      // Speaker IDs gerados pelo motor são estritamente locais à requisição do chunk.
      // O namespacing determinístico evita colisão acidental entre falantes distintos de blocos diferentes.
      const namespacedSpeakerId = `${chunkPrefix}__${seg.speakerId}`;
      const namespacedTechnicalLabel = `${chunkPrefix}__${seg.technicalLabel || seg.speakerId}`;
      const displayName =
        seg.displayName && seg.displayName !== seg.speakerId
          ? `${seg.displayName} (${chunkPrefix})`
          : `Falante ${seg.speakerId} (Bloco ${chunkIndex + 1})`;

      // Registra speaker no mapa consolidado
      if (!speakersMap.has(namespacedSpeakerId)) {
        speakersMap.set(namespacedSpeakerId, {
          speakerId: namespacedSpeakerId,
          technicalLabel: namespacedTechnicalLabel,
          displayName,
        });
      }

      // Validação e preservação de palavras com carimbo de tempo
      const words = Array.isArray(seg.words) ? seg.words : [];
      const validatedWords: WordTimestamp[] = [];

      for (const w of words) {
        if (w.startTime < 0 || w.endTime < w.startTime) {
          throw new InvalidMergedTimelineError(
            `Palavra "${w.word}" no chunk ${chunkIndex} possui carimbo temporal inválido (start=${w.startTime}, end=${w.endTime}).`
          );
        }

        // Validação de monotonia temporal: a linha do tempo não pode retroceder entre palavras
        if (w.startTime < lastWordEndTime - TIMELINE_EPSILON_SECONDS) {
          throw new InvalidMergedTimelineError(
            `Regressão temporal detectada na palavra "${w.word}" do chunk ${chunkIndex}: startTime (${w.startTime.toFixed(3)}s) é anterior ao encerramento da palavra prévia (${lastWordEndTime.toFixed(3)}s).`
          );
        }

        lastWordEndTime = Math.max(lastWordEndTime, w.endTime);
        validatedWords.push({
          word: w.word,
          startTime: w.startTime,
          endTime: w.endTime,
          confidence: w.confidence,
        });
      }

      // Não realiza fusão do último segmento do chunk anterior com o primeiro deste chunk
      mergedSegments.push({
        id: `${chunkPrefix}_seg_${seg.id || segIdx}`,
        speakerId: namespacedSpeakerId,
        technicalLabel: namespacedTechnicalLabel,
        displayName,
        startTime: seg.startTime,
        endTime: seg.endTime,
        text: seg.text,
        confidence: seg.confidence,
        words: validatedWords.length > 0 ? validatedWords : undefined,
      });
    }

    // Registra falantes declarados no resultado do chunk que não tenham falas
    const declaredSpeakers = Array.isArray(result.speakers) ? result.speakers : [];
    for (const spk of declaredSpeakers) {
      const namespacedSpeakerId = `${chunkPrefix}__${spk.speakerId}`;
      if (!speakersMap.has(namespacedSpeakerId)) {
        speakersMap.set(namespacedSpeakerId, {
          speakerId: namespacedSpeakerId,
          technicalLabel: `${chunkPrefix}__${spk.technicalLabel || spk.speakerId}`,
          displayName:
            spk.displayName && spk.displayName !== spk.speakerId
              ? `${spk.displayName} (${chunkPrefix})`
              : `Falante ${spk.speakerId} (Bloco ${chunkIndex + 1})`,
        });
      }
    }
  }

  return {
    fullText: fullTextParts.join('\n'),
    segments: mergedSegments,
    speakers: Array.from(speakersMap.values()),
    summary: null,
    totalChunks: items.length,
  };
}
