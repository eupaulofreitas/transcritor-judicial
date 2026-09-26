import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/transcriptions/[id]/media/route';
import { InMemoryTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { TranscriptionJob } from '@/domain/entities/transcription-job';
import * as adapters from '@/infrastructure/adapters';
import { Storage } from '@google-cloud/storage';
import { Readable } from 'node:stream';

vi.mock('@google-cloud/storage');
vi.mock('@/infrastructure/firebase/firebase-admin', () => ({
  getAdminAuth: () => ({
    verifyIdToken: vi.fn(async (token: string) => {
      if (token === 'valid-user-1-token') {
        return { uid: 'user-1' };
      }
      if (token === 'valid-user-2-token') {
        return { uid: 'user-2' };
      }
      throw new Error('Invalid token');
    }),
  }),
}));

describe('GET /api/transcriptions/[id]/media (Streaming & Range Requests)', () => {
  let repository: InMemoryTranscriptionRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new InMemoryTranscriptionRepository();
    vi.spyOn(adapters, 'getTranscriptionRepository').mockReturnValue(repository);

    const mockFile = {
      exists: vi.fn().mockResolvedValue([true]),
      getMetadata: vi.fn().mockResolvedValue([
        { size: '1000', contentType: 'video/mp4' },
      ]),
      createReadStream: vi.fn().mockImplementation(() => {
        return Readable.from(Buffer.from('fake-video-chunk-data'));
      }),
    };

    const mockBucket = {
      file: vi.fn().mockReturnValue(mockFile),
    };

    vi.mocked(Storage).mockImplementation(function () {
      return {
        bucket: vi.fn().mockReturnValue(mockBucket),
      } as unknown as Storage;
    });
  });


  it('bloqueia requisição sem autenticação com status 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-1/media');
    const res = await GET(req, { params: Promise.resolve({ id: 'job-1' }) });
    expect(res.status).toBe(401);
  });

  it('bloqueia requisição de usuário que não é proprietário com status 403 (multi-tenant)', async () => {
    const job = new TranscriptionJob({
      id: 'job-user-1',
      userId: 'user-1',
      title: 'Mídia Privada',
      type: 'hearing',
      status: 'completed',
      audioMetadata: {
        fileName: 'video.mp4',
        durationSeconds: 60,
        mimeType: 'video/mp4',
        fileSizeBytes: 1000,
        storageUri: 'gs://bucket/users/user-1/video.mp4',
        channels: 1,
        sampleRateHertz: 16000,
      },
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

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-user-1/media?token=valid-user-2-token'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(403);
  });

  it('retorna status 206 e Content-Range em Range request com token válido via query param', async () => {
    const job = new TranscriptionJob({
      id: 'job-user-1',
      userId: 'user-1',
      title: 'Mídia Privada',
      type: 'hearing',
      status: 'completed',
      audioMetadata: {
        fileName: 'video.mp4',
        durationSeconds: 60,
        mimeType: 'video/mp4',
        fileSizeBytes: 1000,
        storageUri: 'gs://bucket/users/user-1/video.mp4',
        channels: 1,
        sampleRateHertz: 16000,
      },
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

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-user-1/media?token=valid-user-1-token',
      {
        headers: {
          Range: 'bytes=0-499',
        },
      }
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 0-499/1000');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
    expect(res.headers.get('Content-Length')).toBe('500');
    expect(res.headers.get('Content-Type')).toBe('video/mp4');
  });

  it('retorna status 200 completo quando não há cabeçalho Range', async () => {
    const job = new TranscriptionJob({
      id: 'job-user-1',
      userId: 'user-1',
      title: 'Mídia Privada',
      type: 'hearing',
      status: 'completed',
      audioMetadata: {
        fileName: 'video.mp4',
        durationSeconds: 60,
        mimeType: 'video/mp4',
        fileSizeBytes: 1000,
        storageUri: 'gs://bucket/users/user-1/video.mp4',
        channels: 1,
        sampleRateHertz: 16000,
      },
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

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-user-1/media?token=valid-user-1-token'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Length')).toBe('1000');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
  });
});
