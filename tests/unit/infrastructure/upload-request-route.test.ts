import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/transcriptions/upload/request/route';

describe('Route Handler POST /api/transcriptions/upload/request (Origin propagation)', () => {
  const testUserId = 'user-route-origin-test';
  const authHeaders = {
    Authorization: `Bearer mock-token-for-${testUserId}`,
    'Content-Type': 'application/json',
  };

  const validPayload = {
    title: 'Audiência de Teste',
    type: 'hearing',
    caseReference: 'REF-TEST-001',
    originalFileName: 'audiencia.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 25 * 1024 * 1024,
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 1,
      maxSpeakers: 5,
    },
  };

  it('should successfully process request and propagate Origin when present', async () => {
    const req = new NextRequest('http://localhost:3000/api/transcriptions/upload/request', {
      method: 'POST',
      headers: {
        ...authHeaders,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify(validPayload),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.transcriptionId).toBeDefined();
    expect(body.uploadUrl).toBeDefined();
    expect(body.storageUri).toBeDefined();
  });

  it('should succeed when Origin header is omitted (backward compatibility)', async () => {
    const req = new NextRequest('http://localhost:3000/api/transcriptions/upload/request', {
      method: 'POST',
      headers: {
        ...authHeaders,
      },
      body: JSON.stringify(validPayload),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.transcriptionId).toBeDefined();
    expect(body.uploadUrl).toBeDefined();
  });

  it('should return 400 with ValidationError when unauthorized Origin header is provided', async () => {
    const req = new NextRequest('http://localhost:3000/api/transcriptions/upload/request', {
      method: 'POST',
      headers: {
        ...authHeaders,
        Origin: 'http://unauthorized-domain.com',
      },
      body: JSON.stringify(validPayload),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toContain('Origem da requisição não autorizada');
  });
});
