import { NextRequest, NextResponse } from 'next/server';
import { getTranscriptionRepository, getAudioStorage } from '@/infrastructure/adapters';
import { GetTranscriptionJobUseCase } from '@/application/use-cases/get-transcription-job.use-case';
import { UpdateSpeakerDisplayNameUseCase } from '@/application/use-cases/update-speaker-display-name.use-case';
import { DeleteTranscriptionJobUseCase } from '@/application/use-cases/delete-transcription-job.use-case';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/domain/errors/domain-errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const authUser = await authenticateRequest(request);
    const { id } = await context.params;

    const repository = getTranscriptionRepository();
    const useCase = new GetTranscriptionJobUseCase(repository);
    const job = await useCase.execute(authUser.uid, id);

    return NextResponse.json(job, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error('Error in GET /api/transcriptions/[id]:', error);
    return NextResponse.json(
      { error: 'Erro interno ao consultar transcrição.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const authUser = await authenticateRequest(request, { checkRevoked: true });
    const { id } = await context.params;
    const body = await request.json();

    const repository = getTranscriptionRepository();
    const useCase = new UpdateSpeakerDisplayNameUseCase(repository);
    const updated = await useCase.execute(authUser.uid, id, body);

    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: 400 }
      );
    }
    console.error('Error in PATCH /api/transcriptions/[id]:', error);
    return NextResponse.json(
      { error: 'Erro interno ao atualizar mapeamento de orador.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const authUser = await authenticateRequest(request, { checkRevoked: true });
    const { id } = await context.params;

    const repository = getTranscriptionRepository();
    const audioStorage = getAudioStorage();
    const useCase = new DeleteTranscriptionJobUseCase(repository, audioStorage);
    const result = await useCase.execute(authUser.uid, id);

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error('Error in DELETE /api/transcriptions/[id]:', error);
    return NextResponse.json(
      { error: 'Erro interno ao excluir transcrição.' },
      { status: 500 }
    );
  }
}

