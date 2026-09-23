import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { TranscriptionStatus, TranscriptionType } from '@/domain/enums/transcription-enums';

export interface TranscriptionFilter {
  userId?: string;
  status?: TranscriptionStatus;
  type?: TranscriptionType;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface TranscriptionRepositoryPort {
  save(job: TranscriptionJob): Promise<void>;
  findById(id: string): Promise<TranscriptionJob | null>;
  findAll(filter?: TranscriptionFilter): Promise<{ items: TranscriptionJob[]; total: number }>;
  delete(id: string): Promise<void>;
}
