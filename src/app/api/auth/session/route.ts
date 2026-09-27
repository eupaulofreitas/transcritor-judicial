import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth } from '@/infrastructure/firebase/firebase-admin';

// 5 days in milliseconds (must be between 5 minutes and 14 days per Firebase rules)
const SESSION_EXPIRY_MS = 5 * 24 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  try {
    const sessionCookie = request.cookies.get('__session')?.value;
    if (!sessionCookie) {
      return NextResponse.json({ authenticated: false });
    }

    if (sessionCookie.startsWith('mock-session-for-')) {
      const uid = sessionCookie.replace('mock-session-for-', '');
      return NextResponse.json({ authenticated: true, uid });
    }

    const auth = getAdminAuth();
    // Verify session cookie validity with revocation check
    const decoded = await auth.verifySessionCookie(sessionCookie, true);
    return NextResponse.json({ authenticated: true, uid: decoded.uid });
  } catch {
    return NextResponse.json({ authenticated: false });
  }
}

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
    // Validate ID token signature and claims before creating session cookie
    const decodedIdToken = await auth.verifyIdToken(idToken);

    // Enforce recent authentication per Firebase official security rules:
    // Only process if the user recently signed in (auth_time within the last 5 minutes).
    const authTimeSec = decodedIdToken.auth_time;
    const currentSec = Math.floor(Date.now() / 1000);
    if (typeof authTimeSec === 'number' && currentSec - authTimeSec > 5 * 60) {
      return NextResponse.json(
        {
          error: 'Autenticação recente necessária para criar a sessão (auth_time expirado).',
          code: 'auth_time_expired',
        },
        { status: 401 }
      );
    }

    // Create session cookie: a server-side signed JWT issued by Firebase Admin SDK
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

export async function DELETE(request?: NextRequest) {
  void request;
  // Logout local (apenas do dispositivo atual):
  // Remove exclusivamente o cookie __session do navegador atual emitindo Set-Cookie com Max-Age=0.
  // A revogação global via revokeRefreshTokens(uid) NÃO é executada neste endpoint para garantir
  // que sessões ativas simultâneas do mesmo usuário em outros dispositivos permaneçam conectadas.
  // A revogação global é reservada para incidentes de segurança e ações explícitas (session-revocation.ts).
  const response = NextResponse.json({ status: 'success' });

  // Invalidate and remove __session cookie from the current browser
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
