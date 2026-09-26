import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, DELETE } from '@/app/api/auth/session/route';

vi.mock('@/infrastructure/firebase/firebase-admin', () => ({
  getAdminAuth: () => ({
    verifyIdToken: vi.fn(async (token: string) => {
      if (token === 'valid-id-token') {
        return { uid: 'user-real-123' };
      }
      throw new Error('Invalid ID token');
    }),
    createSessionCookie: vi.fn(async (token: string, options: { expiresIn: number }) => {
      if (token === 'valid-id-token' && options.expiresIn > 0) {
        return 'mocked-firebase-session-cookie-val';
      }
      throw new Error('Failed to create session cookie');
    }),
  }),
}));

describe('POST & DELETE /api/auth/session (Firebase Session Cookies)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. POST cria session cookie __session com status 200 e atributos HttpOnly', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('success');
    expect(data.uid).toBe('user-real-123');

    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toBeDefined();
    expect(setCookie).toContain('__session=mocked-firebase-session-cookie-val');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie?.toLowerCase()).toContain('samesite=lax');
    expect(setCookie).toContain('Path=/');
  });

  it('2. POST retorna 400 se idToken não for informado', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('3. POST retorna 401 se idToken for inválido', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'invalid-token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('4. DELETE limpa o cookie __session com maxAge=0', async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('success');

    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toBeDefined();
    expect(setCookie).toContain('__session=;');
    expect(setCookie).toContain('Max-Age=0');
  });
});
