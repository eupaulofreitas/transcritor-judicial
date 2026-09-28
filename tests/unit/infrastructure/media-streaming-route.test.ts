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
    verifySessionCookie: vi.fn(async (cookie: string, checkRevoked?: boolean) => {
      if (cookie === 'valid-user-1-cookie') {
        return { uid: 'user-1' };
      }
      if (cookie === 'valid-user-2-cookie') {
        return { uid: 'user-2' };
      }
      if (cookie === 'revoked-user-1-cookie') {
        if (checkRevoked) {
          throw Object.assign(new Error('Session cookie has been revoked'), {
            code: 'auth/session-cookie-revoked',
          });
        }
        return { uid: 'user-1' };
      }
      throw new Error('Invalid session cookie');
    }),
  }),
}));

describe('GET /api/transcriptions/[id]/media (Hardened Streaming & Cookie Authentication)', () => {
  let repository: InMemoryTranscriptionRepository;

  function createTestJob(overrides: Partial<ConstructorParameters<typeof TranscriptionJob>[0]> = {}) {
    return new TranscriptionJob({
      id: 'job-user-1',
      userId: 'user-1',
      title: 'Mídia Privada',
      type: 'hearing',
      status: 'completed',
      audioMetadata: {
        fileName: 'audio.flac',
        durationSeconds: 60,
        mimeType: 'audio/flac',
        fileSizeBytes: 1000,
        storageUri: 'gs://bucket/users/user-1/audio.flac',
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
      ...overrides,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new InMemoryTranscriptionRepository();
    vi.spyOn(adapters, 'getTranscriptionRepository').mockReturnValue(repository);

    const mockFile = {
      exists: vi.fn().mockResolvedValue([true]),
      getMetadata: vi.fn().mockResolvedValue([
        { size: '1000', contentType: 'audio/flac' },
      ]),
      createReadStream: vi.fn().mockImplementation(() => {
        return Readable.from(Buffer.from('fake-audio-chunk-data'));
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

  it('1. bloqueia requisição sem autenticação com status 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media');
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(401);
  });

  it('2. query string ?token=... NÃO autentica a requisição (status 401)', async () => {
    await repository.save(createTestJob());

    // Request with valid token in query param ONLY (no cookie, no Bearer)
    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-user-1/media?token=valid-user-1-token'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(401);
  });

  it('3. cookie __session inválido é rejeitado com status 401', async () => {
    await repository.save(createTestJob());

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=invalid-cookie-token',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(401);
  });

  it('4. cookie __session válido do proprietário permite acesso 200 completo', async () => {
    await repository.save(createTestJob());

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Length')).toBe('1000');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
  });

  it('5. bloqueia usuário diferente com status 403 (multi-tenant)', async () => {
    await repository.save(createTestJob());

    // Attacker authenticated via session cookie of user-2
    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=valid-user-2-cookie',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(403);
  });

  it('6. Range request bytes=0-499 via cookie retorna status 206 com Content-Range correto', async () => {
    await repository.save(createTestJob());

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
        Range: 'bytes=0-499',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 0-499/1000');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
    expect(res.headers.get('Content-Length')).toBe('500');
    expect(res.headers.get('Content-Type')).toBe('audio/flac');
  });

  it('7. seek múltiplo: Range request posterior bytes=500-999 retorna chunk correto com 206', async () => {
    await repository.save(createTestJob());

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
        Range: 'bytes=500-999',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 500-999/1000');
    expect(res.headers.get('Content-Length')).toBe('500');
  });

  it('8. Range request além do tamanho retorna 416 Range Not Satisfiable', async () => {
    await repository.save(createTestJob());

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
        Range: 'bytes=1500-2000',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(416);
    expect(res.headers.get('Content-Range')).toBe('bytes */1000');
  });

  it('9. retorna status 404 quando a sessão de transcrição não existe', async () => {
    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-inexistente/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-inexistente' }) });
    expect(res.status).toBe(404);
  });

  it('10. retorna status 404 controlado quando o arquivo de mídia não existe no bucket', async () => {
    await repository.save(createTestJob());

    const mockMissingFile = {
      exists: vi.fn().mockResolvedValue([false]),
    };
    vi.mocked(Storage).mockImplementation(function () {
      return {
        bucket: vi.fn().mockReturnValue({
          file: vi.fn().mockReturnValue(mockMissingFile),
        }),
      } as unknown as Storage;
    });

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toContain('não encontrado no armazenamento');
  });

  it('11. cookie __session revogado é rejeitado com status 401 (checkRevoked ativo)', async () => {
    await repository.save(createTestJob());

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-user-1/media', {
      headers: {
        cookie: '__session=revoked-user-1-cookie',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-user-1' }) });
    expect(res.status).toBe(401);
  });

  it('12. REGRESSÃO: arquivo grande (40 MB) com Range aberto bytes=0- é limitado a MAX_CHUNK_SIZE (4 MiB) em status 206', async () => {
    // 41,789,165 bytes (same size as the production session failure)
    const largeSize = 41789165;
    const largeJob = createTestJob({
      id: 'job-large-media',
      audioMetadata: {
        fileName: 'audiencia-grande.mp4',
        durationSeconds: 316,
        mimeType: 'video/mp4',
        fileSizeBytes: largeSize,
        storageUri: 'gs://bucket/users/user-1/audiencia-grande.mp4',
        channels: 2,
        sampleRateHertz: 48000,
      },
    });
    await repository.save(largeJob);

    const mockLargeFile = {
      exists: vi.fn().mockResolvedValue([true]),
      getMetadata: vi.fn().mockResolvedValue([
        { size: String(largeSize), contentType: 'video/mp4' },
      ]),
      createReadStream: vi.fn().mockImplementation(({ start, end }) => {
        const chunkSize = end - start + 1;
        return Readable.from(Buffer.alloc(chunkSize));
      }),
    };

    vi.mocked(Storage).mockImplementation(function () {
      return {
        bucket: vi.fn().mockReturnValue({
          file: vi.fn().mockReturnValue(mockLargeFile),
        }),
      } as unknown as Storage;
    });

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-large-media/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
        Range: 'bytes=0-',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-large-media' }) });

    expect(res.status).toBe(206);
    const expectedChunkSize = 4 * 1024 * 1024; // 4 MiB
    expect(res.headers.get('Content-Length')).toBe(String(expectedChunkSize));
    expect(res.headers.get('Content-Range')).toBe(`bytes 0-${expectedChunkSize - 1}/${largeSize}`);
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
  });

  it('13. REGRESSÃO: arquivo grande (> 4 MiB) sem Range retorna 206 com primeiro chunk seguro de 4 MiB', async () => {
    const largeSize = 41789165;
    const largeJob = createTestJob({
      id: 'job-large-media-norange',
      audioMetadata: {
        fileName: 'audiencia-grande.mp4',
        durationSeconds: 316,
        mimeType: 'video/mp4',
        fileSizeBytes: largeSize,
        storageUri: 'gs://bucket/users/user-1/audiencia-grande.mp4',
        channels: 2,
        sampleRateHertz: 48000,
      },
    });
    await repository.save(largeJob);

    const mockLargeFile = {
      exists: vi.fn().mockResolvedValue([true]),
      getMetadata: vi.fn().mockResolvedValue([
        { size: String(largeSize), contentType: 'video/mp4' },
      ]),
      createReadStream: vi.fn().mockImplementation(({ start, end }) => {
        const chunkSize = end - start + 1;
        return Readable.from(Buffer.alloc(chunkSize));
      }),
    };

    vi.mocked(Storage).mockImplementation(function () {
      return {
        bucket: vi.fn().mockReturnValue({
          file: vi.fn().mockReturnValue(mockLargeFile),
        }),
      } as unknown as Storage;
    });

    const req = new NextRequest('http://localhost:3000/api/transcriptions/job-large-media-norange/media', {
      headers: {
        cookie: '__session=valid-user-1-cookie',
      },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'job-large-media-norange' }) });

    expect(res.status).toBe(206);
    const expectedChunkSize = 4 * 1024 * 1024; // 4 MiB
    expect(res.headers.get('Content-Length')).toBe(String(expectedChunkSize));
    expect(res.headers.get('Content-Range')).toBe(`bytes 0-${expectedChunkSize - 1}/${largeSize}`);
  });
});
