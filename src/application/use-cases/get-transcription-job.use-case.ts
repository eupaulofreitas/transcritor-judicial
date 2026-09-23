import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { NotFoundError } from '@/domain/errors/domain-errors';

export class GetTranscriptionJobUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(id: string): Promise<TranscriptionJobProps> {
    const job = await this.repository.findById(id);
    if (!job) {
      throw new NotFoundError('TranscriptionJob', id);
    }
    return job.toJSON();
  }
}
