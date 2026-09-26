import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  SpeechToTextPort,
  TranscribeAudioParams,
} from '@/application/ports/speech-to-text.port';
import {
  TranscriptionResult,
  TranscriptSegment,
  Speaker,
  WordTimestamp,
} from '@/domain/entities/transcription-job';
import { GeminiTranscriptionError } from './gemini-transcription.error';
import { extractGeminiErrorDiagnostics } from './gemini-diagnostics';
import { logStructured } from '@/infrastructure/logging/logger';

/**
 * Minimal interface representing the subset of GoogleGenAI SDK used by this adapter.
 * Enables 100% isolated unit testing without live network connections or credentials.
 */
export interface GeminiClientLike {
  files: {
    upload(params: {
      file: string | Blob;
      config?: { mimeType?: string; displayName?: string };
    }): Promise<{ name?: string; uri?: string; mimeType?: string }>;
    delete(params: { name: string }): Promise<unknown>;
  };
  interactions: {
    create(params: {
      model: string;
      input: Array<{
        type: 'audio';
        uri: string;
        mime_type: string;
      }>;
      generation_config?: {
        transcription_config?: {
          mode: {
            type: 'verbatim';
            diarization_mode: 'speaker';
            timestamp_granularities: Array<'word'>;
          };
        };
      };
    }): Promise<unknown>;
  };
}

export interface GeminiAdapterConfig {
  client?: GeminiClientLike;
  apiKey?: string;
  model?: string;
}

interface RawAnnotation {
  type?: string;
  text?: string;
  start_offset?: string | number;
  end_offset?: string | number;
  speaker?: string;
  start_index?: number;
  end_index?: number;
}

interface RawContentBlock {
  type?: string;
  text?: string;
  annotations?: RawAnnotation[];
}

interface RawStep {
  type?: string;
  content?: RawContentBlock[];
  error?: unknown;
}

interface RawInteraction {
  id?: string;
  status?: string;
  output_text?: string;
  steps?: RawStep[];
  errors?: unknown[];
}

interface WordMetadata {
  word: string;
  start: number;
  end: number;
  speaker: string;
  startIndex: number;
  endIndex: number;
}

export class GeminiSpeechToTextAdapter implements SpeechToTextPort {
  private readonly client: GeminiClientLike;
  public readonly model: string;

  constructor(clientOrConfig?: GeminiClientLike | GeminiAdapterConfig | GoogleGenAI) {
    if (clientOrConfig && 'files' in clientOrConfig && 'interactions' in clientOrConfig) {
      this.client = clientOrConfig as GeminiClientLike;
      this.model = 'gemini-3.5-transcribe';
      return;
    }

    const config = (clientOrConfig as GeminiAdapterConfig) || {};
    this.model = config.model || 'gemini-3.5-transcribe';

    if (config.client) {
      this.client = config.client;
    } else {
      // Safe initialization using SDK conventions without hardcoded keys
      const rawKey = config.apiKey || process.env.GEMINI_API_KEY;
      const apiKey = rawKey
        ? rawKey.replace(/^\uFEFF/, '').trim()
        : undefined;
      this.client = (new GoogleGenAI(apiKey ? { apiKey } : {})) as unknown as GeminiClientLike;
    }
  }

  /**
   * Transcribes an audio unit using the official Gemini 3.5 Transcribe engine.
   * Enforces verbatim mode with speaker diarization and word timestamps.
   */
  public async transcribe(params: TranscribeAudioParams): Promise<TranscriptionResult> {
    if (!params.audioBuffer && !params.filePath) {
      throw new GeminiTranscriptionError(
        'Nenhuma mídia informada para transcrição (audioBuffer ou filePath obrigatório).',
        'INVALID_MEDIA'
      );
    }

    if (!params.mimeType || !params.mimeType.trim()) {
      throw new GeminiTranscriptionError(
        'MIME type do áudio é obrigatório para submissão à Gemini Files API.',
        'INVALID_MEDIA'
      );
    }

    const timeOffset = params.timeOffsetSeconds ?? 0;
    if (typeof timeOffset !== 'number' || isNaN(timeOffset) || !isFinite(timeOffset) || timeOffset < 0) {
      throw new GeminiTranscriptionError(
        `Deslocamento temporal (timeOffsetSeconds) inválido: "${params.timeOffsetSeconds}". Deve ser um número finito >= 0.`,
        'INVALID_PARAMETER'
      );
    }

    let uploadedFileName: string | null = null;

    try {
      // 1. Upload audio to Gemini Files API
      let fileUploadSource: string | Blob;
      if (params.filePath) {
        fileUploadSource = params.filePath;
      } else if (params.audioBuffer) {
        // Ensure an independent, safely bounded Uint8Array copy so it does not
        // reference an oversized or shared parent ArrayBuffer.
        const audioBytes = new Uint8Array(params.audioBuffer.length);
        audioBytes.set(params.audioBuffer);
        fileUploadSource = new Blob([audioBytes], {
          type: params.mimeType,
        });
      } else {
        throw new GeminiTranscriptionError(
          'Nenhuma mídia informada para upload (audioBuffer ou filePath obrigatório).',
          'INVALID_MEDIA'
        );
      }

      let uploadedFile: { name?: string; uri?: string };
      try {
        uploadedFile = await this.client.files.upload({
          file: fileUploadSource,
          config: {
            mimeType: params.mimeType,
            displayName: params.fileName || 'transcription-audio',
          },
        });
      } catch (uploadError) {
        const diagnostics = extractGeminiErrorDiagnostics(uploadError, 'gemini_files_upload');
        logStructured({
          severity: 'ERROR',
          message: 'Falha upstream ao fazer upload de arquivo na Gemini Files API',
          operation: 'gemini_files_upload',
          error: {
            name: diagnostics.name,
            code: diagnostics.code,
            message: diagnostics.message,
          },
          upstreamStatus: diagnostics.status,
          upstreamReason: diagnostics.reason,
          upstreamDetails: diagnostics.details,
        });

        throw new GeminiTranscriptionError(
          'Falha no upload do áudio para a Gemini Files API.',
          'FILES_UPLOAD_FAILED',
          uploadError,
          diagnostics
        );
      }

      if (!uploadedFile || typeof uploadedFile.uri !== 'string' || !uploadedFile.uri.trim()) {
        throw new GeminiTranscriptionError(
          'A Gemini Files API não retornou uma URI válida para o arquivo.',
          'FILES_UPLOAD_FAILED'
        );
      }

      uploadedFileName =
        typeof uploadedFile.name === 'string' && uploadedFile.name.trim().length > 0
          ? uploadedFile.name.trim()
          : null;

      // 2. Submit interaction with verbatim, speaker diarization, and word timestamps
      // Official JavaScript SDK format: input is an ARRAY containing AudioContent
      let interactionResponse: unknown;
      try {
        interactionResponse = await this.client.interactions.create({
          model: this.model,
          input: [
            {
              type: 'audio',
              uri: uploadedFile.uri,
              mime_type: params.mimeType,
            },
          ],
          generation_config: {
            transcription_config: {
              mode: {
                type: 'verbatim',
                diarization_mode: 'speaker',
                timestamp_granularities: ['word'],
              },
            },
          },
        });
      } catch (interactionError) {
        const diagnostics = extractGeminiErrorDiagnostics(interactionError, 'gemini_interaction_create');
        logStructured({
          severity: 'ERROR',
          message: 'Falha upstream ao submeter interação no Gemini Transcribe',
          operation: 'gemini_interaction_create',
          error: {
            name: diagnostics.name,
            code: diagnostics.code,
            message: diagnostics.message,
          },
          upstreamStatus: diagnostics.status,
          upstreamReason: diagnostics.reason,
          upstreamDetails: diagnostics.details,
        });

        throw new GeminiTranscriptionError(
          'Falha na chamada à Interaction API do Gemini Transcribe.',
          'INTERACTION_FAILED',
          interactionError,
          diagnostics
        );
      }

      // 3. Parse and defensively validate structured response into domain TranscriptionResult
      return this.parseInteractionResponse(interactionResponse, timeOffset);
    } finally {
      // 4. Temporary file cleanup in Gemini Files API
      if (uploadedFileName) {
        try {
          await this.client.files.delete({ name: uploadedFileName });
        } catch (cleanupError) {
          // Log structured warning safely without exposing raw tokens or URLs
          logStructured({
            severity: 'WARNING',
            message: 'Falha na exclusão de arquivo temporário na Gemini Files API.',
            error: {
              name: cleanupError instanceof Error ? cleanupError.name : 'CleanupError',
              message: cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup error',
            },
          });
        }
      }
    }
  }

  /**
   * Helper parsing routine to extract verbatim text, speakers, and segments with word timestamps.
   * Treats interaction.output_text as the canonical verbatim text.
   */
  public parseInteractionResponse(
    response: unknown,
    timeOffsetSeconds: number = 0
  ): TranscriptionResult {
    if (
      typeof timeOffsetSeconds !== 'number' ||
      isNaN(timeOffsetSeconds) ||
      !isFinite(timeOffsetSeconds) ||
      timeOffsetSeconds < 0
    ) {
      throw new GeminiTranscriptionError(
        `Deslocamento temporal (timeOffsetSeconds) inválido: "${timeOffsetSeconds}". Deve ser um número finito >= 0.`,
        'INVALID_PARAMETER'
      );
    }

    if (!response || typeof response !== 'object') {
      throw new GeminiTranscriptionError(
        'Resposta da Gemini Interaction API vazia ou inválida.',
        'EMPTY_RESPONSE'
      );
    }

    const interaction = response as RawInteraction;

    if (interaction.errors && interaction.errors.length > 0) {
      throw new GeminiTranscriptionError(
        'A Gemini Interaction API retornou erros na execução.',
        'INTERACTION_FAILED',
        interaction.errors
      );
    }

    // Canonical output_text is strictly required
    if (typeof interaction.output_text !== 'string' || interaction.output_text.length === 0) {
      throw new GeminiTranscriptionError(
        'A resposta da Gemini Interaction API não contém o texto canônico (output_text ausente ou vazio).',
        'EMPTY_RESPONSE'
      );
    }

    if (interaction.output_text.trim().length === 0) {
      throw new GeminiTranscriptionError(
        'A resposta da Gemini Interaction API contém output_text em branco.',
        'EMPTY_RESPONSE'
      );
    }

    const canonicalFullText = interaction.output_text;
    const canonicalBytes = Buffer.from(canonicalFullText, 'utf8');
    const totalByteLength = canonicalBytes.byteLength;

    // Collect all word annotations across all model output steps
    const rawWordAnnotations: RawAnnotation[] = [];
    if (interaction.steps && Array.isArray(interaction.steps)) {
      for (const step of interaction.steps) {
        if (step.type === 'model_output' && step.content && Array.isArray(step.content)) {
          for (const block of step.content) {
            if (block.annotations && Array.isArray(block.annotations)) {
              for (const annotation of block.annotations) {
                if (annotation.type === 'word_info' || annotation.text) {
                  rawWordAnnotations.push(annotation);
                }
              }
            }
          }
        }
      }
    }

    if (rawWordAnnotations.length === 0) {
      throw new GeminiTranscriptionError(
        'A resposta da transcrição não contém anotações de palavras (word_info) para alinhamento e diarização.',
        'MISSING_SPEAKER'
      );
    }

    // Process and validate words chronologically with UTF-8 byte bounds
    const validatedWords: WordMetadata[] = [];
    let previousSpeaker: string | null = null;
    let previousSpeakerTimeStart = -1;
    let previousWordStartIndex = -1;

    for (let i = 0; i < rawWordAnnotations.length; i++) {
      const raw = rawWordAnnotations[i];
      const wordText = (raw.text || '').trim();
      const speaker = (raw.speaker || '').trim();

      if (!speaker) {
        throw new GeminiTranscriptionError(
          `Identificador de falante ausente na palavra #${i + 1} ("${wordText}"). Diarização obrigatória.`,
          'MISSING_SPEAKER'
        );
      }

      // Validar timestamps
      const startRaw = raw.start_offset;
      const endRaw = raw.end_offset;
      const wordStart = this.parseTimestampOffset(startRaw);
      const wordEnd = this.parseTimestampOffset(endRaw);

      if (isNaN(wordStart) || isNaN(wordEnd)) {
        throw new GeminiTranscriptionError(
          `Carimbo de tempo (timestamp) inválido na palavra "${wordText}": start="${startRaw}", end="${endRaw}".`,
          'INVALID_TIMESTAMP'
        );
      }

      // Sanitização defensiva contra inversão pontual de timestamps (jitter de alinhamento ASR)
      const safeWordEnd = wordEnd < wordStart ? wordStart : wordEnd;

      // Validação de sequência cronológica:
      // Apenas dentro do mesmo falante a fala deve ser estritamente sequencial.
      // Entre falantes distintos, permite falas sobrepostas (overlapping speech) normais em audiências judiciais.
      if (previousSpeaker === speaker && wordStart < previousSpeakerTimeStart) {
        throw new GeminiTranscriptionError(
          `Sequência cronológica inválida na palavra "${wordText}": início (${wordStart}s) anterior ao início da palavra prévia (${previousSpeakerTimeStart}s).`,
          'INVALID_TIMESTAMP_SEQUENCE'
        );
      }
      previousSpeaker = speaker;
      previousSpeakerTimeStart = wordStart;

      // Validar offsets de byte UTF-8
      const startIndex = raw.start_index;
      const endIndex = raw.end_index;

      if (
        typeof startIndex !== 'number' ||
        !Number.isInteger(startIndex) ||
        typeof endIndex !== 'number' ||
        !Number.isInteger(endIndex)
      ) {
        throw new GeminiTranscriptionError(
          `Offsets de bytes inválidos na palavra #${i + 1} ("${wordText}"): start_index=${startIndex}, end_index=${endIndex}. Devem ser inteiros.`,
          'INVALID_BYTE_OFFSET'
        );
      }

      if (startIndex < 0) {
        throw new GeminiTranscriptionError(
          `start_index negativo (${startIndex}) na palavra #${i + 1} ("${wordText}").`,
          'INVALID_BYTE_OFFSET'
        );
      }

      if (endIndex <= startIndex) {
        throw new GeminiTranscriptionError(
          `Intervalo de bytes vazio ou invertido na palavra #${i + 1} ("${wordText}"): [${startIndex}, ${endIndex}).`,
          'INVALID_BYTE_OFFSET'
        );
      }

      if (endIndex > totalByteLength) {
        throw new GeminiTranscriptionError(
          `end_index (${endIndex}) excede o tamanho total de bytes do output_text (${totalByteLength}) na palavra #${i + 1} ("${wordText}").`,
          'INVALID_BYTE_OFFSET'
        );
      }

      if (startIndex < previousWordStartIndex) {
        throw new GeminiTranscriptionError(
          `start_index não monotônico na palavra #${i + 1} ("${wordText}"): ${startIndex} < prévio ${previousWordStartIndex}.`,
          'INVALID_BYTE_OFFSET'
        );
      }
      previousWordStartIndex = startIndex;

      const adjustedStart = Number((wordStart + timeOffsetSeconds).toFixed(3));
      const adjustedEnd = Number((safeWordEnd + timeOffsetSeconds).toFixed(3));

      validatedWords.push({
        word: wordText,
        start: adjustedStart,
        end: adjustedEnd,
        speaker,
        startIndex,
        endIndex,
      });
    }

    // Build segments and collect unique speakers
    const segments: TranscriptSegment[] = [];
    const speakersMap = new Map<string, Speaker>();

    let currentSpeakerId: string | null = null;
    let currentSegmentWordsMeta: WordMetadata[] = [];

    const flushCurrentSegment = () => {
      if (!currentSpeakerId || currentSegmentWordsMeta.length === 0) return;

      const firstWord = currentSegmentWordsMeta[0];
      const lastWord = currentSegmentWordsMeta[currentSegmentWordsMeta.length - 1];

      // Verbatim extraction strictly based on UTF-8 bytes from canonical output_text
      const segmentText = this.extractUtf8Segment(
        canonicalBytes,
        firstWord.startIndex,
        lastWord.endIndex,
        `segmento de ${currentSpeakerId}`
      );

      const wordTimestamps: WordTimestamp[] = currentSegmentWordsMeta.map(w => ({
        word: w.word,
        startTime: w.start,
        endTime: w.end,
        confidence: 1.0,
      }));

      const segStartTime = Math.min(...currentSegmentWordsMeta.map(w => w.start));
      const segEndTime = Math.max(...currentSegmentWordsMeta.map(w => w.end));

      segments.push({
        id: `seg-${crypto.randomUUID()}`,
        speakerId: currentSpeakerId,
        technicalLabel: currentSpeakerId,
        displayName: currentSpeakerId,
        startTime: segStartTime,
        endTime: segEndTime,
        text: segmentText,
        confidence: 1.0,
        words: wordTimestamps,
      });

      currentSegmentWordsMeta = [];
    };

    for (const wordMeta of validatedWords) {
      if (!speakersMap.has(wordMeta.speaker)) {
        speakersMap.set(wordMeta.speaker, {
          speakerId: wordMeta.speaker,
          technicalLabel: wordMeta.speaker,
          displayName: wordMeta.speaker,
        });
      }

      if (wordMeta.speaker !== currentSpeakerId) {
        flushCurrentSegment();
        currentSpeakerId = wordMeta.speaker;
      }

      currentSegmentWordsMeta.push(wordMeta);
    }

    flushCurrentSegment();

    return {
      fullText: canonicalFullText.trim(),
      segments,
      speakers: Array.from(speakersMap.values()),
      summary: null,
    };
  }

  /**
   * Extracts text from canonical UTF-8 bytes by byte offsets.
   * Enforces integer boundaries, byte limits, and strictly rejects split multibyte characters.
   */
  private extractUtf8Segment(
    canonicalBytes: Buffer,
    startIndex: number,
    endIndex: number,
    segmentLabel: string
  ): string {
    const totalBytes = canonicalBytes.byteLength;

    if (endIndex > totalBytes) {
      throw new GeminiTranscriptionError(
        `end_index (${endIndex}) excede o tamanho em bytes do output_text (${totalBytes}) para ${segmentLabel}.`,
        'INVALID_BYTE_OFFSET'
      );
    }

    if (startIndex < 0 || endIndex <= startIndex) {
      throw new GeminiTranscriptionError(
        `Intervalo de bytes inválido [${startIndex}, ${endIndex}) para ${segmentLabel}.`,
        'INVALID_BYTE_OFFSET'
      );
    }

    const sliceBuffer = canonicalBytes.subarray(startIndex, endIndex);

    // Decode with fatal: true to strictly reject split multibyte characters
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let decodedText: string;
    try {
      decodedText = decoder.decode(sliceBuffer);
    } catch (decodeErr) {
      throw new GeminiTranscriptionError(
        `Intervalo de bytes UTF-8 inválido para ${segmentLabel} [${startIndex}, ${endIndex}): corta caractere multibyte no meio.`,
        'INVALID_BYTE_OFFSET',
        decodeErr
      );
    }

    if (decodedText.includes('\uFFFD')) {
      throw new GeminiTranscriptionError(
        `Texto decodificado contém caractere de substituição U+FFFD para ${segmentLabel}.`,
        'INVALID_BYTE_OFFSET'
      );
    }

    return decodedText.trim();
  }

  private parseTimestampOffset(offset: unknown): number {
    if (offset === null || offset === undefined || offset === '') {
      return NaN;
    }
    if (typeof offset === 'number') {
      return offset >= 0 ? offset : NaN;
    }
    if (typeof offset === 'string') {
      const cleaned = offset.trim().replace(/s$/i, '');
      const val = parseFloat(cleaned);
      return !isNaN(val) && val >= 0 ? val : NaN;
    }
    return NaN;
  }
}
