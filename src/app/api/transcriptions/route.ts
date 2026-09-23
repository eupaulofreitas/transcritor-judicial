import { NextRequest, NextResponse } from 'next/server';
import { getTranscriptionRepository } from '@/infrastructure/adapters';
import { seedInitialTranscriptions } from '@/infrastructure/repositories/seed-data';
import { CreateTranscriptionJobUseCase } from '@/application/use-cases/create-transcription-job.use-case';
import { ListTranscriptionJobsUseCase } from '@/application/use-cases/list-transcription-jobs.use-case';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import { UnauthorizedError, ValidationError } from '@/domain/errors/domain-errors';
import { TranscriptionStatus, TranscriptionType } from '@/domain/enums/transcription-enums';

export async function GET(request: NextRequest) {
  try {
    const authUser = await authenticateRequest(request);
    const repository = getTranscriptionRepository();

    // In non-production, seed initial demo transcriptions for the user if repository is empty
    if (process.env.NODE_ENV !== 'production') {
      await seedInitialTranscriptions(repository, authUser.uid);
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') as TranscriptionStatus | null;
    const type = searchParams.get('type') as TranscriptionType | null;
    const search = searchParams.get('search') ?? undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 20;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : 0;

    const useCase = new ListTranscriptionJobsUseCase(repository);
    const result = await useCase.execute(authUser.uid, {
      status: status || undefined,
      type: type || undefined,
      search,
      limit,
      offset,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    console.error('Error in GET /api/transcriptions:', error);
    return NextResponse.json(
      { error: 'Erro interno ao listar transcrições.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await authenticateRequest(request);
    const body = await request.json();

    const repository = getTranscriptionRepository();
    const useCase = new CreateTranscriptionJobUseCase(repository);
    const created = await useCase.execute(authUser.uid, body);

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: 400 }
      );
    }
    console.error('Error in POST /api/transcriptions:', error);
    return NextResponse.json(
      { error: 'Erro interno ao criar sessão de transcrição.' },
      { status: 500 }
    );
  }
}
