import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DeleteTranscriptionJobUseCase } from '@/application/use-cases/delete-transcription-job.use-case';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import { ForbiddenError, UnauthorizedError } from '@/domain/errors/domain-errors';

describe('DeleteTranscriptionJobUseCase', () => {
  let repository: InMemoryTranscriptionRepository;
  let mockAudioStorage: AudioStoragePort;
  let useCase: DeleteTranscriptionJobUseCase;

  beforeEach(() => {
    repository = new InMemoryTranscriptionRepository();
    mockAudioStorage = {
      createResumableUploadSession: vi.fn(),
      verifyUploadedObject: vi.fn(),
      getAudioMetadata: vi.fn(),
      deleteAudio: vi.fn().mockResolvedValue(undefined),
      downloadToFile: vi.fn(),
    };
    useCase = new DeleteTranscriptionJobUseCase(repository, mockAudioStorage);
  });

  it('exclui sessão concluída (terminal) limpando storage e repositório', async () => {
    const job = new TranscriptionJob({
      id: 'job-term-1',
      userId: 'user-1',
      title: 'Audiência Concluída',
      type: 'hearing',
      status: 'completed',
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 6,
      },
      audioMetadata: {
        fileName: 'audio.mp3',
        durationSeconds: 120,
        mimeType: 'audio/mpeg',
        fileSizeBytes: 1024,
        storageUri: 'gs://bucket/users/user-1/audio.mp3',
        channels: 1,
        sampleRateHertz: 16000,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await repository.save(job);

    const result = await useCase.execute('user-1', 'job-term-1');
    expect(result.status).toBe('deleted');
    expect(mockAudioStorage.deleteAudio).toHaveBeenCalledWith('gs://bucket/users/user-1/audio.mp3');
    expect(await repository.findById('job-term-1')).toBeNull();
  });

  it('solicita cancelamento cooperativo para sessão em processamento ativo', async () => {
    const job = new TranscriptionJob({
      id: 'job-active-1',
      userId: 'user-1',
      title: 'Audiência em Processamento',
      type: 'hearing',
      status: 'processing',
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 6,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await repository.save(job);

    const result = await useCase.execute('user-1', 'job-active-1');
    expect(result.status).toBe('cancelled');
    const fresh = await repository.findById('job-active-1');
    expect(fresh?.status).toBe('cancelled');
    expect(fresh?.cancellationRequested).toBe(true);
    expect(fresh?.deletionRequested).toBe(true);
    expect(fresh?.cancelledAt).toBeInstanceOf(Date);
  });

  it('bloqueia exclusão de sessão pertencente a outro usuário (multi-tenant)', async () => {
    const job = new TranscriptionJob({
      id: 'job-other-user',
      userId: 'user-owner',
      title: 'Audiência Privada',
      type: 'hearing',
      status: 'completed',
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 6,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await repository.save(job);

    await expect(useCase.execute('user-attacker', 'job-other-user')).rejects.toThrow(
      ForbiddenError
    );
  });

  it('rejeita chamada sem autenticação', async () => {
    await expect(useCase.execute('', 'job-1')).rejects.toThrow(UnauthorizedError);
  });

  it('é idempotente ao tentar excluir sessão já inexistente', async () => {
    const result = await useCase.execute('user-1', 'job-nao-existe');
    expect(result.status).toBe('deleted');
  });
});
