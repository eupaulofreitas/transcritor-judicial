import { NextRequest, NextResponse } from 'next/server';
import {
  defaultTranscriptionRepository,
} from '@/infrastructure/repositories/in-memory-transcription.repository';
import { seedInitialTranscriptions } from '@/infrastructure/repositories/seed-data';
import { CreateTranscriptionJobUseCase } from '@/application/use-cases/create-transcription-job.use-case';
import { ListTranscriptionJobsUseCase } from '@/application/use-cases/list-transcription-jobs.use-case';
import { ValidationError } from '@/domain/errors/domain-errors';
import { TranscriptionStatus, TranscriptionType } from '@/domain/enums/transcription-enums';

export async function GET(request: NextRequest) {
  try {
    await seedInitialTranscriptions(defaultTranscriptionRepository);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') as TranscriptionStatus | null;
    const type = searchParams.get('type') as TranscriptionType | null;
    const search = searchParams.get('search') ?? undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 20;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : 0;

    const useCase = new ListTranscriptionJobsUseCase(defaultTranscriptionRepository);
    const result = await useCase.execute({
      status: status || undefined,
      type: type || undefined,
      search,
      limit,
      offset,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error('Error in GET /api/transcriptions:', error);
    return NextResponse.json(
      { error: 'Erro interno ao listar transcrições.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const useCase = new CreateTranscriptionJobUseCase(defaultTranscriptionRepository);
    const created = await useCase.execute(body);

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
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
