import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import { ForbiddenError, UnauthorizedError } from '@/domain/errors/domain-errors';

export interface DeleteTranscriptionJobResult {
  transcriptionId: string;
  status: 'deleted' | 'cancellation_requested' | 'cancelled';
  message: string;
}

export class DeleteTranscriptionJobUseCase {
  constructor(
    private readonly repository: TranscriptionRepositoryPort,
    private readonly audioStorage: AudioStoragePort
  ) {}

  public async execute(
    userId: string,
    transcriptionId: string
  ): Promise<DeleteTranscriptionJobResult> {
    if (!userId || !userId.trim()) {
      throw new UnauthorizedError('Usuário não autenticado.');
    }

    const job = await this.repository.findById(transcriptionId);
    if (!job) {
      // Idempotent: already deleted
      return {
        transcriptionId,
        status: 'deleted',
        message: 'Sessão já inexistente ou já excluída.',
      };
    }

    // Strict multi-tenant verification
    if (job.userId !== userId) {
      throw new ForbiddenError('Acesso negado: você não tem permissão para excluir esta sessão.');
    }

    const isTerminal =
      job.status === 'completed' ||
      job.status === 'failed' ||
      job.status === 'cancelled';

    if (isTerminal) {
      // Clean up storage media if present
      if (job.audioMetadata?.storageUri) {
        try {
          await this.audioStorage.deleteAudio(job.audioMetadata.storageUri);
        } catch (storageErr) {
          console.warn(`Falha não impeditiva ao remover áudio no Storage para ${transcriptionId}:`, storageErr);
        }
      }

      // Clean up database document, subcollections, and lease
      await this.repository.delete(transcriptionId);

      return {
        transcriptionId,
        status: 'deleted',
        message: 'Sessão de transcrição excluída com sucesso.',
      };
    }

    // Active session (uploaded, queued, processing):
    // Enter safe cooperative cancellation
    job.requestCancellation(true);
    await this.repository.save(job);

    const isCancelled = (job.status as string) === 'cancelled';
    return {
      transcriptionId,
      status: isCancelled ? 'cancelled' : 'cancellation_requested',
      message: 'Cancelamento seguro solicitado. A sessão será encerrada e limpa.',
    };
  }
}

