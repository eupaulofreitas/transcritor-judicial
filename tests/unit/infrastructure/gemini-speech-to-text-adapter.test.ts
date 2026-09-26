import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  GeminiSpeechToTextAdapter,
  GeminiClientLike,
} from '@/infrastructure/ai/gemini-speech-to-text.adapter';
import { GeminiTranscriptionError } from '@/infrastructure/ai/gemini-transcription.error';
import { SpeechToTextPort } from '@/application/ports/speech-to-text.port';
import * as loggerModule from '@/infrastructure/logging/logger';

describe('GeminiSpeechToTextAdapter', () => {
  let mockUpload: ReturnType<typeof vi.fn<GeminiClientLike['files']['upload']>>;
  let mockDelete: ReturnType<typeof vi.fn<GeminiClientLike['files']['delete']>>;
  let mockCreate: ReturnType<typeof vi.fn<GeminiClientLike['interactions']['create']>>;
  let mockClient: GeminiClientLike;
  let adapter: GeminiSpeechToTextAdapter;

  const mockUploadedFile = {
    name: 'files/test-uploaded-file-123',
    uri: 'https://generativelanguage.googleapis.com/v1beta/files/test-uploaded-file-123',
    mimeType: 'audio/mpeg',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockUpload = vi.fn<GeminiClientLike['files']['upload']>().mockResolvedValue(mockUploadedFile);
    mockDelete = vi.fn<GeminiClientLike['files']['delete']>().mockResolvedValue({});
    mockCreate = vi.fn<GeminiClientLike['interactions']['create']>();

    mockClient = {
      files: {
        upload: mockUpload,
        delete: mockDelete,
      },
      interactions: {
        create: mockCreate,
      },
    };

    adapter = new GeminiSpeechToTextAdapter(mockClient);
  });

  // A. input é array com exatamente um item de áudio e configuração canônica
  it('A: should send input as array with 1 audio item and verbatim transcription_config', async () => {
    const fakeInteraction = {
      output_text: 'Audiência iniciada.',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Audiência iniciada.',
              annotations: [
                {
                  type: 'word_info',
                  text: 'Audiência',
                  start_offset: '0s',
                  end_offset: '0.8s',
                  speaker: 'spk_1',
                  start_index: 0,
                  end_index: 10, // 'Audiência' = 10 bytes em UTF-8
                },
                {
                  type: 'word_info',
                  text: 'iniciada.',
                  start_offset: '0.8s',
                  end_offset: '1.5s',
                  speaker: 'spk_1',
                  start_index: 11,
                  end_index: 20, // 'iniciada.' = 9 bytes em UTF-8
                },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const audioBuf = Buffer.from('fake-audio-bytes');
    const result = await adapter.transcribe({
      audioBuffer: audioBuf,
      mimeType: 'audio/mpeg',
      fileName: 'audiencia.mp3',
    });

    // Verify upload signature (file as Blob, config with mimeType and displayName)
    expect(mockUpload).toHaveBeenCalledTimes(1);
    const uploadArg = mockUpload.mock.calls[0][0];
    expect(uploadArg.file).toBeInstanceOf(Blob);
    expect(uploadArg.config).toEqual({
      mimeType: 'audio/mpeg',
      displayName: 'audiencia.mp3',
    });

    // Verify interaction parameters: input MUST be an array
    expect(mockCreate).toHaveBeenCalledWith({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          uri: mockUploadedFile.uri,
          mime_type: 'audio/mpeg',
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

    const createCallArgs = mockCreate.mock.calls[0][0] as {
      input: unknown;
      generation_config?: {
        transcription_config?: {
          mode?: {
            type?: string;
            diarization_mode?: string;
            timestamp_granularities?: string[];
          };
        };
        speech_config?: unknown;
      };
      response_modalities?: unknown;
    };

    expect(Array.isArray(createCallArgs.input)).toBe(true);
    expect(createCallArgs.input).toHaveLength(1);

    // Validação estrita contra documentação oficial e types de @google/genai
    expect(createCallArgs.generation_config).toBeDefined();
    expect(createCallArgs.generation_config?.transcription_config).toBeDefined();
    expect(createCallArgs.generation_config?.speech_config).toBeUndefined();
    expect(createCallArgs.response_modalities).toBeUndefined();

    const mode = createCallArgs.generation_config?.transcription_config?.mode;
    expect(mode).toBeDefined();
    expect(mode?.type).toBe('verbatim');
    expect(mode?.type).not.toBe('smart');
    expect(mode?.diarization_mode).toBe('speaker');
    expect(mode?.timestamp_granularities).toEqual(['word']);

    expect(result.fullText).toBe('Audiência iniciada.');
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].text).toBe('Audiência iniciada.');
  });

  // B. Preservação de pontuação e espaçamento da resposta oficial
  it('B: should preserve punctuation and spacing from canonical output_text without injecting artificial spaces', async () => {
    const canonicalText = 'Sim, eu... eu não lembro.';
    const fakeInteraction = {
      output_text: canonicalText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: canonicalText,
              annotations: [
                { type: 'word_info', text: 'Sim,', start_offset: '0.0s', end_offset: '0.4s', speaker: 'spk_1', start_index: 0, end_index: 4 },
                { type: 'word_info', text: 'eu...', start_offset: '0.5s', end_offset: '0.9s', speaker: 'spk_1', start_index: 5, end_index: 10 },
                { type: 'word_info', text: 'eu', start_offset: '1.0s', end_offset: '1.2s', speaker: 'spk_1', start_index: 11, end_index: 13 },
                { type: 'word_info', text: 'não', start_offset: '1.3s', end_offset: '1.5s', speaker: 'spk_1', start_index: 14, end_index: 18 },
                { type: 'word_info', text: 'lembro.', start_offset: '1.6s', end_offset: '2.1s', speaker: 'spk_1', start_index: 19, end_index: 26 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('test'),
      mimeType: 'audio/mp3',
    });

    // The text MUST be the exact verbatim string
    expect(result.fullText).toBe('Sim, eu... eu não lembro.');
    expect(result.segments[0].text).toBe('Sim, eu... eu não lembro.');
    // MUST NOT inject spaces around punctuation like "Sim , eu ... eu não lembro ."
    expect(result.segments[0].text).not.toBe('Sim , eu ... eu não lembro .');
  });

  // C. timeOffsetSeconds inválido (NaN, Infinity, negativo)
  it('C: should reject invalid timeOffsetSeconds (NaN, Infinity, negative) with INVALID_PARAMETER', async () => {
    await expect(
      adapter.transcribe({
        audioBuffer: Buffer.from('test'),
        mimeType: 'audio/mp3',
        timeOffsetSeconds: NaN,
      })
    ).rejects.toThrow(GeminiTranscriptionError);

    await expect(
      adapter.transcribe({
        audioBuffer: Buffer.from('test'),
        mimeType: 'audio/mp3',
        timeOffsetSeconds: Infinity,
      })
    ).rejects.toThrow(GeminiTranscriptionError);

    await expect(
      adapter.transcribe({
        audioBuffer: Buffer.from('test'),
        mimeType: 'audio/mp3',
        timeOffsetSeconds: -10,
      })
    ).rejects.toThrow(GeminiTranscriptionError);

    try {
      await adapter.transcribe({
        audioBuffer: Buffer.from('test'),
        mimeType: 'audio/mp3',
        timeOffsetSeconds: -5,
      });
      expect.fail('Deveria ter falhado');
    } catch (err) {
      expect((err as GeminiTranscriptionError).code).toBe('INVALID_PARAMETER');
    }
  });

  // D. Offsets fora de ordem global (cronologicamente não monotônicos)
  it('D: should reject word annotations where start offsets are out of order globally', async () => {
    const fakeInteraction = {
      output_text: 'Fora de ordem',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Fora de ordem',
              annotations: [
                { type: 'word_info', text: 'Fora', start_offset: '2.0s', end_offset: '2.5s', speaker: 'spk_1', start_index: 0, end_index: 4 },
                { type: 'word_info', text: 'de', start_offset: '1.0s', end_offset: '1.5s', speaker: 'spk_1', start_index: 5, end_index: 7 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter lançado erro');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('INVALID_TIMESTAMP_SEQUENCE');
      expect((err as GeminiTranscriptionError).message).toContain('anterior ao início da palavra prévia');
    }
  });

  // E. Words com end < start (inconsistência temporal sanitizada defensivamente)
  it('E: should defensively sanitize words where end offset is smaller than start offset', async () => {
    const fakeInteraction = {
      output_text: 'Tempo invertido',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Tempo invertido',
              annotations: [
                { type: 'word_info', text: 'Tempo', start_offset: '3.0s', end_offset: '1.5s', speaker: 'spk_1', start_index: 0, end_index: 5 },
                { type: 'word_info', text: 'invertido', start_offset: '3.5s', end_offset: '4.0s', speaker: 'spk_1', start_index: 6, end_index: 15 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
    expect(result.segments).toHaveLength(1);
    const seg = result.segments[0]!;
    expect(seg.words).toBeDefined();
    expect(seg.words![0]?.startTime).toBe(3.0);
    expect(seg.words![0]?.endTime).toBe(3.0); // Sanitizado para não regredir
    expect(seg.words![1]?.startTime).toBe(3.5);
    expect(seg.words![1]?.endTime).toBe(4.0);
  });


  it('E2: should accept overlapping speech between different speakers', async () => {
    const fakeInteraction = {
      output_text: 'Falaram juntos',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Falaram juntos',
              annotations: [
                { type: 'word_info', text: 'Falaram', start_offset: '155.0s', end_offset: '155.5s', speaker: 'spk:2', start_index: 0, end_index: 7 },
                { type: 'word_info', text: 'juntos', start_offset: '154.4s', end_offset: '154.9s', speaker: 'spk:1', start_index: 8, end_index: 14 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]?.speakerId).toBe('spk:2');
    expect(result.segments[0]?.startTime).toBe(155.0);
    expect(result.segments[1]?.speakerId).toBe('spk:1');
    expect(result.segments[1]?.startTime).toBe(154.4);
  });

  // F. Troca spk_1 -> spk_2 -> spk_1 gera 3 segmentos, não 2
  it('F: should generate exactly 3 segments when speaker alternates (spk_1 -> spk_2 -> spk_1)', async () => {
    const fakeInteraction = {
      output_text: 'Primeiro Segundo Terceiro',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Primeiro Segundo Terceiro',
              annotations: [
                { type: 'word_info', text: 'Primeiro', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 8 },
                { type: 'word_info', text: 'Segundo', start_offset: '1.0s', end_offset: '1.5s', speaker: 'spk_2', start_index: 9, end_index: 16 },
                { type: 'word_info', text: 'Terceiro', start_offset: '2.0s', end_offset: '2.5s', speaker: 'spk_1', start_index: 17, end_index: 25 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('test'),
      mimeType: 'audio/mp3',
    });

    expect(result.segments).toHaveLength(3);
    expect(result.segments[0].speakerId).toBe('spk_1');
    expect(result.segments[0].text).toBe('Primeiro');
    expect(result.segments[1].speakerId).toBe('spk_2');
    expect(result.segments[1].text).toBe('Segundo');
    expect(result.segments[2].speakerId).toBe('spk_1');
    expect(result.segments[2].text).toBe('Terceiro');
  });

  // G. Cleanup não vaza detalhes sensíveis em erro
  it('G: should log structured warning safely on cleanup error without leaking tokens or raw URLs', async () => {
    const spyLog = vi.spyOn(loggerModule, 'logStructured');
    mockCreate.mockResolvedValue({
      output_text: 'OK',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'OK',
              annotations: [
                { type: 'word_info', text: 'OK', start_offset: '0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 2 },
              ],
            },
          ],
        },
      ],
    });

    // Simulate cleanup failure with an error containing sensitive headers
    const cleanupError = new Error('Sensitive GCS/Files network error with authorization headers');
    mockDelete.mockRejectedValue(cleanupError);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('test'),
      mimeType: 'audio/mp3',
    });

    expect(result.fullText).toBe('OK');
    expect(spyLog).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'WARNING',
        message: 'Falha na exclusão de arquivo temporário na Gemini Files API.',
      })
    );

    // Verify logged error does not expose any tokens or URL parameters
    const logCall = spyLog.mock.calls[0][0];
    const logStr = JSON.stringify(logCall);
    expect(logStr).not.toContain('Bearer ');
    expect(logStr).not.toContain('apiKey');
  });

  // UTF-8 REAL: Teste A - "Não, eu não sei."
  it('UTF-8 Test A: should preserve verbatim text for "Não, eu não sei." using exact UTF-8 byte offsets', async () => {
    const outputText = 'Não, eu não sei.';
    // Verificação de bytes UTF-8:
    // 'Não,' = 5 bytes: [0, 5)
    // 'eu'   = 2 bytes: [6, 8)
    // 'não'  = 4 bytes: [9, 13)
    // 'sei.' = 4 bytes: [14, 18)
    // Total byteLength = 18 bytes
    expect(Buffer.byteLength(outputText, 'utf8')).toBe(18);

    const fakeInteraction = {
      output_text: outputText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: outputText,
              annotations: [
                { type: 'word_info', text: 'Não,', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 5 },
                { type: 'word_info', text: 'eu', start_offset: '0.6s', end_offset: '0.8s', speaker: 'spk_1', start_index: 6, end_index: 8 },
                { type: 'word_info', text: 'não', start_offset: '0.9s', end_offset: '1.2s', speaker: 'spk_1', start_index: 9, end_index: 13 },
                { type: 'word_info', text: 'sei.', start_offset: '1.3s', end_offset: '1.8s', speaker: 'spk_1', start_index: 14, end_index: 18 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('audio-data'),
      mimeType: 'audio/mp3',
    });

    expect(result.fullText).toBe('Não, eu não sei.');
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].text).toBe('Não, eu não sei.');
  });

  // UTF-8 REAL: Teste B - "José participou da audiência."
  it('UTF-8 Test B: should preserve verbatim text for "José participou da audiência." without corruption', async () => {
    const outputText = 'José participou da audiência.';
    // 'José'        = 5 bytes: [0, 5)
    // 'participou'  = 10 bytes: [6, 16)
    // 'da'          = 2 bytes: [17, 19)
    // 'audiência.'  = 11 bytes: [20, 31)
    // Total bytes = 31 bytes
    expect(Buffer.byteLength(outputText, 'utf8')).toBe(31);

    const fakeInteraction = {
      output_text: outputText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: outputText,
              annotations: [
                { type: 'word_info', text: 'José', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 5 },
                { type: 'word_info', text: 'participou', start_offset: '0.6s', end_offset: '1.2s', speaker: 'spk_1', start_index: 6, end_index: 16 },
                { type: 'word_info', text: 'da', start_offset: '1.3s', end_offset: '1.5s', speaker: 'spk_1', start_index: 17, end_index: 19 },
                { type: 'word_info', text: 'audiência.', start_offset: '1.6s', end_offset: '2.4s', speaker: 'spk_1', start_index: 20, end_index: 31 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('audio-data'),
      mimeType: 'audio/mp3',
    });

    expect(result.fullText).toBe('José participou da audiência.');
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].text).toBe('José participou da audiência.');
  });

  // UTF-8 REAL: Teste C - Troca de speaker contendo caracteres multibyte
  it('UTF-8 Test C: should handle speaker alternation with multibyte text across exact byte boundaries', async () => {
    const outputText = 'Não. José, prossiga.';
    // 'Não.'           = 5 bytes: [0, 5) (spk_1)
    // 'José,'          = 6 bytes: [6, 12) (spk_2)
    // 'prossiga.'      = 9 bytes: [13, 22) (spk_2)
    // Total = 22 bytes
    expect(Buffer.byteLength(outputText, 'utf8')).toBe(22);

    const fakeInteraction = {
      output_text: outputText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: outputText,
              annotations: [
                { type: 'word_info', text: 'Não.', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 5 },
                { type: 'word_info', text: 'José,', start_offset: '1.0s', end_offset: '1.5s', speaker: 'spk_2', start_index: 6, end_index: 12 },
                { type: 'word_info', text: 'prossiga.', start_offset: '1.6s', end_offset: '2.3s', speaker: 'spk_2', start_index: 13, end_index: 22 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('audio-data'),
      mimeType: 'audio/mp3',
    });

    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].speakerId).toBe('spk_1');
    expect(result.segments[0].text).toBe('Não.');
    expect(result.segments[1].speakerId).toBe('spk_2');
    expect(result.segments[1].text).toBe('José, prossiga.');
  });

  // UTF-8 REAL: Teste D - Índice de byte cortando no meio de caractere multibyte UTF-8
  it('UTF-8 Test D: should reject byte index splitting a multibyte character and never return replacement character', async () => {
    const outputText = 'Não.';
    // 'N' = byte 0
    // 'ã' = bytes 1 e 2 (0xC3, 0xA3)
    // Se end_index for 2, corta após 0xC3 no meio do caractere 'ã'
    const fakeInteraction = {
      output_text: outputText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: outputText,
              annotations: [
                { type: 'word_info', text: 'N...', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 2 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('audio-data'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter rejeitado corte inválido de multibyte');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('INVALID_BYTE_OFFSET');
      expect((err as GeminiTranscriptionError).message).toContain('corta caractere multibyte no meio');
    }
  });

  // UTF-8 REAL: Teste E - end_index maior que Buffer.byteLength(output_text, 'utf8')
  it('UTF-8 Test E: should reject end_index that exceeds the UTF-8 byte length of output_text', async () => {
    const outputText = 'Não.';
    const byteLen = Buffer.byteLength(outputText, 'utf8'); // 5 bytes

    const fakeInteraction = {
      output_text: outputText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: outputText,
              annotations: [
                { type: 'word_info', text: 'Não.', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: byteLen + 10 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('audio-data'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter falhado por end_index exceder tamanho de bytes');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('INVALID_BYTE_OFFSET');
      expect((err as GeminiTranscriptionError).message).toContain('excede o tamanho total de bytes');
    }
  });

  // UTF-8 REAL: Teste F - Garantir que validação NÃO utilize output_text.length (UTF-16) para limites de byte
  it('UTF-8 Test F: should validate against byte length and accept offsets valid in bytes even if end_index > output_text.length', async () => {
    const outputText = 'Não, eu não sei.';
    const utf16Length = outputText.length; // 16 caracteres UTF-16
    const utf8ByteLength = Buffer.byteLength(outputText, 'utf8'); // 18 bytes UTF-8
    expect(utf8ByteLength).toBeGreaterThan(utf16Length);

    const fakeInteraction = {
      output_text: outputText,
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: outputText,
              annotations: [
                { type: 'word_info', text: 'Não,', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 5 },
                { type: 'word_info', text: 'eu', start_offset: '0.6s', end_offset: '0.8s', speaker: 'spk_1', start_index: 6, end_index: 8 },
                { type: 'word_info', text: 'não', start_offset: '0.9s', end_offset: '1.2s', speaker: 'spk_1', start_index: 9, end_index: 13 },
                // end_index = 18. Se validado com output_text.length (16), falharia incorretamente!
                { type: 'word_info', text: 'sei.', start_offset: '1.3s', end_offset: '1.8s', speaker: 'spk_1', start_index: 14, end_index: 18 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('audio-data'),
      mimeType: 'audio/mp3',
    });

    expect(result.fullText).toBe('Não, eu não sei.');
    expect(result.segments[0].text).toBe('Não, eu não sei.');
  });

  // Validação de files.upload com filePath (string)
  it('should call files.upload with filePath string when provided instead of buffer', async () => {
    mockCreate.mockResolvedValue({
      output_text: 'OK',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'OK',
              annotations: [
                { type: 'word_info', text: 'OK', start_offset: '0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 2 },
              ],
            },
          ],
        },
      ],
    });

    await adapter.transcribe({
      filePath: '/var/data/audio.wav',
      mimeType: 'audio/wav',
    });

    expect(mockUpload).toHaveBeenCalledWith({
      file: '/var/data/audio.wav',
      config: {
        mimeType: 'audio/wav',
        displayName: 'transcription-audio',
      },
    });
  });

  // Preservação de falante único e timestamps
  it('should parse single speaker correctly', async () => {
    const fakeInteraction = {
      output_text: 'Primeira declaração teste.',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Primeira declaração teste.',
              annotations: [
                { type: 'word_info', text: 'Primeira', start_offset: '0.0s', end_offset: '0.5s', speaker: 'spk_1', start_index: 0, end_index: 8 },
                { type: 'word_info', text: 'declaração', start_offset: '0.5s', end_offset: '1.1s', speaker: 'spk_1', start_index: 9, end_index: 21 },
                { type: 'word_info', text: 'teste.', start_offset: '1.1s', end_offset: '1.6s', speaker: 'spk_1', start_index: 22, end_index: 28 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      filePath: '/tmp/audiotest.wav',
      mimeType: 'audio/wav',
    });

    expect(result.speakers).toEqual([
      { speakerId: 'spk_1', technicalLabel: 'spk_1', displayName: 'spk_1' },
    ]);
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].startTime).toBe(0.0);
    expect(result.segments[0].endTime).toBe(1.6);
    expect(result.segments[0].text).toBe('Primeira declaração teste.');
  });

  // Resposta vazia -> Erro explícito
  it('should throw GeminiTranscriptionError with code EMPTY_RESPONSE when output_text is empty or missing', async () => {
    mockCreate.mockResolvedValue({
      output_text: '',
      steps: [],
    });

    await expect(
      adapter.transcribe({
        audioBuffer: Buffer.from('test'),
        mimeType: 'audio/mp3',
      })
    ).rejects.toThrow(GeminiTranscriptionError);

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
    } catch (err) {
      expect((err as GeminiTranscriptionError).code).toBe('EMPTY_RESPONSE');
    }
  });

  // Timestamp inválido -> Erro explícito
  it('should throw GeminiTranscriptionError with code INVALID_TIMESTAMP when offset is invalid', async () => {
    const fakeInteraction = {
      output_text: 'Erro de timestamp',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Erro de timestamp',
              annotations: [
                { type: 'word_info', text: 'Erro', start_offset: 'invalid-time', end_offset: '1.0s', speaker: 'spk_1', start_index: 0, end_index: 4 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter lançado erro');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('INVALID_TIMESTAMP');
    }
  });

  // Speaker ausente -> Erro explícito
  it('should throw GeminiTranscriptionError with code MISSING_SPEAKER when word lacks speaker attribute', async () => {
    const fakeInteraction = {
      output_text: 'Falta speaker',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Falta speaker',
              annotations: [
                { type: 'word_info', text: 'Falta', start_offset: '0.0s', end_offset: '0.5s', speaker: '', start_index: 0, end_index: 5 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter lançado erro');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('MISSING_SPEAKER');
    }
  });

  // Erros do SDK
  it('should wrap upload errors in GeminiTranscriptionError with code FILES_UPLOAD_FAILED', async () => {
    mockUpload.mockRejectedValue(new Error('Network connection timeout on upload'));

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter lançado erro');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('FILES_UPLOAD_FAILED');
    }
  });

  it('should wrap interaction errors in GeminiTranscriptionError with code INTERACTION_FAILED', async () => {
    mockCreate.mockRejectedValue(new Error('Interaction quota exceeded'));

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
      expect.fail('Deveria ter lançado erro');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiTranscriptionError);
      expect((err as GeminiTranscriptionError).code).toBe('INTERACTION_FAILED');
    }
  });

  // Cleanup na Files API sempre executado em finally
  it('should always attempt files.delete in finally block even when interaction fails', async () => {
    mockCreate.mockRejectedValue(new Error('Fatal interaction error'));

    try {
      await adapter.transcribe({ audioBuffer: Buffer.from('test'), mimeType: 'audio/mp3' });
    } catch {
      // Expected rejection
    }

    expect(mockDelete).toHaveBeenCalledWith({
      name: mockUploadedFile.name,
    });
  });

  // Time offset support
  it('should adjust timestamps accurately when timeOffsetSeconds is valid', async () => {
    const fakeInteraction = {
      output_text: 'Segmento com offset',
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Segmento com offset',
              annotations: [
                { type: 'word_info', text: 'Segmento', start_offset: '1.0s', end_offset: '1.5s', speaker: 'spk_1', start_index: 0, end_index: 8 },
                { type: 'word_info', text: 'com', start_offset: '1.5s', end_offset: '1.8s', speaker: 'spk_1', start_index: 9, end_index: 12 },
                { type: 'word_info', text: 'offset', start_offset: '1.8s', end_offset: '2.5s', speaker: 'spk_1', start_index: 13, end_index: 19 },
              ],
            },
          ],
        },
      ],
    };

    mockCreate.mockResolvedValue(fakeInteraction);

    const result = await adapter.transcribe({
      audioBuffer: Buffer.from('test'),
      mimeType: 'audio/mp3',
      timeOffsetSeconds: 1500, // 25 minutes offset
    });

    const seg = result.segments[0];
    expect(seg.startTime).toBe(1501.0);
    expect(seg.endTime).toBe(1502.5);
    expect(seg.words?.[0].startTime).toBe(1501.0);
    expect(seg.words?.[0].endTime).toBe(1501.5);
  });

  // Type & Contract test: SpeechToTextPort conformance
  it('should satisfy SpeechToTextPort interface contract', async () => {
    const portInstance: SpeechToTextPort = adapter;
    expect(typeof portInstance.transcribe).toBe('function');
  });
});
