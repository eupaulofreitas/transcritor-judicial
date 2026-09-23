import { NextRequest, NextResponse } from 'next/server';
import {
  defaultTranscriptionRepository,
} from '@/infrastructure/repositories/in-memory-transcription.repository';
import { GetTranscriptionJobUseCase } from '@/application/use-cases/get-transcription-job.use-case';
import { UpdateSpeakerDisplayNameUseCase } from '@/application/use-cases/update-speaker-display-name.use-case';
import { NotFoundError, ValidationError } from '@/domain/errors/domain-errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(
  _request: NextRequest,
  context: RouteContext
) {
  try {
    const { id } = await context.params;
    const useCase = new GetTranscriptionJobUseCase(defaultTranscriptionRepository);
    const job = await useCase.execute(id);

    return NextResponse.json(job, { status: 200 });
  } catch (error) {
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
    const { id } = await context.params;
    const body = await request.json();
    const useCase = new UpdateSpeakerDisplayNameUseCase(defaultTranscriptionRepository);
    const updated = await useCase.execute(id, body);

    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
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
