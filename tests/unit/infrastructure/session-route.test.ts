import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, DELETE } from '@/app/api/auth/session/route';

const mockRevokeRefreshTokens = vi.fn(async () => {});

vi.mock('@/infrastructure/firebase/firebase-admin', () => ({
  getAdminAuth: () => ({
    verifyIdToken: vi.fn(async (token: string) => {
      if (token === 'valid-id-token') {
        return { uid: 'user-real-123', auth_time: Math.floor(Date.now() / 1000) };
      }
      if (token === 'old-auth-time-token') {
        // auth_time is 10 minutes ago
        return { uid: 'user-real-123', auth_time: Math.floor(Date.now() / 1000) - 600 };
      }
      throw new Error('Invalid ID token');
    }),
    createSessionCookie: vi.fn(async (token: string, options: { expiresIn: number }) => {
      if (token === 'valid-id-token' && options.expiresIn > 0) {
        return 'mocked-firebase-session-cookie-val';
      }
      throw new Error('Failed to create session cookie');
    }),
    verifySessionCookie: vi.fn(async (cookie: string) => {
      if (cookie === 'active-session-cookie') {
        return { uid: 'user-real-123' };
      }
      throw new Error('Invalid session cookie');
    }),
    revokeRefreshTokens: mockRevokeRefreshTokens,
  }),
}));

describe('POST & DELETE /api/auth/session (Firebase Session Cookies & Revocation)', () => {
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

  it('4. POST retorna 401 se auth_time for anterior a 5 minutos (exige login recente)', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'old-auth-time-token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain('auth_time expirado');
  });

  it('5. DELETE com cookie válido remove apenas o cookie local com Max-Age=0 e NÃO chama revokeRefreshTokens', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'DELETE',
      headers: {
        cookie: '__session=active-session-cookie',
      },
    });

    const res = await DELETE(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('success');

    // CRITICAL: revokeRefreshTokens MUST NOT be called on common device logout
    expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();

    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toBeDefined();
    expect(setCookie).toContain('__session=;');
    expect(setCookie).toContain('Max-Age=0');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie?.toLowerCase()).toContain('samesite=lax');
    expect(setCookie).toContain('Path=/');
  });

  it('6. DELETE sem cookie é idempotente, limpa o cookie com Max-Age=0 e NÃO chama revokeRefreshTokens', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'DELETE',
    });

    const res = await DELETE(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('success');
    expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();

    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toContain('__session=;');
    expect(setCookie).toContain('Max-Age=0');
  });

  it('7. DELETE com cookie inválido/malformado limpa o cookie local sem erro e sem revogação global', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'DELETE',
      headers: {
        cookie: '__session=malformed.garbage.cookie',
      },
    });

    const res = await DELETE(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('success');
    expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();

    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toContain('__session=;');
    expect(setCookie).toContain('Max-Age=0');
  });

  it('8. Login posterior cria nova sessão normalmente após logout local', async () => {
    // 1. User logs out on this device
    const logoutReq = new NextRequest('http://localhost:3000/api/auth/session', { method: 'DELETE' });
    const logoutRes = await DELETE(logoutReq);
    expect(logoutRes.status).toBe(200);

    // 2. User logs back in
    const loginReq = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-id-token' }),
    });
    const loginRes = await POST(loginReq);
    expect(loginRes.status).toBe(200);
    const loginData = await loginRes.json();
    expect(loginData.uid).toBe('user-real-123');
    const setCookie = loginRes.headers.get('set-cookie');
    expect(setCookie).toContain('__session=mocked-firebase-session-cookie-val');
  });
});
