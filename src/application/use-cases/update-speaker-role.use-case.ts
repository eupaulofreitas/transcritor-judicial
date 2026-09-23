import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import {
  UpdateSpeakerMappingInput,
  UpdateSpeakerMappingSchema,
} from '@/domain/validation/transcription-schemas';
import { NotFoundError, ValidationError } from '@/domain/errors/domain-errors';

export class UpdateSpeakerRoleUseCase {
  constructor(private readonly repository: TranscriptionRepositoryPort) {}

  public async execute(
    jobId: string,
    input: UpdateSpeakerMappingInput
  ): Promise<TranscriptionJobProps> {
    const parseResult = UpdateSpeakerMappingSchema.safeParse(input);
    if (!parseResult.success) {
      const details: Record<string, string[]> = {};
      for (const issue of parseResult.error.issues) {
        const path = issue.path.join('.');
        details[path] = details[path] || [];
        details[path].push(issue.message);
      }
      throw new ValidationError('Mapeamento de orador inválido.', details);
    }

    const job = await this.repository.findById(jobId);
    if (!job) {
      throw new NotFoundError('TranscriptionJob', jobId);
    }

    job.updateSpeakerRole(
      parseResult.data.speakerTag,
      parseResult.data.assignedRole,
      parseResult.data.assignedName
    );

    await this.repository.save(job);
    return job.toJSON();
  }
}
