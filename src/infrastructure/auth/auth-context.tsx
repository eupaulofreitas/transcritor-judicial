'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  getClientAuth,
  googleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  firebaseSignOut,
  onAuthStateChanged,
  isFirebaseClientConfigured,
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
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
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
  const isConfigured = isFirebaseClientConfigured();

  useEffect(() => {
    const auth = getClientAuth();
    if (!auth) {
      const timer = setTimeout(() => {
        setLoading(false);
      }, 0);
      return () => clearTimeout(timer);
    }

    const unsubscribe = onAuthStateChanged(auth, currentUser => {
      setFirebaseUser(currentUser);
      if (currentUser) {
        setUser({
          uid: currentUser.uid,
          email: currentUser.email,
          displayName: currentUser.displayName,
          photoURL: currentUser.photoURL,
        });
      } else {
        setUser(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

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
      await signInWithPopup(auth, googleAuthProvider);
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
      await signInWithEmailAndPassword(auth, email.trim(), password);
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
      await createUserWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const fbError = err as { code?: string; message?: string };
      setError(fbError.code ? mapFirebaseError(fbError.code) : 'Falha ao criar conta.');
    } finally {
      setLoading(false);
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
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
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
