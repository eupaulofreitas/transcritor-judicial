'use client';

import React, { useState } from 'react';
import { Scale, LogIn, UserPlus, AlertCircle, Shield } from 'lucide-react';
import { useAuth } from '@/infrastructure/auth/auth-context';

export function AuthView() {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    loading,
    error,
    clearError,
    isConfigured,
  } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    clearError();

    if (!email || !password) {
      setLocalError('Por favor, informe e-mail e senha.');
      return;
    }

    if (mode === 'register') {
      if (password.length < 6) {
        setLocalError('A senha deve possuir no mínimo 6 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('As senhas informadas não coincidem.');
        return;
      }
      await signUpWithEmail(email, password);
    } else {
      await signInWithEmail(email, password);
    }
  }

  const activeError = localError || error;

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: 'var(--color-bg)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '460px',
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '20px',
          padding: '36px 32px',
          boxShadow: 'var(--shadow-elevated)',
        }}
      >
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '16px',
              background: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              boxShadow: '0 8px 24px rgba(27, 81, 77, 0.25)',
              border: '1px solid rgba(181, 155, 105, 0.35)',
            }}
          >
            <Scale size={28} color="#ffffff" />
          </div>
          <h1
            style={{
              fontSize: '1.6rem',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: 'var(--color-text)',
              marginBottom: '6px',
            }}
          >
            Transcritor Judicial
          </h1>
          <p style={{ fontSize: '0.86rem', color: 'var(--color-text-muted)' }}>
            Acesso seguro para transcrição fonética e diarização de oradores
          </p>
        </div>

        {!isConfigured && (
          <div
            style={{
              background: 'var(--color-warning-bg)',
              border: '1px solid var(--color-warning-border)',
              borderRadius: '10px',
              padding: '12px 14px',
              marginBottom: '20px',
              fontSize: '0.8rem',
              color: 'var(--color-warning)',
              display: 'flex',
              gap: '10px',
              alignItems: 'flex-start',
            }}
          >
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Modo de Fundação Firebase:</strong> As variáveis de configuração pública do Firebase client ainda não foram preenchidas no ambiente local. Preencha o <code>.env.local</code> conforme o <code>.env.example</code> para conectar ao Firebase Console.
            </div>
          </div>
        )}

        {/* Tab Toggle */}
        <div
          style={{
            display: 'flex',
            background: 'var(--color-surface-elevated)',
            borderRadius: '10px',
            padding: '4px',
            marginBottom: '24px',
            border: '1px solid var(--color-border)',
          }}
        >
          <button
            id="btn-mode-login"
            type="button"
            onClick={() => {
              setMode('login');
              setLocalError(null);
              clearError();
            }}
            style={{
              flex: 1,
              padding: '9px 0',
              borderRadius: '8px',
              border: 'none',
              background: mode === 'login' ? 'var(--color-primary)' : 'transparent',
              color: mode === 'login' ? '#ffffff' : 'var(--color-text-muted)',
              fontWeight: mode === 'login' ? 600 : 500,
              fontSize: '0.86rem',
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
          >
            Entrar
          </button>
          <button
            id="btn-mode-register"
            type="button"
            onClick={() => {
              setMode('register');
              setLocalError(null);
              clearError();
            }}
            style={{
              flex: 1,
              padding: '9px 0',
              borderRadius: '8px',
              border: 'none',
              background: mode === 'register' ? 'var(--color-primary)' : 'transparent',
              color: mode === 'register' ? '#ffffff' : 'var(--color-text-muted)',
              fontWeight: mode === 'register' ? 600 : 500,
              fontSize: '0.86rem',
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
          >
            Cadastrar-se
          </button>
        </div>

        {/* Google Single Sign-On Button */}
        <button
          type="button"
          onClick={signInWithGoogle}
          disabled={loading}
          style={{
            width: '100%',
            padding: '11px 16px',
            borderRadius: '10px',
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface)',
            color: 'var(--color-text)',
            fontWeight: 600,
            fontSize: '0.88rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            cursor: loading ? 'not-allowed' : 'pointer',
            transition: 'background 0.2s',
            marginBottom: '20px',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.35 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.02 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.35 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
            />
          </svg>
          Continuar com o Google
        </button>

        {/* Divider */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            marginBottom: '20px',
            color: 'var(--color-text-subtle)',
            fontSize: '0.76rem',
          }}
        >
          <div style={{ flex: 1, height: '1px', background: 'var(--color-border)' }} />
          <span>ou utilize seu e-mail</span>
          <div style={{ flex: 1, height: '1px', background: 'var(--color-border)' }} />
        </div>

        {activeError && (
          <div
            style={{
              background: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger-border)',
              borderRadius: '8px',
              padding: '10px 12px',
              color: 'var(--color-danger)',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '18px',
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{activeError}</span>
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                marginBottom: '6px',
              }}
            >
              E-mail profissional
            </label>
            <input
              id="input-auth-email"
              type="email"
              required
              placeholder="advogado@escritorio.adv.br"
              value={email}
              onChange={e => setEmail(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: '8px',
                background: 'var(--color-surface-elevated)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text)',
                fontSize: '0.88rem',
                outline: 'none',
              }}
            />
          </div>

          <div>
            <label
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                marginBottom: '6px',
              }}
            >
              Senha
            </label>
            <input
              id="input-auth-password"
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={e => setPassword(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: '8px',
                background: 'var(--color-surface-elevated)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text)',
                fontSize: '0.88rem',
                outline: 'none',
              }}
            />
          </div>

          {mode === 'register' && (
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--color-text)',
                  marginBottom: '6px',
                }}
              >
                Confirmação de Senha
              </label>
              <input
                id="input-auth-confirm-password"
                type="password"
                required
                placeholder="••••••••"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                  fontSize: '0.88rem',
                  outline: 'none',
                }}
              />
            </div>
          )}

          <button
            id="btn-auth-submit"
            type="submit"
            disabled={loading}
            style={{
              marginTop: '6px',
              width: '100%',
              padding: '11px',
              borderRadius: '8px',
              border: 'none',
              background: 'var(--color-primary)',
              color: '#ffffff',
              fontWeight: 600,
              fontSize: '0.9rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              cursor: loading ? 'not-allowed' : 'pointer',
              boxShadow: '0 4px 14px rgba(27, 81, 77, 0.3)',
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? (
              'Aguarde...'
            ) : mode === 'login' ? (
              <>
                <LogIn size={16} /> Entrar na Plataforma
              </>
            ) : (
              <>
                <UserPlus size={16} /> Criar Conta Segura
              </>
            )}
          </button>
        </form>

        {/* Security / LGPD Footer Notice */}
        <div
          style={{
            marginTop: '28px',
            paddingTop: '18px',
            borderTop: '1px solid var(--color-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            color: 'var(--color-text-muted)',
            fontSize: '0.74rem',
            textAlign: 'center',
          }}
        >
          <Shield size={14} color="var(--color-primary)" />
          <span>Isolamento estrito multi-tenant e conformidade LGPD.</span>
        </div>
      </div>
    </div>
  );
}
