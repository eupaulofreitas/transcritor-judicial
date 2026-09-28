'use client';

import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle, Trash2, X, Loader2, Ban, AlertCircle } from 'lucide-react';
import { TranscriptionStatus } from '@/domain/enums/transcription-enums';

export interface DeleteConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  sessionTitle: string;
  status: TranscriptionStatus;
  mode?: 'delete' | 'cancel';
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  sessionTitle,
  status,
  mode,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  // Determine if this is a cancellation of active job or a permanent deletion
  const isActive = status === 'uploaded' || status === 'queued' || status === 'processing';
  const isCancelMode = mode ? mode === 'cancel' : isActive;

  // Lock body scroll and focus initial button when modal opens
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus cancel/back button on open for safe keyboard navigation
    const timeout = setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 50);

    return () => {
      document.body.style.overflow = previousOverflow;
      clearTimeout(timeout);
    };
  }, [isOpen]);

  // Handle ESC key press
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isProcessing, onClose]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    try {
      setIsProcessing(true);
      setError(null);
      await onConfirm();
      onClose();
    } catch (err: unknown) {
      console.error('Erro ao processar solicitação no modal:', err);
      setError(err instanceof Error ? err.message : 'Falha ao processar solicitação.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && !isProcessing) {
      onClose();
    }
  };

  return (
    <div
      onClick={handleBackdropClick}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
        boxSizing: 'border-box',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        className="animate-fade-in"
        style={{
          backgroundColor: '#0f172a',
          border: isCancelMode
            ? '1px solid rgba(245, 158, 11, 0.3)'
            : '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.05)',
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '20px 24px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            backgroundColor: 'rgba(15, 23, 42, 0.8)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                backgroundColor: isCancelMode
                  ? 'rgba(245, 158, 11, 0.15)'
                  : 'rgba(239, 68, 68, 0.15)',
                border: isCancelMode
                  ? '1px solid rgba(245, 158, 11, 0.3)'
                  : '1px solid rgba(239, 68, 68, 0.3)',
                color: isCancelMode ? '#f59e0b' : '#ef4444',
              }}
            >
              {isCancelMode ? <Ban size={22} /> : <AlertTriangle size={22} />}
            </div>
            <div>
              <h2
                id="confirm-dialog-title"
                style={{
                  fontSize: '1.125rem',
                  fontWeight: 700,
                  color: '#f8fafc',
                  margin: 0,
                  lineHeight: 1.3,
                }}
              >
                {isCancelMode ? 'Cancelar Processamento' : 'Excluir Sessão Definitivamente'}
              </h2>
              <div style={{ marginTop: '4px' }}>
                <span
                  style={{
                    display: 'inline-block',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    letterSpacing: '0.02em',
                    backgroundColor: isCancelMode
                      ? 'rgba(245, 158, 11, 0.15)'
                      : 'rgba(239, 68, 68, 0.15)',
                    color: isCancelMode ? '#fbbf24' : '#f87171',
                    border: isCancelMode
                      ? '1px solid rgba(245, 158, 11, 0.25)'
                      : '1px solid rgba(239, 68, 68, 0.25)',
                  }}
                >
                  {isCancelMode ? 'Interrupção segura' : 'Ação irreversível'}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            disabled={isProcessing}
            aria-label="Fechar"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: isProcessing ? 'not-allowed' : 'pointer',
              padding: '8px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.15s ease, color 0.15s ease',
              opacity: isProcessing ? 0.4 : 1,
            }}
            onMouseEnter={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                e.currentTarget.style.color = '#ffffff';
              }
            }}
            onMouseLeave={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = '#94a3b8';
              }
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div
          id="confirm-dialog-desc"
          style={{
            padding: '22px 24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            boxSizing: 'border-box',
          }}
        >
          {/* Selected Session Card */}
          <div
            style={{
              backgroundColor: 'rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
              padding: '12px 16px',
            }}
          >
            <span
              style={{
                display: 'block',
                fontSize: '0.75rem',
                color: '#94a3b8',
                fontWeight: 500,
                marginBottom: '2px',
              }}
            >
              {isCancelMode ? 'Sessão:' : 'Sessão selecionada:'}
            </span>
            <span
              style={{
                display: 'block',
                fontSize: '0.92rem',
                fontWeight: 600,
                color: '#f1f5f9',
                wordBreak: 'break-word',
              }}
            >
              {sessionTitle || 'Sem título'}
            </span>
          </div>

          {/* Context Explanation */}
          {isCancelMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p style={{ fontSize: '0.88rem', color: '#cbd5e1', lineHeight: 1.5, margin: 0 }}>
                O processamento desta sessão será interrompido de forma segura.
              </p>

              {/* Informative Box */}
              <div
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.08)',
                  border: '1px solid rgba(245, 158, 11, 0.22)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  color: '#fcd34d',
                }}
              >
                <p
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    margin: '0 0 8px 0',
                    color: '#fbbf24',
                  }}
                >
                  Informações sobre o cancelamento:
                </p>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '20px',
                    fontSize: '0.8rem',
                    lineHeight: 1.6,
                    color: '#fde68a',
                  }}
                >
                  <li>O processamento atual será cancelado;</li>
                  <li>Nenhum resultado incompleto será considerado final;</li>
                  <li>A sessão poderá ficar marcada como “Cancelada”;</li>
                  <li>Os recursos de computação serão liberados imediatamente.</li>
                </ul>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p style={{ fontSize: '0.88rem', color: '#cbd5e1', lineHeight: 1.5, margin: 0 }}>
                Tem certeza de que deseja excluir esta sessão de transcrição?
              </p>

              {/* Warning Destructive Box */}
              <div
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                  border: '1px solid rgba(239, 68, 68, 0.22)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  color: '#fca5a5',
                }}
              >
                <p
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    margin: '0 0 8px 0',
                    color: '#f87171',
                  }}
                >
                  Esta ação apagará permanentemente:
                </p>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '20px',
                    fontSize: '0.8rem',
                    lineHeight: 1.6,
                    color: '#fecaca',
                  }}
                >
                  <li>A transcrição;</li>
                  <li>Os blocos de texto;</li>
                  <li>As identificações dos falantes;</li>
                  <li>O arquivo de mídia original;</li>
                  <li>Demais dados associados exclusivamente à sessão.</li>
                </ul>
                <p
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: '#f87171',
                    margin: '10px 0 0 0',
                  }}
                >
                  Esta ação não pode ser desfeita.
                </p>
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '12px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#f87171',
                fontSize: '0.82rem',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '16px 24px',
            backgroundColor: 'rgba(10, 15, 29, 0.65)',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <button
            ref={cancelBtnRef}
            id="btn-cancel-delete-modal"
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '10px',
              padding: '10px 18px',
              color: '#cbd5e1',
              fontSize: '0.86rem',
              fontWeight: 500,
              cursor: isProcessing ? 'not-allowed' : 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
              minHeight: '42px',
            }}
            onMouseEnter={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.25)';
                e.currentTarget.style.color = '#ffffff';
              }
            }}
            onMouseLeave={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                e.currentTarget.style.color = '#cbd5e1';
              }
            }}
          >
            {isCancelMode ? 'Voltar' : 'Cancelar'}
          </button>

          <button
            id="btn-confirm-delete-modal"
            type="button"
            onClick={handleConfirm}
            disabled={isProcessing}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              backgroundColor: isCancelMode ? '#d97706' : '#dc2626',
              backgroundImage: isCancelMode
                ? 'linear-gradient(135deg, #f59e0b, #d97706)'
                : 'linear-gradient(135deg, #ef4444, #dc2626)',
              border: 'none',
              borderRadius: '10px',
              padding: '10px 20px',
              color: '#ffffff',
              fontSize: '0.86rem',
              fontWeight: 600,
              cursor: isProcessing ? 'wait' : 'pointer',
              boxShadow: isCancelMode
                ? '0 4px 14px rgba(245, 158, 11, 0.35)'
                : '0 4px 14px rgba(239, 68, 68, 0.35)',
              transition: 'opacity 0.15s ease, transform 0.15s ease, filter 0.15s ease',
              opacity: isProcessing ? 0.7 : 1,
              minHeight: '42px',
            }}
            onMouseEnter={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.filter = 'brightness(1.1)';
              }
            }}
            onMouseLeave={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.filter = 'none';
              }
            }}
          >
            {isProcessing ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{isCancelMode ? 'Cancelando...' : 'Excluindo...'}</span>
              </>
            ) : (
              <>
                {isCancelMode ? <Ban size={16} /> : <Trash2 size={16} />}
                <span>{isCancelMode ? 'Cancelar Processamento' : 'Excluir Definitivamente'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
