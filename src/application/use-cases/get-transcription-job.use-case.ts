import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/domain/errors/domain-errors';

export class GetTranscriptionJobUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(userId: string, id: string): Promise<TranscriptionJobProps> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const job = await this.repository.findById(id);
    if (!job) {
      throw new NotFoundError('TranscriptionJob', id);
    }

    if (job.userId !== userId) {
      throw new ForbiddenError('Acesso negado: este trabalho de transcrição pertence a outro usuário.');
    }

    return job.toJSON();
  }
}
