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
          backgroundColor: 'var(--color-surface)',
          border: isCancelMode
            ? '1px solid var(--color-warning-border)'
            : '1px solid var(--color-danger-border)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-elevated)',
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
            borderBottom: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface-elevated)',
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
                  ? 'var(--color-warning-bg)'
                  : 'var(--color-danger-bg)',
                border: isCancelMode
                  ? '1px solid var(--color-warning-border)'
                  : '1px solid var(--color-danger-border)',
                color: isCancelMode ? 'var(--color-warning)' : 'var(--color-danger)',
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
                  color: 'var(--color-text)',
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
                      ? 'var(--color-warning-bg)'
                      : 'var(--color-danger-bg)',
                    color: isCancelMode ? 'var(--color-warning)' : 'var(--color-danger)',
                    border: isCancelMode
                      ? '1px solid var(--color-warning-border)'
                      : '1px solid var(--color-danger-border)',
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
              color: 'var(--color-text-muted)',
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
                e.currentTarget.style.backgroundColor = 'var(--color-surface-elevated)';
                e.currentTarget.style.color = 'var(--color-text)';
              }
            }}
            onMouseLeave={(e) => {
              if (!isProcessing) {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = 'var(--color-text-muted)';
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
              backgroundColor: 'var(--color-surface-elevated)',
              border: '1px solid var(--color-border)',
              borderRadius: '10px',
              padding: '12px 16px',
            }}
          >
            <span
              style={{
                display: 'block',
                fontSize: '0.75rem',
                color: 'var(--color-text-muted)',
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
                color: 'var(--color-text)',
                wordBreak: 'break-word',
              }}
            >
              {sessionTitle || 'Sem título'}
            </span>
          </div>

          {/* Context Explanation */}
          {isCancelMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p style={{ fontSize: '0.88rem', color: 'var(--color-text)', lineHeight: 1.5, margin: 0 }}>
                O processamento desta sessão será interrompido de forma segura.
              </p>

              {/* Informative Box */}
              <div
                style={{
                  backgroundColor: 'var(--color-warning-bg)',
                  border: '1px solid var(--color-warning-border)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  color: 'var(--color-warning)',
                }}
              >
                <p
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    margin: '0 0 8px 0',
                    color: 'var(--color-warning)',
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
                    color: 'var(--color-warning)',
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
              <p style={{ fontSize: '0.88rem', color: 'var(--color-text)', lineHeight: 1.5, margin: 0 }}>
                Tem certeza de que deseja excluir esta sessão de transcrição?
              </p>

              {/* Warning Destructive Box */}
              <div
                style={{
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger-border)',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  color: 'var(--color-danger)',
                }}
              >
                <p
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    margin: '0 0 8px 0',
                    color: 'var(--color-danger)',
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
                    color: 'var(--color-danger)',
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
                    color: 'var(--color-danger)',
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
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger-border)',
                color: 'var(--color-danger)',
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
            backgroundColor: 'var(--color-surface-elevated)',
            borderTop: '1px solid var(--color-border)',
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
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: '10px',
              padding: '10px 18px',
              color: 'var(--color-text)',
              fontSize: '0.86rem',
              fontWeight: 500,
              cursor: isProcessing ? 'not-allowed' : 'pointer',
              transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
              minHeight: '42px',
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
              backgroundColor: isCancelMode ? 'var(--color-warning)' : 'var(--color-danger)',
              border: 'none',
              borderRadius: '10px',
              padding: '10px 20px',
              color: '#ffffff',
              fontSize: '0.86rem',
              fontWeight: 600,
              cursor: isProcessing ? 'wait' : 'pointer',
              boxShadow: isCancelMode
                ? '0 4px 14px rgba(139, 114, 72, 0.35)'
                : '0 4px 14px rgba(135, 84, 66, 0.35)',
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
