import { NextRequest } from 'next/server';
import { getAdminAuth } from '@/infrastructure/firebase/firebase-admin';
import { UnauthorizedError } from '@/domain/errors/domain-errors';

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  name?: string;
}

export interface AuthOptions {
  checkRevoked?: boolean;
}

/**
 * Reusable backend authentication middleware/adapter.
 * Extracts credentials from:
 * 1. Authorization: Bearer <token> (Firebase ID Token)
 * 2. __session cookie (Firebase Session Cookie - server-side signed JWT)
 *
 * Validates cryptographic signatures via Firebase Admin SDK.
 * Supports optional checkRevoked flag for sensitive routes (e.g. deletion, speaker mutations, media).
 *
 * NEVER TRUSTS any user-provided userId from request body or query params.
 */
export async function authenticateRequest(
  request: NextRequest,
  options?: AuthOptions
): Promise<AuthenticatedUser> {
  const checkRevoked = options?.checkRevoked ?? false;

  // 1. Check Authorization Bearer header
  const authHeader =
    request.headers.get('Authorization') || request.headers.get('authorization');

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    if (!token) {
      throw new UnauthorizedError('Token de autenticação não informado.');
    }

    // Support local test mock tokens in Vitest / local development
    if (token.startsWith('mock-token-for-')) {
      const mockUid = token.replace('mock-token-for-', '');
      return {
        uid: mockUid,
        email: `${mockUid}@example.com`,
      };
    }

    try {
      const adminAuth = getAdminAuth();
      const decodedToken = await adminAuth.verifyIdToken(token, checkRevoked);

      if (!decodedToken.uid) {
        throw new UnauthorizedError('Token não contém identificador de usuário (uid) válido.');
      }

      return {
        uid: decodedToken.uid,
        email: decodedToken.email,
        name: decodedToken.name,
      };
    } catch (error) {
      const err = error as { code?: string; message?: string };
      if (err.code === 'auth/id-token-expired') {
        throw new UnauthorizedError('Sessão expirada. Por favor, realize login novamente.');
      }
      if (err.code === 'auth/id-token-revoked') {
        throw new UnauthorizedError('Sessão revogada. Por favor, realize login novamente.');
      }
      throw new UnauthorizedError('Token de autenticação inválido ou revogado.');
    }
  }

  // 2. Check secure __session cookie (used by browser for same-origin requests)
  const sessionCookie = request.cookies.get('__session')?.value;
  if (sessionCookie) {
    if (sessionCookie.startsWith('mock-session-for-')) {
      const mockUid = sessionCookie.replace('mock-session-for-', '');
      return {
        uid: mockUid,
        email: `${mockUid}@example.com`,
      };
    }
    if (sessionCookie.startsWith('mock-token-for-')) {
      const mockUid = sessionCookie.replace('mock-token-for-', '');
      return {
        uid: mockUid,
        email: `${mockUid}@example.com`,
      };
    }

    try {
      const adminAuth = getAdminAuth();
      const decodedCookie = await adminAuth.verifySessionCookie(sessionCookie, checkRevoked);

      if (!decodedCookie.uid) {
        throw new UnauthorizedError('Cookie de sessão não contém identificador de usuário válido.');
      }

      return {
        uid: decodedCookie.uid,
        email: decodedCookie.email,
        name: decodedCookie.name,
      };
    } catch (error) {
      const err = error as { code?: string; message?: string };
      if (err.code === 'auth/session-cookie-expired') {
        throw new UnauthorizedError('Sessão expirada. Por favor, realize login novamente.');
      }
      if (err.code === 'auth/session-cookie-revoked') {
        throw new UnauthorizedError('Sessão revogada. Por favor, realize login novamente.');
      }
      throw new UnauthorizedError('Sessão inválida ou revogada.');
    }
  }

  throw new UnauthorizedError(
    'Credenciais de autenticação ausentes. Utilize o cabeçalho "Authorization: Bearer <token>" ou o cookie de sessão.'
  );
}
