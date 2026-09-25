import { NextRequest, NextResponse } from 'next/server';
import {
  getTranscriptionRepository,
  getTranscriptionExecution,
  getTranscriptionLease,
} from '@/infrastructure/adapters';
import { ProcessTranscriptionTaskSchema } from '@/domain/validation/transcription-schemas';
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

  const parseResult = ProcessTranscriptionTaskSchema.safeParse(body);
  if (!parseResult.success) {
    const details: Record<string, string[]> = {};
    for (const issue of parseResult.error.issues) {
      const path = issue.path.join('.');
      details[path] = details[path] || [];
      details[path].push(issue.message);
    }
    logStructured({
      severity: 'WARNING',
      message: 'Validação do payload da task falhou em /tasks/transcribe',
      details,
      latencyMs: Date.now() - startTime,
    });
    return NextResponse.json(
      {
        success: false,
        status: 'failed',
        terminal: true,
        error: { code: 'VALIDATION_ERROR', message: 'Payload da tarefa inválido.', details },
      },
      { status: 200 }
    );
  }

  const { transcriptionId, userId } = parseResult.data;

  try {
    const repository = getTranscriptionRepository();
    const execution = getTranscriptionExecution();
    const leasePort = getTranscriptionLease();

    // 1. Carregar e validar job para consistência / autenticação de ownership
    const job = await repository.findById(transcriptionId);
    if (!job) {
      logStructured({
        severity: 'WARNING',
        message: `Job ${transcriptionId} não encontrado no repositório`,
        transcriptionId,
        latencyMs: Date.now() - startTime,
      });
      return NextResponse.json(
        {
          success: false,
          transcriptionId,
          status: 'failed',
          terminal: true,
          error: { code: 'NOT_FOUND', message: `Job ${transcriptionId} não encontrado.` },
        },
        { status: 200 }
      );
    }

    if (job.userId !== userId) {
      logStructured({
        severity: 'WARNING',
        message: `Acesso negado: userId divergente para o job ${transcriptionId}`,
        transcriptionId,
        userId,
        ownerId: job.userId,
        latencyMs: Date.now() - startTime,
      });
      return NextResponse.json(
        {
          success: false,
          transcriptionId,
          status: 'failed',
          terminal: true,
          error: { code: 'FORBIDDEN', message: 'Acesso negado: userId não corresponde ao proprietário.' },
        },
        { status: 200 }
      );
    }

    // 2. Idempotência: se já completed, ACK 200 sem disparar Job
    if (job.status === 'completed') {
      logStructured({
        severity: 'INFO',
        message: 'Tarefa de transcrição já concluída anteriormente (idempotente - disparo cancelado)',
        transcriptionId,
        status: 'completed',
        idempotent: true,
        latencyMs: Date.now() - startTime,
      });
      return NextResponse.json(
        {
          success: true,
          transcriptionId,
          status: 'completed',
          idempotent: true,
          message: 'Tarefa já concluída anteriormente.',
        },
        { status: 200 }
      );
    }

    // 3. Idempotência: se já em processamento com lease ativo, descartar duplicata sem disparar novo Job
    if (job.status === 'processing') {
      const activeLease = await leasePort.getLease(transcriptionId);
      if (activeLease && activeLease.expiresAt.getTime() > Date.now()) {
        logStructured({
          severity: 'INFO',
          message: 'Tarefa já em processamento ativo com lease válido (duplicata descartada)',
          transcriptionId,
          status: 'processing',
          idempotent: true,
          latencyMs: Date.now() - startTime,
        });
        return NextResponse.json(
          {
            success: true,
            transcriptionId,
            status: 'processing',
            idempotent: true,
            message: 'Tarefa já em processamento ativo (duplicata descartada).',
          },
          { status: 200 }
        );
      }
    }

    // 4. Disparar Cloud Run Job via TranscriptionExecutionPort
    const started = await execution.start({ transcriptionId, userId });

    const latencyMs = Date.now() - startTime;
    logStructured({
      severity: 'INFO',
      message: 'Cloud Run Job disparado com sucesso pelo endpoint /tasks/transcribe',
      transcriptionId,
      executionName: started.executionName,
      latencyMs,
    });

    return NextResponse.json(
      {
        success: true,
        transcriptionId,
        status: 'dispatched',
        idempotent: false,
        executionName: started.executionName,
        message: 'Processamento assíncrono disparado com sucesso no Cloud Run Job.',
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const latencyMs = Date.now() - startTime;
    const classification = classifyError(error);

    if (classification.category === 'terminal') {
      logStructured({
        severity: 'WARNING',
        message: `Falha terminal ao processar task no dispatcher: ${classification.message}`,
        transcriptionId,
        error: { code: classification.code, message: classification.message },
        latencyMs,
      });

      return NextResponse.json(
        {
          success: false,
          transcriptionId,
          status: 'failed',
          terminal: true,
          error: { code: classification.code, message: classification.message },
        },
        { status: 200 }
      );
    }

    logStructured({
      severity: 'ERROR',
      message: `Erro transitório ao disparar Cloud Run Job (permitindo retry do Cloud Tasks): ${classification.message}`,
      transcriptionId,
      error: { code: classification.code, message: classification.message },
      latencyMs,
    });

    const statusCode =
      classification.httpStatus && classification.httpStatus >= 400
        ? classification.httpStatus
        : 500;

    return NextResponse.json(
      {
        success: false,
        transcriptionId,
        error: classification.message,
        retryable: true,
      },
      { status: statusCode }
    );
  }
}
