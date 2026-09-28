'use client';

import React, { useState, useRef, useCallback, useMemo } from 'react';
import {
  X,
  Users,
  Check,
  AlertCircle,
  Play,
  Pause,
  RotateCw,
  Video,
  Volume2,
} from 'lucide-react';
import { Speaker, TranscriptSegment, AudioMetadata } from '@/domain/entities/transcription-job';
import { formatTimestampFull, isGenericSpeakerName } from '@/domain/formatting/time-format';

interface SpeakerModalProps {
  jobId: string;
  speakers: Speaker[];
  segments?: TranscriptSegment[];
  audioMetadata?: AudioMetadata | null;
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

// Deterministic ranking for representative speech segments
export function rankRepresentativeSegments(
  segments: TranscriptSegment[] = [],
  speakerId: string
): TranscriptSegment[] {
  const matching = segments.filter(
    (s) => s.speakerId === speakerId || s.technicalLabel === speakerId
  );
  if (matching.length === 0) return [];

  const scored = matching.map((seg) => {
    const dur = seg.endTime - seg.startTime;
    const wordCount = seg.text.trim().split(/\s+/).filter(Boolean).length;
    let score = 0;
    // 1. Prioritize segments without needsReview
    if (!seg.needsReview) score += 50;
    // 2. Prioritize duration sufficient for voice recognition (~3 to 15s)
    if (dur >= 3 && dur <= 15) score += 40;
    else if (dur >= 2 && dur <= 25) score += 20;
    // 3. Non-trivial text length
    if (wordCount >= 4) score += 30;
    // 4. Confidence
    if (seg.confidence && seg.confidence >= 0.85) score += 10;

    return { seg, score };
  });

  // Sort by score descending; tie-breaker: chronological order
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.seg.startTime - b.seg.startTime;
  });

  return scored.map((s) => s.seg);
}

export function SpeakerModal({
  jobId,
  speakers,
  segments = [],
  audioMetadata,
  token,
  onClose,
  onSaved,
}: SpeakerModalProps) {
  // Form state: initial displayName is EMPTY if it's only a technical label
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
      displayName: isGenericSpeakerName(s.displayName, s.technicalLabel, s.speakerId)
        ? ''
        : s.displayName || '',
      role: s.role || '',
      notes: s.notes || '',
    }))
  );

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Contextual Preview Player State (Single reusable player inside the modal)
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [speakerSegmentIndexes, setSpeakerSegmentIndexes] = useState<Record<string, number>>({});
  const [isPlayingSnippet, setIsPlayingSnippet] = useState(false);

  const isVideo = audioMetadata?.mimeType?.toLowerCase().includes('video');
  const mediaSrc = (jobId && token) ? `/api/transcriptions/${jobId}/media` : '';

  // Pre-calculate ranked segments for each speaker
  const rankedSegmentsBySpeaker = useMemo(() => {
    const map: Record<string, TranscriptSegment[]> = {};
    for (const spk of speakers) {
      map[spk.speakerId] = rankRepresentativeSegments(segments, spk.speakerId);
    }
    return map;
  }, [speakers, segments]);

  const activeSpeakerSegments = activeSpeakerId
    ? rankedSegmentsBySpeaker[activeSpeakerId] || []
    : [];
  const currentSegmentIndex = activeSpeakerId ? speakerSegmentIndexes[activeSpeakerId] || 0 : 0;
  const currentSnippet: TranscriptSegment | null =
    activeSpeakerSegments.length > 0 ? activeSpeakerSegments[currentSegmentIndex] : null;

  // Auto-pause when snippet endTime is reached
  const handleTimeUpdate = useCallback(() => {
    if (!mediaRef.current || !currentSnippet) return;
    const cur = mediaRef.current.currentTime;

    if (cur >= currentSnippet.endTime) {
      mediaRef.current.pause();
      mediaRef.current.currentTime = currentSnippet.startTime;
      setIsPlayingSnippet(false);
    }
  }, [currentSnippet]);

  const playSnippet = useCallback((snippet: TranscriptSegment) => {
    if (!mediaRef.current) return;
    mediaRef.current.currentTime = snippet.startTime;
    mediaRef.current
      .play()
      .then(() => {
        setIsPlayingSnippet(true);
      })
      .catch((err) => {
        console.error('Falha ao reproduzir trecho contextual de falante:', err);
        setIsPlayingSnippet(false);
      });
  }, []);

  const handleSelectSpeakerSnippet = useCallback(
    (speakerId: string) => {
      const spkSegments = rankedSegmentsBySpeaker[speakerId] || [];
      if (spkSegments.length === 0) return;

      if (activeSpeakerId === speakerId && isPlayingSnippet) {
        // Toggle pause
        mediaRef.current?.pause();
        setIsPlayingSnippet(false);
        return;
      }

      const idx = speakerSegmentIndexes[speakerId] || 0;
      const snippet = spkSegments[idx] || spkSegments[0];
      setActiveSpeakerId(speakerId);
      playSnippet(snippet);
    },
    [activeSpeakerId, isPlayingSnippet, rankedSegmentsBySpeaker, speakerSegmentIndexes, playSnippet]
  );

  const handleNextSnippet = useCallback(
    (speakerId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      const spkSegments = rankedSegmentsBySpeaker[speakerId] || [];
      if (spkSegments.length <= 1) return;

      const nextIdx = ((speakerSegmentIndexes[speakerId] || 0) + 1) % spkSegments.length;
      setSpeakerSegmentIndexes((prev) => ({ ...prev, [speakerId]: nextIdx }));

      const nextSnippet = spkSegments[nextIdx];
      setActiveSpeakerId(speakerId);
      playSnippet(nextSnippet);
    },
    [rankedSegmentsBySpeaker, speakerSegmentIndexes, playSnippet]
  );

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

    // Stop playback if playing
    if (mediaRef.current) {
      mediaRef.current.pause();
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      // Save each modified speaker via PATCH
      for (const item of formData) {
        const trimmedName = item.displayName.trim();
        const cleanName =
          trimmedName && !isGenericSpeakerName(trimmedName, item.technicalLabel, item.speakerId)
            ? trimmedName
            : '';

        const payload = {
          speakerId: item.speakerId,
          displayName: cleanName,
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

      const updatedSpeakers: Speaker[] = formData.map((item) => {
        const trimmedName = item.displayName.trim();
        const cleanName =
          trimmedName && !isGenericSpeakerName(trimmedName, item.technicalLabel, item.speakerId)
            ? trimmedName
            : undefined;
        return {
          speakerId: item.speakerId,
          technicalLabel: item.technicalLabel,
          displayName: cleanName,
          role: item.role.trim() || undefined,
          notes: item.notes.trim() || undefined,
          manuallyConfirmed: true,
          updatedAt: new Date(),
        };
      });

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
        background: 'rgba(20, 37, 43, 0.6)',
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
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-elevated)',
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
            borderBottom: '1px solid var(--color-border)',
            background: 'var(--color-surface-elevated)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                background: 'var(--color-primary-light)',
                color: 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid rgba(27, 81, 77, 0.2)',
              }}
            >
              <Users size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Identificar Falantes
              </h2>
              <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: '2px 0 0' }}>
                Ouça trechos reais de cada participante para atribuir nomes civis e funções com 100% de precisão.
              </p>
            </div>
          </div>
          <button
            id="btn-close-speakers-modal"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--color-text-muted)',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* SINGLE REUSABLE CONTEXTUAL PLAYER BAR */}
        <div
          style={{
            background: 'var(--color-surface-elevated)',
            borderBottom: '1px solid var(--color-border)',
            padding: '12px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {/* Native media element mounted once, invisible or rendering video preview */}
          {isVideo ? (
            <div
              style={{
                display: isVideo && currentSnippet ? 'flex' : 'none',
                justifyContent: 'center',
                maxHeight: '140px',
                background: '#000000',
                borderRadius: '6px',
                overflow: 'hidden',
                marginBottom: '6px',
              }}
            >
              <video
                ref={(el) => {
                  if (el) mediaRef.current = el;
                }}
                src={mediaSrc}
                onTimeUpdate={handleTimeUpdate}
                playsInline
                style={{ maxHeight: '140px', width: '100%', objectFit: 'contain' }}
              />
            </div>
          ) : (
            <audio
              ref={(el) => {
                if (el) mediaRef.current = el;
              }}
              src={mediaSrc}
              onTimeUpdate={handleTimeUpdate}
            />
          )}

          {currentSnippet ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '220px' }}>
                <span
                  style={{
                    fontFamily: 'monospace',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    background: 'var(--color-primary-light)',
                    color: 'var(--color-primary)',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    border: '1px solid rgba(27, 81, 77, 0.25)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  [{formatTimestampFull(currentSnippet.startTime)} –{' '}
                  {formatTimestampFull(currentSnippet.endTime)}]
                </span>
                <span
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--color-text)',
                    fontStyle: 'italic',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '360px',
                  }}
                  title={currentSnippet.text}
                >
                  &ldquo;{currentSnippet.text}&rdquo;
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {activeSpeakerSegments.length > 1 && (
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                    Trecho {currentSegmentIndex + 1} de {activeSpeakerSegments.length}
                  </span>
                )}
                {isPlayingSnippet && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '0.72rem',
                      color: 'var(--color-primary)',
                      fontWeight: 600,
                    }}
                  >
                    <span
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        background: 'var(--color-primary)',
                        animation: 'pulse 1s infinite',
                      }}
                    />
                    Reproduzindo
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Volume2 size={14} color="var(--color-primary)" />
              <span>Clique no botão <strong>&ldquo;Ouvir trecho&rdquo;</strong> de qualquer falante para reproduzir uma amostra de áudio/vídeo.</span>
            </div>
          )}
        </div>

        {/* Content Body */}
        <form
          onSubmit={handleSave}
          style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}
        >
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
                  background: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger-border)',
                  color: 'var(--color-danger)',
                  fontSize: '0.82rem',
                }}
              >
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {formData.map((item, idx) => {
              const spkSegments = rankedSegmentsBySpeaker[item.speakerId] || [];
              const isSelected = activeSpeakerId === item.speakerId;
              const hasMultipleSegments = spkSegments.length > 1;

              return (
                <div
                  key={item.speakerId}
                  style={{
                    background: isSelected ? 'var(--color-primary-light)' : 'var(--color-surface)',
                    border: isSelected
                      ? '1px solid var(--color-primary)'
                      : '1px solid var(--color-border)',
                    borderRadius: '10px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    transition: 'border-color 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontFamily: 'monospace',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          background: 'var(--color-surface-elevated)',
                          color: 'var(--color-primary)',
                          padding: '2px 8px',
                          borderRadius: '4px',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        {item.technicalLabel}
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-text)' }}>
                        Falante {idx + 1}
                      </span>
                    </div>

                    {/* Preview controls */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {spkSegments.length > 0 ? (
                        <>
                          <button
                            id={`btn-play-snippet-${item.speakerId}`}
                            type="button"
                            onClick={() => handleSelectSpeakerSnippet(item.speakerId)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              background:
                                isSelected && isPlayingSnippet
                                  ? 'var(--color-danger)'
                                  : 'var(--color-primary)',
                              border: 'none',
                              color: '#ffffff',
                              borderRadius: '6px',
                              padding: '5px 12px',
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)',
                            }}
                          >
                            {isSelected && isPlayingSnippet ? (
                              <>
                                <Pause size={13} /> Pausar Trecho
                              </>
                            ) : (
                              <>
                                {isVideo ? <Video size={13} /> : <Play size={13} />}
                                {isVideo ? 'Ver Trecho' : 'Reproduzir Trecho'}
                              </>
                            )}
                          </button>

                          {hasMultipleSegments && (
                            <button
                              id={`btn-next-snippet-${item.speakerId}`}
                              type="button"
                              onClick={(e) => handleNextSnippet(item.speakerId, e)}
                              title="Ouvir outro trecho deste falante"
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                background: 'var(--color-surface-elevated)',
                                border: '1px solid var(--color-border)',
                                color: 'var(--color-text)',
                                borderRadius: '6px',
                                padding: '5px 8px',
                                fontSize: '0.72rem',
                                cursor: 'pointer',
                              }}
                            >
                              <RotateCw size={12} />
                              Outro trecho
                            </button>
                          )}
                        </>
                      ) : (
                        <span style={{ fontSize: '0.72rem', color: 'var(--color-text-subtle)' }}>
                          Nenhum trecho registrado
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.73rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                        Nome Completo / Identificação
                      </label>
                      <input
                        id={`input-speaker-name-${item.speakerId}`}
                        type="text"
                        placeholder="Ex.: Dr. João da Silva"
                        value={item.displayName}
                        onChange={(e) => handleChange(idx, 'displayName', e.target.value)}
                        style={{
                          width: '100%',
                          background: 'var(--color-surface-elevated)',
                          border: '1px solid var(--color-border)',
                          borderRadius: '6px',
                          padding: '8px 10px',
                          color: 'var(--color-text)',
                          fontSize: '0.84rem',
                          outline: 'none',
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.73rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                        Função no Processo
                      </label>
                      <select
                        id={`select-speaker-role-${item.speakerId}`}
                        value={STANDARD_ROLES.includes(item.role) ? item.role : item.role ? 'Outro' : ''}
                        onChange={(e) => handleChange(idx, 'role', e.target.value)}
                        style={{
                          width: '100%',
                          background: 'var(--color-surface-elevated)',
                          border: '1px solid var(--color-border)',
                          borderRadius: '6px',
                          padding: '8px 10px',
                          color: 'var(--color-text)',
                          fontSize: '0.84rem',
                          outline: 'none',
                        }}
                      >
                        <option value="">Selecione...</option>
                        {STANDARD_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.73rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                      Observações / Anotações
                    </label>
                    <input
                      id={`input-speaker-notes-${item.speakerId}`}
                      type="text"
                      placeholder="Ex.: OAB/SP 123.456, Réu, Representante do Autor..."
                      value={item.notes}
                      onChange={(e) => handleChange(idx, 'notes', e.target.value)}
                      style={{
                        width: '100%',
                        background: 'var(--color-surface-elevated)',
                        border: '1px solid var(--color-border)',
                        borderRadius: '6px',
                        padding: '7px 10px',
                        color: 'var(--color-text)',
                        fontSize: '0.82rem',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer Actions */}
          <div
            style={{
              padding: '16px 24px',
              borderTop: '1px solid var(--color-border)',
              background: 'var(--color-surface-elevated)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '12px',
            }}
          >
            <button
              id="btn-cancel-speakers-modal"
              type="button"
              onClick={onClose}
              style={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text)',
                padding: '9px 18px',
                borderRadius: '8px',
                fontSize: '0.84rem',
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
            <button
              id="btn-save-speakers"
              type="submit"
              disabled={isSaving}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'var(--color-primary)',
                color: '#ffffff',
                border: 'none',
                padding: '9px 20px',
                borderRadius: '8px',
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: isSaving ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 14px rgba(27, 81, 77, 0.3)',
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
