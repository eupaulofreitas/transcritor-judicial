import { NextRequest, NextResponse } from 'next/server';
import {
  getTranscriptionRepository,
  getAudioStorage,
} from '@/infrastructure/adapters';
import { ProcessTranscriptionTaskUseCase } from '@/application/use-cases/process-transcription-task.use-case';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  InvalidStateTransitionError,
} from '@/domain/errors/domain-errors';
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
      { error: 'Corpo da requisição deve ser um JSON válido.', code: 'INVALID_JSON' },
      { status: 400 }
    );
  }

  try {
    const repository = getTranscriptionRepository();
    const audioStorage = getAudioStorage();

    const useCase = new ProcessTranscriptionTaskUseCase(repository, audioStorage);
    const result = await useCase.execute(body as unknown as Parameters<typeof useCase.execute>[0]);

    const latencyMs = Date.now() - startTime;
    logStructured({
      severity: 'INFO',
      message: result.idempotent
        ? 'Task de transcrição recebida (idempotente - já em processamento)'
        : 'Task de transcrição acionada com sucesso (status: processing)',
      transcriptionId: result.transcriptionId,
      status: result.status,
      idempotent: result.idempotent,
      latencyMs,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const latencyMs = Date.now() - startTime;

    if (error instanceof ValidationError) {
      logStructured({
        severity: 'WARNING',
        message: `Validação falhou para a task: ${error.message}`,
        error: { name: error.name, code: error.code, message: error.message },
        latencyMs,
      });
      return NextResponse.json(
        { error: error.message, code: error.code, details: error.details },
        { status: 400 }
      );
    }

    if (error instanceof NotFoundError) {
      logStructured({
        severity: 'WARNING',
        message: `Recurso não encontrado na task: ${error.entityName} (${error.entityId})`,
        error: { name: error.name, code: error.code, message: error.message },
        latencyMs,
      });
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          entityName: error.entityName,
          entityId: error.entityId,
        },
        { status: 404 }
      );
    }

    if (error instanceof ForbiddenError) {
      logStructured({
        severity: 'WARNING',
        message: `Acesso negado na task: ${error.message}`,
        error: { name: error.name, code: error.code, message: error.message },
        latencyMs,
      });
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 403 }
      );
    }

    if (error instanceof InvalidStateTransitionError) {
      logStructured({
        severity: 'WARNING',
        message: `Transição de estado inválida na task: ${error.message}`,
        error: { name: error.name, code: error.code, message: error.message },
        latencyMs,
      });
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          fromStatus: error.fromStatus,
          toStatus: error.toStatus,
        },
        { status: 409 }
      );
    }

    logStructured({
      severity: 'ERROR',
      message: 'Erro interno não tratado ao processar task de transcrição',
      error: {
        name: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : String(error),
      },
      latencyMs,
    });

    return NextResponse.json(
      { error: 'Erro interno ao processar tarefa de transcrição.', code: 'INTERNAL_SERVER_ERROR' },
      { status: 500 }
    );
  }
}
