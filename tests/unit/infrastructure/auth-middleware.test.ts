import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import { UnauthorizedError } from '@/domain/errors/domain-errors';

vi.mock('@/infrastructure/firebase/firebase-admin', () => ({
  getAdminAuth: () => ({
    verifyIdToken: vi.fn(async (token: string, checkRevoked?: boolean) => {
      if (token === 'valid-live-token') {
        return { uid: 'user-live-1', email: 'user1@example.com', name: 'User One' };
      }
      if (token === 'revoked-token') {
        if (checkRevoked) {
          throw Object.assign(new Error('ID token has been revoked'), {
            code: 'auth/id-token-revoked',
          });
        }
        return { uid: 'user-revoked', email: 'revoked@example.com' };
      }
      if (token === 'expired-token') {
        throw Object.assign(new Error('ID token expired'), {
          code: 'auth/id-token-expired',
        });
      }
      throw new Error('Invalid token');
    }),
    verifySessionCookie: vi.fn(async (cookie: string, checkRevoked?: boolean) => {
      if (cookie === 'valid-live-cookie') {
        return { uid: 'user-cookie-1', email: 'cookie1@example.com', name: 'Cookie User' };
      }
      if (cookie === 'revoked-cookie') {
        if (checkRevoked) {
          throw Object.assign(new Error('Session cookie has been revoked'), {
            code: 'auth/session-cookie-revoked',
          });
        }
        return { uid: 'user-revoked-cookie', email: 'revoked@example.com' };
      }
      if (cookie === 'expired-cookie') {
        throw Object.assign(new Error('Session cookie expired'), {
          code: 'auth/session-cookie-expired',
        });
      }
      throw new Error('Invalid cookie');
    }),
  }),
}));

describe('Auth Middleware (authenticateRequest)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should throw UnauthorizedError when credentials are completely missing', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions');
    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  });

  it('should throw UnauthorizedError when header does not start with "Bearer "', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Basic dXNlcjpwYXNz',
      },
    });
    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  });

  it('should throw UnauthorizedError when bearer token is empty whitespace', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Bearer    ',
      },
    });
    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  });

  it('should extract authenticated user when valid mock token is provided', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Bearer mock-token-for-user-alpha-99',
      },
    });

    const user = await authenticateRequest(request);
    expect(user.uid).toBe('user-alpha-99');
    expect(user.email).toBe('user-alpha-99@example.com');
  });

  it('should extract authenticated user from valid mock session cookie', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        cookie: '__session=mock-session-for-user-cookie-99',
      },
    });

    const user = await authenticateRequest(request);
    expect(user.uid).toBe('user-cookie-99');
    expect(user.email).toBe('user-cookie-99@example.com');
  });

  it('should extract authenticated user from valid session cookie', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        cookie: '__session=valid-live-cookie',
      },
    });

    const user = await authenticateRequest(request);
    expect(user.uid).toBe('user-cookie-1');
    expect(user.email).toBe('cookie1@example.com');
  });

  it('should reject expired session cookie with session expired message', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        cookie: '__session=expired-cookie',
      },
    });

    await expect(authenticateRequest(request)).rejects.toThrow('Sessão expirada');
  });

  it('should reject revoked session cookie when checkRevoked is true', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        cookie: '__session=revoked-cookie',
      },
    });

    await expect(authenticateRequest(request, { checkRevoked: true })).rejects.toThrow('Sessão revogada');
  });

  it('should reject revoked ID token when checkRevoked is true', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Bearer revoked-token',
      },
    });

    await expect(authenticateRequest(request, { checkRevoked: true })).rejects.toThrow('Sessão revogada');
  });
});
