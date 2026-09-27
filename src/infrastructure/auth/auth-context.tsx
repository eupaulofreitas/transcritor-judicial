'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  getClientAuth,
  googleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  firebaseSignOut,
  onAuthStateChanged,
  isFirebaseClientConfigured,
  EmailAuthProvider,
  reauthenticateWithCredential,
  User,
} from '@/infrastructure/firebase/firebase-client';

export interface AuthUserInfo {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

interface AuthContextType {
  user: AuthUserInfo | null;
  firebaseUser: User | null;
  loading: boolean;
  error: string | null;
  isConfigured: boolean;
  isSessionActive: boolean;
  needsReauth: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  reauthenticate: (password: string) => Promise<boolean>;
  reauthenticateWithGoogle: () => Promise<boolean>;
  checkOrSyncSession: () => Promise<boolean>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapFirebaseError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha inválidos.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já está cadastrado em outra conta.';
    case 'auth/weak-password':
      return 'A senha informada deve ter pelo menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'O formato do e-mail informado é inválido.';
    case 'auth/popup-closed-by-user':
      return 'A autenticação foi cancelada pelo usuário na janela suspensa.';
    case 'auth/popup-blocked':
      return 'A janela de autenticação foi bloqueada pelo navegador. Permita popups para continuar.';
    case 'auth/operation-not-allowed':
      return 'Este método de autenticação ainda não foi ativado no Firebase Console.';
    default:
      return 'Ocorreu um erro durante a autenticação. Tente novamente.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const isConfigured = isFirebaseClientConfigured();

  // Helper to establish server-side __session cookie right after recent sign-in
  const establishSession = useCallback(async (u: User): Promise<boolean> => {
    try {
      const token = await u.getIdToken();
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      });
      if (res.ok) {
        setIsSessionActive(true);
        setNeedsReauth(false);
        return true;
      }
      if (res.status === 401) {
        setIsSessionActive(false);
        setNeedsReauth(true);
      }
      return false;
    } catch (err) {
      console.error('Erro ao estabelecer sessão server-side:', err);
      return false;
    }
  }, []);

  // Helper to verify or establish session cookie on initial load/reload
  const checkOrSyncSession = useCallback(async (): Promise<boolean> => {
    const auth = getClientAuth();
    const current = firebaseUser || auth?.currentUser;
    if (!current) {
      setIsSessionActive(false);
      setNeedsReauth(false);
      return false;
    }

    try {
      // 1. Verify if existing __session cookie is already valid on server
      const statusRes = await fetch('/api/auth/session', { method: 'GET' });
      if (statusRes.ok) {
        const data = await statusRes.json();
        if (data.authenticated && data.uid === current.uid) {
          setIsSessionActive(true);
          setNeedsReauth(false);
          return true;
        }
      }

      // 2. Cookie missing or expired -> attempt creation with fresh token
      const token = await current.getIdToken();
      const createRes = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      });

      if (createRes.ok) {
        setIsSessionActive(true);
        setNeedsReauth(false);
        return true;
      }

      if (createRes.status === 401) {
        // auth_time is older than 5 minutes -> user must re-authenticate for media access
        setIsSessionActive(false);
        setNeedsReauth(true);
        return false;
      }

      return false;
    } catch (err) {
      console.error('Erro ao verificar/sincronizar sessão:', err);
      return false;
    }
  }, [firebaseUser]);

  useEffect(() => {
    const auth = getClientAuth();
    if (!auth) {
      const timer = setTimeout(() => {
        setLoading(false);
      }, 0);
      return () => clearTimeout(timer);
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setFirebaseUser(currentUser);
      if (currentUser) {
        setUser({
          uid: currentUser.uid,
          email: currentUser.email,
          displayName: currentUser.displayName,
          photoURL: currentUser.photoURL,
        });
        // Check or synchronize server session on auth state recovery
        await checkOrSyncSession();
      } else {
        setUser(null);
        setIsSessionActive(false);
        setNeedsReauth(false);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [checkOrSyncSession]);

  async function signInWithGoogle() {
    setError(null);
    setLoading(true);
    const auth = getClientAuth();
    if (!auth) {
      setError('Firebase Authentication não está configurado no cliente.');
      setLoading(false);
      return;
    }

    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (cred.user) {
        await establishSession(cred.user);
      }
    } catch (err: unknown) {
      const fbError = err as { code?: string; message?: string };
      setError(fbError.code ? mapFirebaseError(fbError.code) : 'Falha no login com Google.');
    } finally {
      setLoading(false);
    }
  }

  async function signInWithEmail(email: string, password: string) {
    setError(null);
    setLoading(true);
    const auth = getClientAuth();
    if (!auth) {
      setError('Firebase Authentication não está configurado no cliente.');
      setLoading(false);
      return;
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user) {
        await establishSession(cred.user);
      }
    } catch (err: unknown) {
      const fbError = err as { code?: string; message?: string };
      setError(fbError.code ? mapFirebaseError(fbError.code) : 'Falha ao autenticar.');
    } finally {
      setLoading(false);
    }
  }

  async function signUpWithEmail(email: string, password: string) {
    setError(null);
    setLoading(true);
    const auth = getClientAuth();
    if (!auth) {
      setError('Firebase Authentication não está configurado no cliente.');
      setLoading(false);
      return;
    }

    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user) {
        await establishSession(cred.user);
      }
    } catch (err: unknown) {
      const fbError = err as { code?: string; message?: string };
      setError(fbError.code ? mapFirebaseError(fbError.code) : 'Falha ao criar conta.');
    } finally {
      setLoading(false);
    }
  }

  async function reauthenticate(password: string): Promise<boolean> {
    setError(null);
    const auth = getClientAuth();
    if (!auth || !auth.currentUser || !auth.currentUser.email) {
      setError('Usuário não autenticado.');
      return false;
    }

    try {
      const credential = EmailAuthProvider.credential(auth.currentUser.email, password);
      await reauthenticateWithCredential(auth.currentUser, credential);
      // Immediately establish session cookie now that auth_time is recent!
      const freshToken = await auth.currentUser.getIdToken(true);
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: freshToken }),
      });
      if (res.ok) {
        setIsSessionActive(true);
        setNeedsReauth(false);
        return true;
      } else {
        const errData = await res.json().catch(() => ({}));
        setError(errData.error || 'Erro ao renovar a sessão no servidor.');
        return false;
      }
    } catch (err: unknown) {
      const fbError = err as { code?: string; message?: string };
      setError(fbError.code ? mapFirebaseError(fbError.code) : 'Falha na reautenticação.');
      return false;
    }
  }

  async function reauthenticateWithGoogle(): Promise<boolean> {
    setError(null);
    const auth = getClientAuth();
    if (!auth || !auth.currentUser) {
      setError('Usuário não autenticado.');
      return false;
    }

    try {
      await signInWithPopup(auth, googleAuthProvider);
      if (auth.currentUser) {
        const freshToken = await auth.currentUser.getIdToken(true);
        const res = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: freshToken }),
        });
        if (res.ok) {
          setIsSessionActive(true);
          setNeedsReauth(false);
          return true;
        }
      }
      return false;
    } catch (err: unknown) {
      const fbError = err as { code?: string; message?: string };
      setError(fbError.code ? mapFirebaseError(fbError.code) : 'Falha na reautenticação com Google.');
      return false;
    }
  }

  async function signOut() {
    setError(null);
    const auth = getClientAuth();

    try {
      // Remove server-side session cookie exclusively for the current browser/device
      if (typeof window !== 'undefined') {
        await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => {});
      }
      if (auth) {
        await firebaseSignOut(auth);
      }
      setUser(null);
      setFirebaseUser(null);
      setIsSessionActive(false);
      setNeedsReauth(false);
    } catch (err) {
      console.error('Falha ao deslogar:', err);
      setError('Erro ao encerrar a sessão.');
    }
  }

  async function getIdToken(): Promise<string | null> {
    if (!firebaseUser) {
      return null;
    }
    try {
      return await firebaseUser.getIdToken();
    } catch (err) {
      console.error('Erro ao renovar Firebase ID Token:', err);
      return null;
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        loading,
        error,
        isConfigured,
        isSessionActive,
        needsReauth,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        reauthenticate,
        reauthenticateWithGoogle,
        checkOrSyncSession,
        signOut,
        getIdToken,
        clearError: () => setError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser utilizado dentro de um <AuthProvider>');
  }
  return context;
}
