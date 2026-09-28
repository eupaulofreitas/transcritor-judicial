import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/transcriptions/[id]/report/route';
import * as authMiddleware from '@/infrastructure/auth/auth.middleware';
import * as adapters from '@/infrastructure/adapters';
import { UnauthorizedError } from '@/domain/errors/domain-errors';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';

describe('GET /api/transcriptions/[id]/report', () => {
  const mockJob: TranscriptionJobProps = {
    id: 'job-report-test-01',
    userId: 'user-authorized-01',
    title: 'Audiência de Julgamento',
    type: 'hearing',
    status: 'completed',
    createdAt: new Date(),
    updatedAt: new Date(),
    audioMetadata: {
      storageUri: 'gs://test/audio.mp4',
      fileName: 'audio.mp4',
      mimeType: 'video/mp4',
      durationSeconds: 120,
      fileSizeBytes: 1000000,
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 1,
      maxSpeakers: 4,
    },
    result: {
      fullText: 'Texto completo de teste.',
      speakers: [],
      segments: [],
    },
  };

  const mockRepo = {
    findById: vi.fn(),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(adapters, 'getTranscriptionRepository').mockReturnValue(
      mockRepo as unknown as ReturnType<typeof adapters.getTranscriptionRepository>
    );
  });

  it('1. returns 401 if user is unauthenticated', async () => {
    vi.spyOn(authMiddleware, 'authenticateRequest').mockRejectedValue(
      new UnauthorizedError('Não autenticado')
    );

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-report-test-01/report?format=docx'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-report-test-01' }) });

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain('Não autenticado');
  });

  it('2. returns 403 if authenticated user is not the job owner (multi-tenant isolation)', async () => {
    vi.spyOn(authMiddleware, 'authenticateRequest').mockResolvedValue({
      uid: 'user-intruder-99',
      email: 'intruder@test.com',
    });
    mockRepo.findById.mockResolvedValue(mockJob);

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-report-test-01/report?format=docx'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-report-test-01' }) });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('Acesso negado');
  });

  it('3. returns 404 if transcription job does not exist', async () => {
    vi.spyOn(authMiddleware, 'authenticateRequest').mockResolvedValue({
      uid: 'user-authorized-01',
      email: 'user@test.com',
    });
    mockRepo.findById.mockResolvedValue(null);

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-non-existent/report?format=docx'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-non-existent' }) });

    expect(res.status).toBe(404);
  });

  it('4. returns 200 with valid DOCX attachment and proper Content-Type for owner', async () => {
    vi.spyOn(authMiddleware, 'authenticateRequest').mockResolvedValue({
      uid: 'user-authorized-01',
      email: 'user@test.com',
    });
    mockRepo.findById.mockResolvedValue(mockJob);

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-report-test-01/report?format=docx'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-report-test-01' }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    expect(res.headers.get('Content-Disposition')).toContain('attachment; filename=');
    expect(res.headers.get('Content-Disposition')).toContain('.docx');

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    // OOXML Magic bytes
    expect(buffer[0]).toBe(0x50);
    expect(buffer[1]).toBe(0x4b);
  });

  it('5. returns 200 with valid PDF attachment and proper Content-Type for owner', async () => {
    vi.spyOn(authMiddleware, 'authenticateRequest').mockResolvedValue({
      uid: 'user-authorized-01',
      email: 'user@test.com',
    });
    mockRepo.findById.mockResolvedValue(mockJob);

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-report-test-01/report?format=pdf'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-report-test-01' }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('attachment; filename=');
    expect(res.headers.get('Content-Disposition')).toContain('.pdf');

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    // PDF Magic bytes
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('6. returns 409 if transcription job is not yet completed', async () => {
    vi.spyOn(authMiddleware, 'authenticateRequest').mockResolvedValue({
      uid: 'user-authorized-01',
      email: 'user@test.com',
    });
    mockRepo.findById.mockResolvedValue({
      ...mockJob,
      status: 'processing',
    });

    const req = new NextRequest(
      'http://localhost:3000/api/transcriptions/job-report-test-01/report?format=pdf'
    );
    const res = await GET(req, { params: Promise.resolve({ id: 'job-report-test-01' }) });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('Relatório disponível após a conclusão do processamento.');
  });
});
