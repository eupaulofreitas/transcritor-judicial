'use client';

import React, { useState } from 'react';
import { AlertTriangle, Trash2, X, Loader2, Ban } from 'lucide-react';
import { TranscriptionStatus } from '@/domain/enums/transcription-enums';

interface DeleteConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  sessionTitle: string;
  status: TranscriptionStatus;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  sessionTitle,
  status,
}) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isActive = status === 'uploaded' || status === 'queued' || status === 'processing';

  const handleConfirm = async () => {
    try {
      setIsDeleting(true);
      setError(null);
      await onConfirm();
      onClose();
    } catch (err: unknown) {
      console.error('Erro ao excluir sessão:', err);
      setError(err instanceof Error ? err.message : 'Falha ao processar exclusão da sessão.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
      >
        {/* Header */}
        <div className="p-6 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl ${isActive ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
              {isActive ? <Ban className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            </div>
            <div>
              <h2 id="delete-dialog-title" className="text-lg font-bold text-white">
                {isActive ? 'Cancelar e Excluir Sessão' : 'Excluir Sessão Definitivamente'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {isActive ? 'Processamento em andamento' : 'Ação irreversível'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isDeleting}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          <div className="p-3.5 bg-slate-950/70 border border-slate-800/80 rounded-xl">
            <p className="text-xs text-slate-400 font-medium">Sessão selecionada:</p>
            <p className="text-sm font-semibold text-slate-200 truncate mt-0.5">{sessionTitle}</p>
          </div>

          {isActive ? (
            <div className="text-sm text-slate-300 space-y-2">
              <p>
                Esta sessão está atualmente <strong>{status === 'processing' ? 'em processamento' : 'na fila'}</strong>.
              </p>
              <p className="text-xs text-amber-300/90 bg-amber-500/10 p-3 rounded-xl border border-amber-500/20">
                O cancelamento seguro será solicitado imediatamente. O executor de transcrição interromperá o processamento entre etapas e os arquivos serão removidos sem persistir resultados parciais.
              </p>
            </div>
          ) : (
            <div className="text-sm text-slate-300 space-y-2">
              <p>
                Tem certeza de que deseja excluir esta sessão de transcrição?
              </p>
              <p className="text-xs text-red-300/90 bg-red-500/10 p-3 rounded-xl border border-red-500/20">
                Esta ação apagará permanentemente a transcrição, blocos de texto, falantes identificados e o arquivo de mídia original do armazenamento. Esta ação não pode ser desfeita.
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 text-xs text-red-400 bg-red-950/30 border border-red-800/50 rounded-xl">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-6 bg-slate-950/40 border-t border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2.5 text-sm font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isDeleting}
            className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white rounded-xl shadow-lg transition-all disabled:opacity-50 ${
              isActive 
                ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-900/20' 
                : 'bg-red-600 hover:bg-red-500 shadow-red-900/20'
            }`}
          >
            {isDeleting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Processando...
              </>
            ) : (
              <>
                <Trash2 className="w-4 h-4" />
                {isActive ? 'Confirmar Cancelamento' : 'Excluir Definitivamente'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
