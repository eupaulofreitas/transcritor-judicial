import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  TranscriptionFilter,
  TranscriptionRepositoryPort,
} from '@/application/ports/transcription-repository.port';

export interface ListTranscriptionJobsOutput {
  items: TranscriptionJobProps[];
  total: number;
}

export class ListTranscriptionJobsUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(filter?: TranscriptionFilter): Promise<ListTranscriptionJobsOutput> {
    const { items, total } = await this.repository.findAll(filter);
    return {
      items: items.map(job => job.toJSON()),
      total,
    };
  }
}
