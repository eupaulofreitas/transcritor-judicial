import { NextRequest, NextResponse } from 'next/server';
import { getTranscriptionRepository, getAudioStorage } from '@/infrastructure/adapters';
import { RequestUploadUrlUseCase } from '@/application/use-cases/request-upload-url.use-case';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import { UnauthorizedError, ValidationError } from '@/domain/errors/domain-errors';

export async function POST(request: NextRequest) {
  try {
    const authUser = await authenticateRequest(request);
    const body = await request.json();
    const origin = request.headers.get('origin') ?? undefined;

    const repository = getTranscriptionRepository();
    const audioStorage = getAudioStorage();

    const useCase = new RequestUploadUrlUseCase(repository, audioStorage);
    const result = await useCase.execute(authUser.uid, body, { origin });

    return NextResponse.json(result, { status: 200 });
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
    console.error('Error in POST /api/transcriptions/upload/request:', error);
    return NextResponse.json(
      { error: 'Erro interno ao gerar autorização de upload.' },
      { status: 500 }
    );
  }
}
