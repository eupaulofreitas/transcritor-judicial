import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import {
  UpdateSpeakerDisplayNameInput,
  UpdateSpeakerDisplayNameSchema,
} from '@/domain/validation/transcription-schemas';
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '@/domain/errors/domain-errors';

export class UpdateSpeakerDisplayNameUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(
    userId: string,
    jobId: string,
    input: UpdateSpeakerDisplayNameInput
  ): Promise<TranscriptionJobProps> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const parseResult = UpdateSpeakerDisplayNameSchema.safeParse(input);
    if (!parseResult.success) {
      const details: Record<string, string[]> = {};
      for (const issue of parseResult.error.issues) {
        const path = issue.path.join('.');
        details[path] = details[path] || [];
        details[path].push(issue.message);
      }
      throw new ValidationError('Nome de exibição do falante inválido.', details);
    }

    const job = await this.repository.findById(jobId);
    if (!job) {
      throw new NotFoundError('TranscriptionJob', jobId);
    }

    if (job.userId !== userId) {
      throw new ForbiddenError('Acesso negado: você não tem permissão para alterar este recurso.');
    }

    job.updateSpeaker({
      speakerId: parseResult.data.speakerId,
      displayName: parseResult.data.displayName,
      role: parseResult.data.role,
      notes: parseResult.data.notes,
      updatedBy: userId,
    });

    await this.repository.save(job);
    return job.toJSON();
  }
}

