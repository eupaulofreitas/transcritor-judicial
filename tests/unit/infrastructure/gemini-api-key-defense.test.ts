import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as genaiModule from '@google/genai';
import { GeminiSpeechToTextAdapter } from '@/infrastructure/ai/gemini-speech-to-text.adapter';
import * as loggerModule from '@/infrastructure/logging/logger';

vi.mock('@google/genai', () => {
  const MockGoogleGenAI = vi.fn().mockImplementation(function (config) {
    return {
      _mockConfig: config,
      files: {
        upload: vi.fn().mockResolvedValue({ uri: 'https://test/file', name: 'files/test' }),
        delete: vi.fn().mockResolvedValue({}),
      },
      interactions: {
        create: vi.fn().mockResolvedValue({
          output_text: 'teste',
          steps: [],
        }),
      },
    };
  });
  return { GoogleGenAI: MockGoogleGenAI };
});

describe('Gemini API Key Defense and Sanitization', () => {
  const originalEnv = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    process.env.GEMINI_API_KEY = originalEnv;
  });

  it('1. chave normal permanece inalterada', () => {
    const normalKey = 'AIzaSyNormalTestKey12345678901234567890';
    new GeminiSpeechToTextAdapter({ apiKey: normalKey });

    expect(genaiModule.GoogleGenAI).toHaveBeenCalledWith({
      apiKey: normalKey,
    });
  });

  it('2. BOM inicial (\uFEFF) é removido', () => {
    const rawKeyWithBom = '\uFEFFAIzaSyBomTestKey12345678901234567890';
    new GeminiSpeechToTextAdapter({ apiKey: rawKeyWithBom });

    expect(genaiModule.GoogleGenAI).toHaveBeenCalledWith({
      apiKey: 'AIzaSyBomTestKey12345678901234567890',
    });
  });

  it('3. whitespace externo (espaços, newlines, tabs) é removido juntamente com BOM', () => {
    const rawKeyMessy = '  \n\t\uFEFFAIzaSyMessyTestKey12345678901234567890 \r\n  ';
    new GeminiSpeechToTextAdapter({ apiKey: rawKeyMessy });

    expect(genaiModule.GoogleGenAI).toHaveBeenCalledWith({
      apiKey: 'AIzaSyMessyTestKey12345678901234567890',
    });
  });

  it('4. chave vazia ou contendo apenas BOM/whitespace é tratada como ausente ({})', () => {
    new GeminiSpeechToTextAdapter({ apiKey: '' });
    expect(genaiModule.GoogleGenAI).toHaveBeenLastCalledWith({});

    new GeminiSpeechToTextAdapter({ apiKey: '   \n\t  ' });
    expect(genaiModule.GoogleGenAI).toHaveBeenLastCalledWith({});

    new GeminiSpeechToTextAdapter({ apiKey: '\uFEFF   ' });
    expect(genaiModule.GoogleGenAI).toHaveBeenLastCalledWith({});
  });

  it('5. process.env.GEMINI_API_KEY com BOM e whitespace é sanitizado ao inicializar sem config.apiKey', () => {
    process.env.GEMINI_API_KEY = '\uFEFFAIzaSyEnvKeyWithBom12345678901234567890 \n';
    new GeminiSpeechToTextAdapter();

    expect(genaiModule.GoogleGenAI).toHaveBeenCalledWith({
      apiKey: 'AIzaSyEnvKeyWithBom12345678901234567890',
    });
  });

  it('6. valor da chave nunca aparece em logs estruturados em caso de falha', async () => {
    const secretKey = 'AIzaSySuperSecretKey123456789012345678';
    process.env.GEMINI_API_KEY = secretKey;

    const logSpy = vi.spyOn(loggerModule, 'logStructured');

    // Simulate files.upload rejecting with an error referencing the key
    const mockUpload = vi.fn().mockRejectedValue(
      new Error(`Request to https://generativelanguage.googleapis.com/upload/v1beta/files?key=${secretKey} failed with status 400`)
    );

    const client = {
      files: {
        upload: mockUpload,
        delete: vi.fn().mockResolvedValue({}),
      },
      interactions: {
        create: vi.fn(),
      },
    };

    const adapter = new GeminiSpeechToTextAdapter(client);

    await expect(
      adapter.transcribe({
        audioBuffer: Buffer.from('test-audio'),
        mimeType: 'audio/flac',
      })
    ).rejects.toThrow();

    // Verify all logged structured calls do NOT contain the raw secret key
    for (const call of logSpy.mock.calls) {
      const payloadString = JSON.stringify(call[0]);
      expect(payloadString).not.toContain(secretKey);
    }
  });
});
