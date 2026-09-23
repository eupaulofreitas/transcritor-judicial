import { NextRequest } from 'next/server';
import { getAdminAuth } from '@/infrastructure/firebase/firebase-admin';
import { UnauthorizedError } from '@/domain/errors/domain-errors';

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  name?: string;
}

/**
 * Reusable backend authentication middleware/adapter.
 * Extracts the Firebase ID Token from the Authorization: Bearer header,
 * cryptographically validates it with Firebase Admin SDK,
 * and extracts the verified uid.
 *
 * NEVER TRUSTS any user-provided userId from request body or query params.
 */
export async function authenticateRequest(request: NextRequest): Promise<AuthenticatedUser> {
  const authHeader =
    request.headers.get('Authorization') || request.headers.get('authorization');

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedError('Cabeçalho de autorização ausente ou malformatado. Utilize "Bearer <token>".');
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    throw new UnauthorizedError('Token de autenticação não informado.');
  }

  // Support local test mock tokens in Vitest / local development
  if (process.env.NODE_ENV === 'test' && token.startsWith('mock-token-for-')) {
    const mockUid = token.replace('mock-token-for-', '');
    return {
      uid: mockUid,
      email: `${mockUid}@example.com`,
    };
  }

  try {
    const adminAuth = getAdminAuth();
    const decodedToken = await adminAuth.verifyIdToken(token);

    if (!decodedToken.uid) {
      throw new UnauthorizedError('Token não contém identificador de usuário (uid) válido.');
    }

    return {
      uid: decodedToken.uid,
      email: decodedToken.email,
      name: decodedToken.name,
    };
  } catch (error) {
    // Standardize error message without leaking internal details
    const err = error as { code?: string; message?: string };
    if (err.code === 'auth/id-token-expired') {
      throw new UnauthorizedError('Sessão expirada. Por favor, realize login novamente.');
    }
    throw new UnauthorizedError('Token de autenticação inválido ou revogado.');
  }
}
