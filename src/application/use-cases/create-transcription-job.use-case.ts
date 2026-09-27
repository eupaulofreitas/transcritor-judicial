import { randomUUID } from 'crypto';
import { TranscriptionJob, TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import {
  CreateTranscriptionJobInput,
  CreateTranscriptionJobSchema,
} from '@/domain/validation/transcription-schemas';
import { ValidationError, UnauthorizedError } from '@/domain/errors/domain-errors';

export class CreateTranscriptionJobUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(userId: string, input: CreateTranscriptionJobInput): Promise<TranscriptionJobProps> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const parseResult = CreateTranscriptionJobSchema.safeParse(input);
    if (!parseResult.success) {
      const details: Record<string, string[]> = {};
      for (const issue of parseResult.error.issues) {
        const path = issue.path.join('.');
        details[path] = details[path] || [];
        details[path].push(issue.message);
      }
      throw new ValidationError('Dados inválidos para criação do trabalho de transcrição.', details);
    }

    const validData = parseResult.data;
    const now = new Date();

    const job = new TranscriptionJob({
      id: randomUUID(),
      userId,
      title: validData.title,
      type: validData.type,
      status: 'pending',
      caseReference: validData.caseReference ?? null,
      context: validData.context ?? null,
      eventDate: validData.eventDate ?? null,
      audioMetadata: null,
      diarizationConfig: validData.diarizationConfig,
      result: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });

    await this.repository.save(job);
    return job.toJSON();
  }
}
