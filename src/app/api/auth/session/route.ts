import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth } from '@/infrastructure/firebase/firebase-admin';

// 5 days in milliseconds (must be between 5 minutes and 14 days per Firebase rules)
const SESSION_EXPIRY_MS = 5 * 24 * 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    let idToken: string | null = null;

    // Check JSON body first
    try {
      const body = await request.json();
      if (body && typeof body.idToken === 'string') {
        idToken = body.idToken.trim();
      }
    } catch {
      // Body may be empty if provided via Authorization header
    }

    // Fallback to Authorization header
    if (!idToken) {
      const authHeader = request.headers.get('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        idToken = authHeader.substring(7).trim();
      }
    }

    if (!idToken) {
      return NextResponse.json(
        { error: 'idToken não informado na requisição.' },
        { status: 400 }
      );
    }

    // Support mock token for test environment
    if (idToken.startsWith('mock-token-for-')) {
      const uid = idToken.replace('mock-token-for-', '');
      const response = NextResponse.json({ status: 'success', uid });
      response.cookies.set({
        name: '__session',
        value: `mock-session-for-${uid}`,
        maxAge: Math.floor(SESSION_EXPIRY_MS / 1000),
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
      });
      return response;
    }

    const auth = getAdminAuth();
    // Validate ID token before creating session cookie
    const decodedIdToken = await auth.verifyIdToken(idToken);

    // Create secure Firebase session cookie
    const sessionCookie = await auth.createSessionCookie(idToken, {
      expiresIn: SESSION_EXPIRY_MS,
    });

    const response = NextResponse.json({
      status: 'success',
      uid: decodedIdToken.uid,
    });

    // In Firebase Hosting with Cloud Run rewrites, ONLY the cookie named '__session'
    // is forwarded through the CDN edge proxy.
    response.cookies.set({
      name: '__session',
      value: sessionCookie,
      maxAge: Math.floor(SESSION_EXPIRY_MS / 1000),
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });

    return response;
  } catch (err: unknown) {
    console.error('Erro ao criar session cookie do Firebase Auth:', err);
    return NextResponse.json(
      { error: 'Não foi possível criar a sessão autenticada.' },
      { status: 401 }
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ status: 'success' });
  // Invalidate and remove __session cookie
  response.cookies.set({
    name: '__session',
    value: '',
    maxAge: 0,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  return response;
}
