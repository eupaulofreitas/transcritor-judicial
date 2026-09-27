import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST, DELETE } from '@/app/api/auth/session/route';
import * as firebaseAdmin from '@/infrastructure/firebase/firebase-admin';

describe('Auth Session Route (/api/auth/session)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('GET /api/auth/session', () => {
    it('returns { authenticated: false } if no __session cookie is present', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/session');
      const res = await GET(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual({ authenticated: false });
    });

    it('returns { authenticated: true, uid } for valid mock session cookie', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        headers: {
          Cookie: '__session=mock-session-for-user-123',
        },
      });
      const res = await GET(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual({ authenticated: true, uid: 'user-123' });
    });

    it('returns { authenticated: true, uid } when verifySessionCookie succeeds', async () => {
      const mockAuth = {
        verifySessionCookie: vi.fn().mockResolvedValue({ uid: 'user-real-99' }),
      };
      vi.spyOn(firebaseAdmin, 'getAdminAuth').mockReturnValue(
        mockAuth as unknown as ReturnType<typeof firebaseAdmin.getAdminAuth>
      );

      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        headers: {
          Cookie: '__session=real-session-token',
        },
      });
      const res = await GET(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual({ authenticated: true, uid: 'user-real-99' });
      expect(mockAuth.verifySessionCookie).toHaveBeenCalledWith('real-session-token', true);
    });

    it('returns { authenticated: false } gracefully if verifySessionCookie throws', async () => {
      const mockAuth = {
        verifySessionCookie: vi.fn().mockRejectedValue(new Error('Cookie expired')),
      };
      vi.spyOn(firebaseAdmin, 'getAdminAuth').mockReturnValue(
        mockAuth as unknown as ReturnType<typeof firebaseAdmin.getAdminAuth>
      );

      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        headers: {
          Cookie: '__session=expired-session-token',
        },
      });
      const res = await GET(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual({ authenticated: false });
    });
  });

  describe('POST /api/auth/session', () => {
    it('returns 400 if idToken is missing in body and header', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain('idToken');
    });

    it('sets __session cookie for mock-token-for-uid', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'mock-token-for-user-test-456' }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const setCookie = res.headers.get('set-cookie');
      expect(setCookie).toContain('__session=mock-session-for-user-test-456');
    });

    it('rejects with 401 and code auth_time_expired when auth_time is older than 5 minutes', async () => {
      const sixMinutesAgo = Math.floor(Date.now() / 1000) - 360;
      const mockAuth = {
        verifyIdToken: vi.fn().mockResolvedValue({
          uid: 'user-old-sign-in',
          auth_time: sixMinutesAgo,
        }),
      };
      vi.spyOn(firebaseAdmin, 'getAdminAuth').mockReturnValue(
        mockAuth as unknown as ReturnType<typeof firebaseAdmin.getAdminAuth>
      );

      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'valid-token-but-old-auth' }),
      });
      const res = await POST(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.code).toBe('auth_time_expired');
      expect(json.error).toContain('Autenticação recente');
    });

    it('accepts recent auth_time and generates valid __session cookie', async () => {
      const thirtySecondsAgo = Math.floor(Date.now() / 1000) - 30;
      const mockAuth = {
        verifyIdToken: vi.fn().mockResolvedValue({
          uid: 'user-fresh-sign-in',
          auth_time: thirtySecondsAgo,
        }),
        createSessionCookie: vi.fn().mockResolvedValue('created-session-cookie-value'),
      };
      vi.spyOn(firebaseAdmin, 'getAdminAuth').mockReturnValue(
        mockAuth as unknown as ReturnType<typeof firebaseAdmin.getAdminAuth>
      );

      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'valid-fresh-token' }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const setCookie = res.headers.get('set-cookie');
      expect(setCookie).toContain('__session=created-session-cookie-value');
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toMatch(/samesite=lax/i);
    });
  });

  describe('DELETE /api/auth/session', () => {
    it('clears __session cookie without revoking tokens globally', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'DELETE',
      });
      const res = await DELETE(req);
      expect(res.status).toBe(200);
      const setCookie = res.headers.get('set-cookie');
      expect(setCookie).toContain('__session=;');
      expect(setCookie).toContain('Max-Age=0');
    });
  });
});
