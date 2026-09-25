import { NextRequest, NextResponse } from 'next/server';
import {
  getTranscriptionRepository,
  getAudioStorage,
  getMediaPreparation,
  getMediaChunking,
  getSpeechToText,
} from '@/infrastructure/adapters';
import { ProcessTranscriptionTaskUseCase } from '@/application/use-cases/process-transcription-task.use-case';
import { classifyError } from '@/domain/errors/error-classification';
import { logStructured } from '@/infrastructure/logging/logger';

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    logStructured({
      severity: 'WARNING',
      message: 'Payload JSON inválido ou malformado recebido em /tasks/transcribe',
      latencyMs: Date.now() - startTime,
    });
    return NextResponse.json(
      {
        success: false,
        status: 'failed',
        terminal: true,
        error: { code: 'INVALID_JSON', message: 'Corpo da requisição deve ser um JSON válido.' },
      },
      { status: 200 }
    );
  }

  try {
    const repository = getTranscriptionRepository();
    const audioStorage = getAudioStorage();
    const mediaPreparation = getMediaPreparation();
    const mediaChunking = getMediaChunking();
    const speechToText = getSpeechToText();

    const useCase = new ProcessTranscriptionTaskUseCase(
      repository,
      audioStorage,
      mediaPreparation,
      mediaChunking,
      speechToText
    );
    const result = await useCase.execute(body as unknown as Parameters<typeof useCase.execute>[0]);

    const latencyMs = Date.now() - startTime;
    logStructured({
      severity: 'INFO',
      message: result.idempotent
        ? 'Task de transcrição recebida (idempotente - já em processamento ou concluída)'
        : result.terminal
        ? 'Task de transcrição finalizada com erro terminal (status: failed)'
        : 'Task de transcrição processada com sucesso (status: completed)',
      transcriptionId: result.transcriptionId,
      status: result.status,
      idempotent: result.idempotent,
      latencyMs,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const latencyMs = Date.now() - startTime;
    const classification = classifyError(error);

    if (classification.category === 'terminal') {
      logStructured({
        severity: 'WARNING',
        message: `Task de transcrição finalizada com erro terminal: ${classification.message}`,
        error: { code: classification.code, message: classification.message },
        latencyMs,
      });

      return NextResponse.json(
        {
          success: false,
          status: 'failed',
          terminal: true,
          error: { code: classification.code, message: classification.message },
        },
        { status: 200 }
      );
    }

    logStructured({
      severity: 'ERROR',
      message: `Erro transitório no processamento da task (aguardando retry): ${classification.message}`,
      error: { code: classification.code, message: classification.message },
      latencyMs,
    });

    return NextResponse.json(
      {
        success: false,
        error: classification.message,
        code: classification.code,
        retryable: true,
      },
      { status: classification.httpStatus || 500 }
    );
  }
}
