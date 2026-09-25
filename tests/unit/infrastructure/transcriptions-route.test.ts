import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/transcriptions/route';
import { defaultTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';

describe('Route Handler GET /api/transcriptions (ENABLE_DEMO_SEED control)', () => {
  const originalEnvValue = process.env.ENABLE_DEMO_SEED;
  const testUserId = 'user-test-seed-check';
  const authHeaders = {
    Authorization: `Bearer mock-token-for-${testUserId}`,
  };

  beforeEach(async () => {
    // Clear all existing jobs in memory repository before each test
    const all = await defaultTranscriptionRepository.findAll();
    for (const item of all.items) {
      await defaultTranscriptionRepository.delete(item.id);
    }
  });

  afterEach(() => {
    if (originalEnvValue === undefined) {
      delete process.env.ENABLE_DEMO_SEED;
    } else {
      process.env.ENABLE_DEMO_SEED = originalEnvValue;
    }
  });

  it('should NOT execute demo seed when ENABLE_DEMO_SEED is undefined/absent', async () => {
    delete process.env.ENABLE_DEMO_SEED;

    const req = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: authHeaders,
    });

    const res = await GET(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(0);
    expect(body.items).toHaveLength(0);
  });

  it('should NOT execute demo seed when ENABLE_DEMO_SEED is "false"', async () => {
    process.env.ENABLE_DEMO_SEED = 'false';

    const req = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: authHeaders,
    });

    const res = await GET(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(0);
    expect(body.items).toHaveLength(0);
  });

  it('should execute demo seed when ENABLE_DEMO_SEED is explicitly set to "true"', async () => {
    process.env.ENABLE_DEMO_SEED = 'true';

    const req = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: authHeaders,
    });

    const res = await GET(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.total).toBe(3);
    expect(body.items).toHaveLength(3);

    const titles = body.items.map((j: { title: string }) => j.title);
    expect(titles).toContain('Arquivo de demonstração 01');
    expect(titles).toContain('Arquivo de demonstração 02');
    expect(titles).toContain('Arquivo de demonstração 03');
  });
});
