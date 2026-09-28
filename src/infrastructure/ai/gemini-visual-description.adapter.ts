import { GoogleGenAI } from '@google/genai';
import {
  VisualDescriptionPort,
  DescribeVideoParams,
} from '@/application/ports/visual-description.port';
import { VisualEvent } from '@/domain/entities/transcription-job';
import { logStructured } from '@/infrastructure/logging/logger';

export interface GeminiMultimodalClientLike {
  files: {
    upload(params: {
      file: string | Blob;
      config?: { mimeType?: string; displayName?: string };
    }): Promise<{ name?: string; uri?: string; mimeType?: string; state?: { name?: string } }>;
    get?(params: { name: string }): Promise<{ name?: string; state?: { name?: string } }>;
    delete(params: { name: string }): Promise<unknown>;
  };
  models: {
    generateContent(params: {
      model: string;
      contents: Array<unknown>;
      config?: {
        systemInstruction?: string;
        responseMimeType?: string;
        responseSchema?: unknown;
        temperature?: number;
      };
    }): Promise<{ text?: string | null }>;
  };
}

export interface GeminiVisualDescriptionConfig {
  client?: GeminiMultimodalClientLike;
  apiKey?: string;
  model?: string;
}

const VISUAL_DESCRIPTION_SYSTEM_INSTRUCTION = `Você é um assistente técnico especializado na descrição visual objetiva de gravações de audiências e atos processuais jurídicos.
Sua missão é descrever rigorosamente eventos visuais observáveis cronologicamente.

Diretrizes obrigatórias de conformidade:
1. Limite-se a FATOS VISUALMENTE OBSERVÁVEIS (ex: pessoa se levanta, documento é exibido à câmera, tela é compartilhada, participante gesticula documento, entrada ou saída do ambiente).
2. NÃO infira identidade pessoal (não declare nomes civis a menos que haja identificação visual explícita e inequívoca como crachá legível).
3. NÃO infira intenções, emoções subjetivas ou credibilidade de participantes.
4. NÃO emita conclusões ou juízos jurídicos de qualquer natureza.
5. NÃO invente nem deduza conteúdo de textos ilegíveis ou desfocados na tela. Se um documento for mostrado com texto parcialmente legível ou ilegível, descreva apenas "Exibição de documento com texto ilegível" e marque needsReview como true.
6. Havendo qualquer dúvida, corte visual súbito, baixa nitidez ou ambiguidade fática, defina needsReview=true.
7. Mantenha os eventos em ordem cronológica de início.`;

export class GeminiVisualDescriptionAdapter implements VisualDescriptionPort {
  private readonly client: GeminiMultimodalClientLike;
  public readonly model: string;

  constructor(clientOrConfig?: GeminiMultimodalClientLike | GeminiVisualDescriptionConfig | GoogleGenAI | string) {
    const defaultModel = process.env.GEMINI_VISUAL_MODEL || 'gemini-3.8-flash';

    if (typeof clientOrConfig === 'string') {
      this.model = defaultModel;
      const cleanKey = clientOrConfig.replace(/^\uFEFF/, '').trim();
      this.client = (new GoogleGenAI(cleanKey ? { apiKey: cleanKey } : {})) as unknown as GeminiMultimodalClientLike;
      return;
    }

    if (clientOrConfig && typeof clientOrConfig === 'object' && 'files' in clientOrConfig && 'models' in clientOrConfig) {
      this.client = clientOrConfig as GeminiMultimodalClientLike;
      this.model = defaultModel;
      return;
    }

    const config = (clientOrConfig as GeminiVisualDescriptionConfig) || {};
    this.model = config.model || defaultModel;

    if (config.client) {
      this.client = config.client;
    } else {
      const rawKey = config.apiKey || process.env.GEMINI_API_KEY;
      const apiKey = rawKey ? rawKey.replace(/^\uFEFF/, '').trim() : undefined;
      this.client = (new GoogleGenAI(apiKey ? { apiKey } : {})) as unknown as GeminiMultimodalClientLike;
    }
  }

  public async describeVideo(params: DescribeVideoParams): Promise<VisualEvent[]> {
    if (!params.localFilePath) {
      throw new Error('Caminho do arquivo de vídeo local é obrigatório para descrição visual.');
    }

    const mimeType = params.mimeType || 'video/mp4';
    let uploadedFileName: string | undefined;

    try {
      logStructured({
        severity: 'INFO',
        message: 'Iniciando upload de vídeo para Gemini Video Understanding',
        mimeType,
        model: this.model,
      });

      // 1. Upload video to Gemini Files API
      const fileUpload = await this.client.files.upload({
        file: params.localFilePath,
        config: {
          mimeType,
          displayName: 'video_visual_description',
        },
      });

      uploadedFileName = fileUpload.name;

      // 2. Poll file status if PROCESSING
      if (uploadedFileName && typeof this.client.files.get === 'function') {
        let attempts = 0;
        const maxAttempts = 30;
        let fileStatus = fileUpload.state?.name;

        while (fileStatus === 'PROCESSING' && attempts < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          attempts++;
          const check = await this.client.files.get({ name: uploadedFileName });
          fileStatus = check.state?.name;
          if (fileStatus === 'FAILED') {
            throw new Error('Processamento do vídeo na Gemini Files API falhou.');
          }
        }
      }

      // 3. Request structured visual description from Gemini
      const response = await this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            fileData: {
              fileUri: fileUpload.uri,
              mimeType,
            },
          },
          'Descreva os eventos visuais relevantes observados no vídeo em conformidade estrita com as instruções do sistema.',
        ],
        config: {
          systemInstruction: VISUAL_DESCRIPTION_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                startTimeSeconds: { type: 'NUMBER' },
                endTimeSeconds: { type: 'NUMBER' },
                description: { type: 'STRING' },
                visibleText: { type: 'STRING' },
                needsReview: { type: 'BOOLEAN' },
              },
              required: ['startTimeSeconds', 'endTimeSeconds', 'description', 'needsReview'],
            },
          },
          temperature: 0.1,
        },
      });

      const responseText = response.text?.trim() || '[]';
      let rawEvents: unknown;
      try {
        rawEvents = JSON.parse(responseText);
      } catch (parseErr) {
        logStructured({
          severity: 'ERROR',
          message: 'Falha ao analisar JSON de descrição visual do Gemini',
          rawResponse: responseText.substring(0, 500),
          error: parseErr instanceof Error ? { message: parseErr.message, stack: parseErr.stack } : { message: String(parseErr) },
        });
        return [];
      }

      if (!Array.isArray(rawEvents)) {
        return [];
      }

      const visualEvents: VisualEvent[] = rawEvents
        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
        .map((item) => {
          const start = typeof item.startTimeSeconds === 'number' ? Math.max(0, item.startTimeSeconds) : 0;
          const end = typeof item.endTimeSeconds === 'number' ? Math.max(start, item.endTimeSeconds) : start;
          const description = typeof item.description === 'string' ? item.description.trim() : '';
          const visibleText = typeof item.visibleText === 'string' && item.visibleText.trim() ? item.visibleText.trim() : undefined;
          const needsReview = Boolean(item.needsReview);

          return {
            startTimeSeconds: Math.round(start * 10) / 10,
            endTimeSeconds: Math.round(end * 10) / 10,
            description,
            visibleText,
            needsReview,
          };
        })
        .filter((e) => e.description.length > 0)
        .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds);

      logStructured({
        severity: 'INFO',
        message: 'Descrição visual Gemini concluída com sucesso',
        eventsCount: visualEvents.length,
      });

      return visualEvents;
    } catch (error: unknown) {
      logStructured({
        severity: 'ERROR',
        message: 'Falha ao gerar descrição visual com Gemini',
        error: error instanceof Error ? { message: error.message, stack: error.stack } : { message: String(error) },
      });
      throw error;
    } finally {
      // 4. Clean up uploaded video object from Gemini Files API
      if (uploadedFileName) {
        try {
          await this.client.files.delete({ name: uploadedFileName });
        } catch (delErr) {
          console.warn(`[GeminiVisualDescription] Falha não impeditiva ao remover arquivo ${uploadedFileName} na Files API:`, delErr);
        }
      }
    }
  }
}
