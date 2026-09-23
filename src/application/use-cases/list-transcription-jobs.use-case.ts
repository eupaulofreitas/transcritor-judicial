import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  TranscriptionFilter,
  TranscriptionRepositoryPort,
} from '@/application/ports/transcription-repository.port';
import { UnauthorizedError } from '@/domain/errors/domain-errors';

export interface ListTranscriptionJobsOutput {
  items: TranscriptionJobProps[];
  total: number;
}

export class ListTranscriptionJobsUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(
    userId: string,
    filter?: Omit<TranscriptionFilter, 'userId'>
  ): Promise<ListTranscriptionJobsOutput> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const { items, total } = await this.repository.findAll({
      ...filter,
      userId,
    });

    return {
      items: items.map(job => job.toJSON()),
      total,
    };
  }
}
