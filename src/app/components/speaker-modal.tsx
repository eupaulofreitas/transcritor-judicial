'use client';

import React, { useState } from 'react';
import { X, Users, Check, AlertCircle } from 'lucide-react';
import { Speaker } from '@/domain/entities/transcription-job';

interface SpeakerModalProps {
  jobId: string;
  speakers: Speaker[];
  token: string | null;
  onClose: () => void;
  onSaved: (updatedSpeakers: Speaker[]) => void;
}

const STANDARD_ROLES = [
  'Magistrado(a)',
  'Advogado(a)',
  'Parte',
  'Testemunha',
  'Perito(a)',
  'Ministério Público',
  'Servidor(a)',
  'Intérprete',
  'Outro',
];

export function SpeakerModal({
  jobId,
  speakers,
  token,
  onClose,
  onSaved,
}: SpeakerModalProps) {
  const [formData, setFormData] = useState<
    Array<{
      speakerId: string;
      technicalLabel: string;
      displayName: string;
      role: string;
      notes: string;
    }>
  >(
    speakers.map((s) => ({
      speakerId: s.speakerId,
      technicalLabel: s.technicalLabel || s.speakerId,
      displayName: s.displayName || '',
      role: s.role || '',
      notes: s.notes || '',
    }))
  );

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = (
    index: number,
    field: 'displayName' | 'role' | 'notes',
    value: string
  ) => {
    setFormData((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      // Save each modified speaker via PATCH
      for (const item of formData) {
        const payload = {
          speakerId: item.speakerId,
          displayName: item.displayName.trim() || item.technicalLabel,
          role: item.role.trim() || undefined,
          notes: item.notes.trim() || undefined,
        };

        const res = await fetch(`/api/transcriptions/${jobId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Falha ao salvar identificação dos falantes.');
        }
      }

      const updatedSpeakers: Speaker[] = formData.map((item) => ({
        speakerId: item.speakerId,
        technicalLabel: item.technicalLabel,
        displayName: item.displayName.trim() || item.technicalLabel,
        role: item.role.trim() || undefined,
        notes: item.notes.trim() || undefined,
        manuallyConfirmed: true,
        updatedAt: new Date(),
      }));

      onSaved(updatedSpeakers);
      onClose();
    } catch (err: unknown) {
      console.error('Erro ao salvar falantes:', err);
      setError(err instanceof Error ? err.message : 'Erro ao salvar falantes.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '16px',
      }}
    >
      <div
        style={{
          background: '#0f172a',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '650px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 40px -10px rgba(0, 0, 0, 0.6)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '18px 24px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'rgba(99, 102, 241, 0.15)',
                color: '#818cf8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Users size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, color: '#f8fafc', margin: 0 }}>
                Identificar Falantes
              </h2>
              <p style={{ fontSize: '0.75rem', color: '#94a3b8', margin: '2px 0 0' }}>
                Atribua nomes reais e funções aos participantes identificados na audiência.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
          <div
            style={{
              padding: '20px 24px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            {error && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  color: '#f87171',
                  fontSize: '0.82rem',
                }}
              >
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {formData.map((item, idx) => (
              <div
                key={item.speakerId}
                style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '10px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span
                    style={{
                      fontFamily: 'monospace',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      background: 'rgba(99, 102, 241, 0.2)',
                      color: '#a5b4fc',
                      padding: '2px 8px',
                      borderRadius: '4px',
                    }}
                  >
                    {item.technicalLabel}
                  </span>
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                    Falante {idx + 1}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.73rem', color: '#94a3b8', marginBottom: '4px' }}>
                      Nome Completo / Identificação
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Dr. João da Silva"
                      value={item.displayName}
                      onChange={(e) => handleChange(idx, 'displayName', e.target.value)}
                      style={{
                        width: '100%',
                        background: 'rgba(0, 0, 0, 0.4)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        borderRadius: '6px',
                        padding: '8px 10px',
                        color: '#f8fafc',
                        fontSize: '0.84rem',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.73rem', color: '#94a3b8', marginBottom: '4px' }}>
                      Função no Processo
                    </label>
                    <select
                      value={STANDARD_ROLES.includes(item.role) ? item.role : item.role ? 'Outro' : ''}
                      onChange={(e) => handleChange(idx, 'role', e.target.value)}
                      style={{
                        width: '100%',
                        background: '#1e293b',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        borderRadius: '6px',
                        padding: '8px 10px',
                        color: '#f8fafc',
                        fontSize: '0.84rem',
                      }}
                    >
                      <option value="">Selecione uma função...</option>
                      {STANDARD_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.73rem', color: '#94a3b8', marginBottom: '4px' }}>
                    Observações / Registro (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: OAB/SP 123.456 ou Testemunha arrolada pelo Autor"
                    value={item.notes}
                    onChange={(e) => handleChange(idx, 'notes', e.target.value)}
                    style={{
                      width: '100%',
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      borderRadius: '6px',
                      padding: '7px 10px',
                      color: '#cbd5e1',
                      fontSize: '0.8rem',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Footer Actions */}
          <div
            style={{
              padding: '16px 24px',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '12px',
              background: 'rgba(15, 23, 42, 0.95)',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                borderRadius: '8px',
                padding: '8px 16px',
                color: '#94a3b8',
                fontSize: '0.84rem',
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                border: 'none',
                borderRadius: '8px',
                padding: '8px 20px',
                color: '#ffffff',
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: isSaving ? 'wait' : 'pointer',
              }}
            >
              <Check size={16} />
              {isSaving ? 'Salvando...' : 'Salvar Identificações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
