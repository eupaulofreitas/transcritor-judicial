import { NextRequest, NextResponse } from 'next/server';
import {
  getTranscriptionRepository,
  getAudioStorage,
  getJobQueue,
} from '@/infrastructure/adapters';
import { ConfirmUploadUseCase } from '@/application/use-cases/confirm-upload.use-case';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/domain/errors/domain-errors';

export async function POST(request: NextRequest) {
  try {
    const authUser = await authenticateRequest(request);
    const body = await request.json();

    const repository = getTranscriptionRepository();
    const audioStorage = getAudioStorage();
    const jobQueue = getJobQueue();

    const useCase = new ConfirmUploadUseCase(repository, audioStorage, jobQueue);
    const updated = await useCase.execute(authUser.uid, body);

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
    console.error('Error in POST /api/transcriptions/upload/confirm:', error);
    return NextResponse.json(
      { error: 'Erro interno ao confirmar upload de mídia.' },
      { status: 500 }
    );
  }
}
