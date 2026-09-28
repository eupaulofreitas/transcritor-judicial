'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FileAudio,
  Scale,
  Users,
  Search,
  Plus,
  CheckCircle2,
  AlertCircle,
  Copy,
  Layers,
  FileText,
  LogOut,
  UploadCloud,
  FileVideo,
  Trash2,
  Loader2,
  UserCheck,
  Clock,
  Activity,
  Ban,
  KeyRound,
  Video,
  Check,
} from 'lucide-react';
import { TranscriptionJobProps, Speaker, TranscriptSegment } from '@/domain/entities/transcription-job';
import { TranscriptionType, TranscriptionStatus } from '@/domain/enums/transcription-enums';
import { useAuth } from '@/infrastructure/auth/auth-context';
import { AuthView } from '@/app/components/auth-view';
import { MediaPlayer, formatTimeDisplay } from '@/app/components/media-player';
import { SpeakerModal } from '@/app/components/speaker-modal';
import { TranscriptionReport } from '@/app/components/transcription-report';
import { DeleteConfirmModal } from '@/app/components/delete-confirm-modal';
import {
  buildTranscriptionReportData,
  formatTranscriptOnlyPlainText,
  isGenericSpeakerName,
  formatDateTimeCuiaba,
} from '@/domain/report/transcription-report.dto';

const STAGE_LABELS: Record<string, string> = {
  queued: 'Na fila',
  downloading: 'Baixando arquivo',
  preparing: 'Preparando mídia',
  chunking: 'Segmentando áudio',
  transcribing: 'Transcrevendo',
  consolidating: 'Consolidando transcrição',
  saving: 'Salvando resultado',
  completed: 'Concluído',
  failed: 'Falha',
  cancelled: 'Cancelado',
};

const STATUS_LABELS: Record<TranscriptionStatus, string> = {
  pending: 'Pendente',
  uploading: 'Enviando',
  uploaded: 'Arquivo enviado',
  queued: 'Na fila',
  processing: 'Processando',
  completed: 'Concluído',
  failed: 'Falha',
  cancelled: 'Cancelado',
};

const TYPE_LABELS: Record<TranscriptionType, string> = {
  general: 'Geral',
  hearing: 'Audiência',
  deposition: 'Depoimento',
  meeting: 'Reunião',
  interview: 'Entrevista',
};

function getStatusBadgeStyle(status: TranscriptionStatus): React.CSSProperties {
  switch (status) {
    case 'completed':
      return {
        background: 'var(--color-success-bg)',
        color: 'var(--color-success)',
        border: '1px solid var(--color-success-border)',
      };
    case 'processing':
      return {
        background: 'var(--color-warning-bg)',
        color: 'var(--color-warning)',
        border: '1px solid var(--color-warning-border)',
      };
    case 'uploaded':
    case 'queued':
      return {
        background: 'var(--color-primary-light)',
        color: 'var(--color-primary)',
        border: '1px solid rgba(27, 81, 77, 0.25)',
      };
    case 'failed':
      return {
        background: 'var(--color-danger-bg)',
        color: 'var(--color-danger)',
        border: '1px solid var(--color-danger-border)',
      };
    case 'cancelled':
    default:
      return {
        background: 'var(--color-border-subtle)',
        color: 'var(--color-text-muted)',
        border: '1px solid var(--color-border)',
      };
  }
}

export default function DashboardPage() {
  const {
    user,
    loading: authLoading,
    signOut,
    getIdToken,
    needsReauth,
    reauthenticate,
    checkOrSyncSession,
  } = useAuth();

  const [jobs, setJobs] = useState<TranscriptionJobProps[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'segments' | 'visual' | 'report' | 'summary' | 'metadata'>('segments');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<TranscriptionType | 'all'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Authentication token for media streaming and API requests
  const [userToken, setUserToken] = useState<string | null>(null);

  // Modals state
  const [isSpeakerModalOpen, setIsSpeakerModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isReauthModalOpen, setIsReauthModalOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [isReauthenticating, setIsReauthenticating] = useState(false);

  // Player seeking state: startTime + optional endTime for auto-stop
  const [seekTime, setSeekTime] = useState<number | null>(null);
  const [seekEndTime, setSeekEndTime] = useState<number | null>(null);
  const [seekNonce, setSeekNonce] = useState<number>(0);
  const [currentPlayTime, setCurrentPlayTime] = useState<number>(0);

  // Inline Speaker Editing State
  const [editingSpeakerSegmentId, setEditingSpeakerSegmentId] = useState<string | null>(null);
  const [inlineName, setInlineName] = useState('');
  const [inlineRole, setInlineRole] = useState('');
  const [inlineNotes, setInlineNotes] = useState('');
  const [isSavingInlineSpeaker, setIsSavingInlineSpeaker] = useState(false);
  const [inlineSpeakerSuccess, setInlineSpeakerSuccess] = useState<string | null>(null);

  // New Job Form State
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<TranscriptionType>('general');
  const [newReference, setNewReference] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [includeVisualDescription, setIncludeVisualDescription] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Refresh token on auth state change
  useEffect(() => {
    let isMounted = true;
    async function syncToken() {
      if (!user) {
        setUserToken(null);
        return;
      }
      try {
        const token = await getIdToken();
        const activeToken = token || `mock-token-for-${user.uid}`;
        if (isMounted) {
          setUserToken(activeToken);
        }
      } catch (err) {
        console.error('Erro ao obter token do Firebase Auth:', err);
        if (isMounted) {
          setUserToken(`mock-token-for-${user.uid}`);
        }
      }
    }
    syncToken();
    return () => {
      isMounted = false;
    };
  }, [user, getIdToken]);

  async function handleReauth(e: React.FormEvent) {
    e.preventDefault();
    setReauthError(null);
    setIsReauthenticating(true);
    try {
      const ok = await reauthenticate(reauthPassword);
      if (ok) {
        setIsReauthModalOpen(false);
        setReauthPassword('');
        // Re-check session status and refresh jobs
        await checkOrSyncSession();
      } else {
        setReauthError('Senha incorreta ou falha na autenticação.');
      }
    } catch (err: unknown) {
      setReauthError(err instanceof Error ? err.message : 'Falha na reautenticação.');
    } finally {
      setIsReauthenticating(false);
    }
  }

  const getAuthHeader = useCallback(async (): Promise<HeadersInit> => {
    const token = await getIdToken();
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
    if (user?.uid) {
      return { Authorization: `Bearer mock-token-for-${user.uid}` };
    }
    return {};
  }, [getIdToken, user]);

  // Jobs fetch callback
  const fetchJobs = useCallback(
    async (isPolling = false) => {
      if (!user) return;
      try {
        const authHeaders = await getAuthHeader();
        const res = await fetch('/api/transcriptions', {
          headers: authHeaders,
        });
        if (res.ok) {
          const data = await res.json();
          setJobs(data.items);
          if (!isPolling && data.items.length > 0) {
            setSelectedJobId((prev) => prev ?? data.items[0].id);
          }
        }
      } catch (err) {
        console.error('Falha ao carregar sessões de transcrição:', err);
      } finally {
        if (!isPolling) {
          setIsLoading(false);
        }
      }
    },
    [user, getAuthHeader]
  );

  useEffect(() => {
    if (!user) {
      return;
    }
    let isMounted = true;
    getAuthHeader()
      .then((authHeaders) => fetch('/api/transcriptions', { headers: authHeaders }))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data) {
          setJobs(data.items);
          if (data.items.length > 0) {
            setSelectedJobId((prev) => prev ?? data.items[0].id);
          }
        }
      })
      .catch((err) => console.error('Falha ao carregar sessões:', err))
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [user, getAuthHeader]);

  // Active polling when there is an ongoing job (queued or processing)
  // NOTE: 'cancelled' jobs are EXCLUDED from active polling to prevent
  // the cancellation from being overwritten by a stale Firestore read.
  useEffect(() => {
    const hasActiveJobs = jobs.some(
      (j) =>
        (j.status === 'queued' || j.status === 'processing' || j.status === 'uploaded') &&
        !j.cancellationRequested
    );

    if (!hasActiveJobs) return;

    const interval = setInterval(() => {
      fetchJobs(true);
    }, 2500);

    return () => clearInterval(interval);
  }, [jobs, fetchJobs]);

  if (authLoading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
          background: 'var(--color-bg)',
          color: 'var(--color-text-muted)',
        }}
      >
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            border: '3px solid rgba(27, 81, 77, 0.2)',
            borderTopColor: 'var(--color-primary)',
            animation: 'spin 1s linear infinite',
          }}
        />
        <span style={{ fontSize: '0.9rem' }}>Carregando autenticação segura...</span>
        <style>{`
          @keyframes spin {
            to { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0];

  const filteredJobs = jobs.filter((job) => {
    const matchesSearch =
      job.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (job.caseReference && job.caseReference.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesType = selectedType === 'all' || job.type === selectedType;
    return matchesSearch && matchesType;
  });

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    setUploadProgress(null);

    try {
      const authHeaders = await getAuthHeader();

      // FLOW 1: With direct media file upload to GCS signed URL
      if (selectedFile) {
        const reqRes = await fetch('/api/transcriptions/upload/request', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            title: newTitle,
            type: newType,
            caseReference: newReference.trim() ? newReference.trim() : null,
            context: newContext.trim() ? newContext.trim() : null,
            eventDate: newEventDate.trim() ? newEventDate.trim() : null,
            includeVisualDescription: Boolean(includeVisualDescription),
            originalFileName: selectedFile.name,
            mimeType: selectedFile.type || 'audio/mpeg',
            fileSizeBytes: selectedFile.size,
            diarizationConfig: {
              languageCode: 'pt-BR',
              enableSpeakerDiarization: true,
              minSpeakers: 1,
              maxSpeakers: 6,
            },
          }),
        });

        const reqData = await reqRes.json();
        if (!reqRes.ok) {
          setFormError(reqData.error || 'Erro ao gerar autorização de upload.');
          setIsSubmitting(false);
          return;
        }

        const { transcriptionId, uploadUrl } = reqData;

        // Upload file directly to GCS via PUT
        setUploadProgress(0);
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', uploadUrl);
          xhr.setRequestHeader('Content-Type', selectedFile.type || 'audio/mpeg');

          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable) {
              const percent = Math.round((evt.loaded / evt.total) * 100);
              setUploadProgress(percent);
            }
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              reject(new Error(`Falha no upload para o Cloud Storage: status ${xhr.status}`));
            }
          };

          xhr.onerror = () => reject(new Error('Erro de conexão durante o upload direto.'));
          xhr.send(selectedFile);
        });

        // Step 3: Confirm upload with backend
        const confirmRes = await fetch('/api/transcriptions/upload/confirm', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            transcriptionId,
          }),
        });

        const confirmedJob = await confirmRes.json();
        if (!confirmRes.ok) {
          setFormError(confirmedJob.error || 'Erro ao confirmar integridade do upload.');
          setIsSubmitting(false);
          return;
        }

        setJobs((prev) => [confirmedJob, ...prev]);
        setSelectedJobId(confirmedJob.id);
        setIsModalOpen(false);
        setNewTitle('');
        setNewReference('');
        setNewContext('');
        setNewEventDate('');
        setSelectedFile(null);
        setUploadProgress(null);
        setIncludeVisualDescription(false);
        return;
      }

      // FLOW 2: Standard job creation without immediate file
      const res = await fetch('/api/transcriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          title: newTitle,
          type: newType,
          caseReference: newReference.trim() ? newReference.trim() : null,
          context: newContext.trim() ? newContext.trim() : null,
          eventDate: newEventDate.trim() ? newEventDate.trim() : null,
          diarizationConfig: {
            languageCode: 'pt-BR',
            enableSpeakerDiarization: true,
            minSpeakers: 1,
            maxSpeakers: 6,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Erro ao criar sessão de transcrição.');
        setIsSubmitting(false);
        return;
      }

      setJobs((prev) => [data, ...prev]);
      setSelectedJobId(data.id);
      setIsModalOpen(false);
      setNewTitle('');
      setNewReference('');
      setNewContext('');
      setNewEventDate('');
      setSelectedFile(null);
    } catch (err: unknown) {
      console.error(err);
      const msg = err instanceof Error ? err.message : 'Falha na comunicação com o servidor.';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  // Handle Safe Deletion / Cancellation
  async function handleDeleteJob() {
    if (!selectedJob) return;
    const authHeaders = await getAuthHeader();
    const res = await fetch(`/api/transcriptions/${selectedJob.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Falha ao processar solicitação de exclusão.');
    }

    const result = await res.json();
    if (result.status === 'cancelled' || result.cancellationRequested) {
      // Marked as cancellation requested / cancelled
      setJobs((prev) =>
        prev.map((j) =>
          j.id === selectedJob.id
            ? { ...j, status: 'cancelled' as TranscriptionStatus, cancellationRequested: true }
            : j
        )
      );
    } else {
      // Permanently deleted
      setJobs((prev) => prev.filter((j) => j.id !== selectedJob.id));
      const remaining = jobs.filter((j) => j.id !== selectedJob.id);
      setSelectedJobId(remaining.length > 0 ? remaining[0].id : null);
    }
  }

  // Handle Speaker Modal Save
  function handleSpeakersSaved(updatedSpeakers: Speaker[]) {
    if (!selectedJob) return;
    const updatedJob: TranscriptionJobProps = {
      ...selectedJob,
      result: selectedJob.result
        ? {
            ...selectedJob.result,
            speakers: updatedSpeakers,
            segments: selectedJob.result.segments.map((seg) => {
              const matched = updatedSpeakers.find((s) => s.speakerId === seg.speakerId);
              if (matched) {
                return {
                  ...seg,
                  displayName: matched.displayName,
                  role: matched.role,
                };
              }
              return seg;
            }),
          }
        : undefined,
    };

    setJobs((prev) => prev.map((j) => (j.id === updatedJob.id ? updatedJob : j)));
  }

  function handlePlaySegment(startTime: number, endTime: number) {
    setSeekTime(startTime);
    setSeekEndTime(endTime);
    setSeekNonce((prev) => prev + 1);
  }

  function handleStartInlineEdit(seg: TranscriptSegment) {
    setEditingSpeakerSegmentId(seg.id);
    const existingSpeaker = selectedJob?.result?.speakers?.find((s) => s.speakerId === seg.speakerId);
    setInlineName(
      seg.displayName && !isGenericSpeakerName(seg.displayName, seg.technicalLabel, seg.speakerId)
        ? seg.displayName
        : existingSpeaker?.displayName || ''
    );
    setInlineRole(seg.role || existingSpeaker?.role || '');
    setInlineNotes(existingSpeaker?.notes || '');
    setInlineSpeakerSuccess(null);
  }

  async function handleSaveInlineSpeaker(speakerId: string) {
    if (!selectedJob) return;
    setIsSavingInlineSpeaker(true);
    setInlineSpeakerSuccess(null);
    try {
      const authHeaders = await getAuthHeader();
      const trimmedName = inlineName.trim();
      const trimmedRole = inlineRole.trim();
      const trimmedNotes = inlineNotes.trim();

      const payload = {
        speakerId,
        displayName: trimmedName || null,
        role: trimmedRole || null,
        notes: trimmedNotes || null,
      };

      const res = await fetch(`/api/transcriptions/${selectedJob.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Falha ao atualizar falante.');
      }

      // Propagate to all segments of this speakerId and update job locally
      setJobs((prev) =>
        prev.map((j) => {
          if (j.id !== selectedJob.id || !j.result) return j;
          const updatedSpeakers = (j.result.speakers || []).map((spk) => {
            if (spk.speakerId === speakerId) {
              return {
                ...spk,
                displayName: trimmedName || undefined,
                role: trimmedRole || undefined,
                notes: trimmedNotes || undefined,
                manuallyConfirmed: true,
                updatedAt: new Date(),
              };
            }
            return spk;
          });
          const updatedSegments = j.result.segments.map((s) => {
            if (s.speakerId === speakerId) {
              return {
                ...s,
                displayName: trimmedName || undefined,
                role: trimmedRole || undefined,
              };
            }
            return s;
          });
          return {
            ...j,
            result: {
              ...j.result,
              speakers: updatedSpeakers,
              segments: updatedSegments,
            },
          };
        })
      );

      setEditingSpeakerSegmentId(null);
      setInlineSpeakerSuccess(`Falante ${speakerId} atualizado com sucesso em todas as falas.`);
      setTimeout(() => setInlineSpeakerSuccess(null), 3500);
    } catch (err) {
      console.error('Erro ao salvar identificação inline:', err);
      alert(err instanceof Error ? err.message : 'Erro ao atualizar falante.');
    } finally {
      setIsSavingInlineSpeaker(false);
    }
  }

  function formatBytes(bytes: number) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  function handleCopyTranscript() {
    if (selectedJob) {
      const report = buildTranscriptionReportData(selectedJob);
      const text = formatTranscriptOnlyPlainText(report);
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  const isSelectedJobActive =
    selectedJob &&
    (selectedJob.status === 'processing' ||
      selectedJob.status === 'queued' ||
      selectedJob.status === 'uploaded');

  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '28px 24px' }}>
      {/* Top Header */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '28px',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 16px rgba(27, 81, 77, 0.25)',
              border: '1px solid rgba(181, 155, 105, 0.4)',
            }}
          >
            <Scale size={24} color="#ffffff" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1 style={{ fontSize: '1.45rem', fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--color-text)' }}>
                Transcritor Judicial
              </h1>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  background: 'var(--color-primary-light)',
                  color: 'var(--color-primary)',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  border: '1px solid rgba(27, 81, 77, 0.25)',
                }}
              >
                Versão Oficial • Nuvem Privada
              </span>
            </div>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.86rem', marginTop: '3px' }}>
              Transcrição de audiências e depoimentos com identificação de falantes e isolamento por usuário
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {/* Authenticated User Badge */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              padding: '6px 14px',
              borderRadius: '10px',
            }}
          >
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background: 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: 700,
              }}
            >
              {user.displayName
                ? user.displayName.charAt(0).toUpperCase()
                : user.email?.charAt(0).toUpperCase() || 'U'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--color-text)', fontWeight: 600 }}>
                {user.displayName || user.email?.split('@')[0]}
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>{user.email}</span>
            </div>
          </div>

          <button
            id="btn-logout"
            onClick={signOut}
            title="Encerrar sessão"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-danger-border)',
              background: 'var(--color-danger-bg)',
              color: 'var(--color-danger)',
              fontSize: '0.82rem',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'background 0.2s',
            }}
          >
            <LogOut size={14} /> Sair
          </button>

          <button
            id="btn-new-transcription"
            onClick={() => {
              setFormError(null);
              setSelectedFile(null);
              setUploadProgress(null);
              setNewContext('');
              setNewEventDate('');
              setIsModalOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              padding: '10px 18px',
              borderRadius: '10px',
              fontWeight: 600,
              fontSize: '0.88rem',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(27, 81, 77, 0.3)',
              transition: 'all 0.2s ease',
            }}
          >
            <Plus size={16} />
            Nova Sessão
          </button>
        </div>
      </header>

      {/* Metrics Row */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '16px',
          marginBottom: '28px',
        }}
      >
        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--color-text-muted)', fontSize: '0.84rem', fontWeight: 500 }}>
              Sessões do Usuário
            </span>
            <FileAudio size={18} color="var(--color-primary)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '8px', color: 'var(--color-text)' }}>{jobs.length}</div>
          <div
            style={{
              color: 'var(--color-success)',
              fontSize: '0.76rem',
              marginTop: '4px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <CheckCircle2 size={12} /> Isolamento Multi-tenant Ativo
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--color-text-muted)', fontSize: '0.84rem', fontWeight: 500 }}>
              Armazenamento Privado
            </span>
            <UploadCloud size={18} color="var(--color-accent)" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px', color: 'var(--color-text)' }}>
            Cloud Storage
          </div>
          <div style={{ color: 'var(--color-text-subtle)', fontSize: '0.76rem', marginTop: '4px' }}>
            Transmissão autenticada (HTTP 206)
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--color-text-muted)', fontSize: '0.84rem', fontWeight: 500 }}>
              Fila Assíncrona
            </span>
            <Layers size={18} color="var(--color-gold)" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px', color: 'var(--color-text)' }}>Cloud Tasks & Run</div>
          <div style={{ color: 'var(--color-text-subtle)', fontSize: '0.76rem', marginTop: '4px' }}>
            Processamento assíncrono idempotente
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--color-text-muted)', fontSize: '0.84rem', fontWeight: 500 }}>
              Participantes Judiciais
            </span>
            <Users size={18} color="var(--color-primary)" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px', color: 'var(--color-text)' }}>Falantes & Funções</div>
          <div style={{ color: 'var(--color-text-subtle)', fontSize: '0.76rem', marginTop: '4px' }}>
            Identificação manual com papéis legais
          </div>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '360px 1fr',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        {/* Left Column: Job Directory */}
        <div
          className="glass-panel"
          style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'var(--color-surface-elevated)',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
              }}
            >
              <Search size={15} color="var(--color-text-muted)" />
              <input
                id="search-input"
                type="text"
                placeholder="Buscar arquivo ou referência..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: 'var(--color-text)',
                  fontSize: '0.85rem',
                  width: '100%',
                }}
              />
            </div>
          </div>

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['all', 'general', 'hearing', 'deposition', 'meeting', 'interview'] as const).map(
              (type) => (
                <button
                  key={type}
                  onClick={() => setSelectedType(type)}
                  style={{
                    fontSize: '0.72rem',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    border: '1px solid',
                    borderColor:
                      selectedType === type ? 'var(--color-primary)' : 'var(--color-border)',
                    background:
                      selectedType === type ? 'var(--color-primary)' : 'var(--color-surface)',
                    color: selectedType === type ? '#ffffff' : 'var(--color-text-muted)',
                    cursor: 'pointer',
                    fontWeight: selectedType === type ? 600 : 400,
                    transition: 'all 0.15s ease',
                  }}
                >
                  {type === 'all' ? 'Todos' : TYPE_LABELS[type]}
                </button>
              )
            )}
          </div>

          {/* Job List */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              maxHeight: '600px',
              overflowY: 'auto',
            }}
          >
            {isLoading ? (
              <div
                style={{
                  padding: '24px',
                  textAlign: 'center',
                  color: 'var(--color-sidebar-muted)',
                  fontSize: '0.85rem',
                }}
              >
                Carregando sessões...
              </div>
            ) : filteredJobs.length === 0 ? (
              <div
                style={{
                  padding: '32px 16px',
                  textAlign: 'center',
                  color: 'var(--color-sidebar-muted)',
                  fontSize: '0.85rem',
                }}
              >
                Nenhuma sessão encontrada para este usuário.
              </div>
            ) : (
              filteredJobs.map((job) => {
                const isSelected = job.id === selectedJob?.id;
                return (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      border: isSelected ? '1px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
                      borderLeft: isSelected ? '4px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
                      background: isSelected
                        ? 'var(--color-primary-light)'
                        : 'var(--color-surface)',
                      boxShadow: isSelected ? 'var(--shadow-card)' : 'none',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        marginBottom: '4px',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          ...getStatusBadgeStyle(job.status),
                        }}
                      >
                        {STATUS_LABELS[job.status] || job.status}
                      </span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
                        {formatDateTimeCuiaba(job.createdAt)}
                      </span>
                    </div>
                    <h3
                      style={{
                        fontSize: '0.88rem',
                        fontWeight: 600,
                        color: 'var(--color-text)',
                        marginBottom: '4px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {job.title}
                    </h3>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '0.75rem',
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      <span>{TYPE_LABELS[job.type] || job.type}</span>
                      {job.caseReference && <span>• Ref: {job.caseReference}</span>}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Job Workspace Detail */}
        {selectedJob ? (
          <div
            className="glass-panel"
            style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}
          >
            {/* Header info & Action Buttons */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    marginBottom: '8px',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      padding: '2px 8px',
                      borderRadius: '4px',
                      ...getStatusBadgeStyle(selectedJob.status),
                    }}
                  >
                    {STATUS_LABELS[selectedJob.status] || selectedJob.status}
                  </span>
                  {selectedJob.caseReference && (
                    <span style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>
                      Processo: {selectedJob.caseReference}
                    </span>
                  )}
                </div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--color-text)' }}>
                  {selectedJob.title}
                </h2>
              </div>

              {/* Action buttons (Copy, Identify Speakers, Delete) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {selectedJob.result?.speakers && selectedJob.result.speakers.length > 0 && (
                  <button
                    id="btn-identify-speakers"
                    onClick={() => setIsSpeakerModalOpen(true)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      background: 'var(--color-primary-light)',
                      border: '1px solid rgba(27, 81, 77, 0.25)',
                      borderRadius: '8px',
                      color: 'var(--color-primary)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <UserCheck size={14} />
                    Identificar Falantes
                  </button>
                )}

                {selectedJob.result?.fullText && (
                  <button
                    id="btn-copy-transcript"
                    onClick={handleCopyTranscript}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      background: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      borderRadius: '8px',
                      color: 'var(--color-text)',
                      fontSize: '0.8rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    <Copy size={14} />
                    {copied ? 'Copiado!' : 'Copiar Texto'}
                  </button>
                )}

                <button
                  id="btn-delete-session"
                  onClick={() => setIsDeleteModalOpen(true)}
                  title={isSelectedJobActive ? 'Cancelar processamento' : 'Excluir sessão'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 12px',
                    background: isSelectedJobActive
                      ? 'var(--color-warning-bg)'
                      : 'var(--color-danger-bg)',
                    border: isSelectedJobActive
                      ? '1px solid var(--color-warning-border)'
                      : '1px solid var(--color-danger-border)',
                    borderRadius: '8px',
                    color: isSelectedJobActive ? 'var(--color-warning)' : 'var(--color-danger)',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isSelectedJobActive ? <Ban size={14} /> : <Trash2 size={14} />}
                  {isSelectedJobActive ? 'Cancelar' : 'Excluir'}
                </button>
              </div>
            </div>

            {/* REAL-TIME PROGRESS CARD (When active: uploaded, queued, processing) */}
            {isSelectedJobActive && (
              <div
                style={{
                  background: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Loader2 size={16} className="animate-spin" color="var(--color-primary)" />
                    <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--color-text)' }}>
                      {selectedJob.progress?.stage
                        ? STAGE_LABELS[selectedJob.progress.stage] || selectedJob.progress.stage
                        : selectedJob.status === 'processing'
                          ? 'Transcrevendo áudio'
                          : 'Aguardando início na fila'}
                    </span>
                    {selectedJob.progress?.currentChunk !== undefined &&
                      selectedJob.progress?.totalChunks !== undefined &&
                      selectedJob.progress.totalChunks > 0 && (
                        <span
                          style={{
                            fontSize: '0.74rem',
                            color: 'var(--color-primary)',
                            background: 'var(--color-primary-light)',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            fontWeight: 500,
                            border: '1px solid rgba(27, 81, 77, 0.2)',
                          }}
                        >
                          Trecho {selectedJob.progress.currentChunk} de {selectedJob.progress.totalChunks}
                        </span>
                      )}
                  </div>
                  <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                    {selectedJob.progress?.percent !== undefined
                      ? `${selectedJob.progress.percent}%`
                      : selectedJob.status === 'processing'
                        ? 'Processando'
                        : '0%'}
                  </span>
                </div>

                {/* Monotonic Progress Bar */}
                <div
                  style={{
                    height: '8px',
                    background: 'var(--color-border-subtle)',
                    borderRadius: '999px',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.min(100, Math.max(5, selectedJob.progress?.percent ?? 10))}%`,
                      background: 'linear-gradient(90deg, var(--color-primary), var(--color-accent))',
                      borderRadius: '999px',
                      transition: 'width 0.4s ease',
                    }}
                  />
                </div>

                {/* Progress Details & ETA */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.78rem',
                    color: 'var(--color-text-muted)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Activity size={14} color="var(--color-primary)" />
                    <span>Processando via Google Cloud Run Job & Gemini</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-muted)' }}>
                    <Clock size={14} color="var(--color-warning)" />
                    <span>
                      {typeof selectedJob.progress?.estimatedRemainingSeconds === 'number'
                        ? selectedJob.progress.estimatedRemainingSeconds < 60
                          ? 'Tempo restante estimado: menos de 1 min'
                          : `Tempo restante estimado: aproximadamente ${Math.ceil(
                              selectedJob.progress.estimatedRemainingSeconds / 60
                            )} min`
                        : selectedJob.status === 'processing'
                          ? 'Calculando tempo restante...'
                          : 'Aguardando processamento'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* REAL MEDIA PLAYER (Only when audio/video metadata exists and upload is completed) */}
            {selectedJob.audioMetadata && selectedJob.status !== 'uploading' && (
              <MediaPlayer
                key={selectedJob.id}
                jobId={selectedJob.id}
                audioMetadata={selectedJob.audioMetadata}
                token={userToken}
                seekTime={seekTime}
                seekNonce={seekNonce}
                endTime={seekEndTime}
                onTimeUpdate={(t) => setCurrentPlayTime(t)}
                needsReauth={needsReauth}
                onReauthRequested={() => setIsReauthModalOpen(true)}
              />
            )}

            {/* Navigation Tabs */}
            <div
              style={{
                display: 'flex',
                gap: '12px',
                borderBottom: '1px solid var(--color-border)',
                paddingBottom: '2px',
              }}
            >
              <button
                id="tab-segments"
                onClick={() => setActiveTab('segments')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  border: 'none',
                  background: 'transparent',
                  color: activeTab === 'segments' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                  fontWeight: activeTab === 'segments' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom:
                    activeTab === 'segments'
                      ? '2px solid var(--color-primary)'
                      : '2px solid transparent',
                }}
              >
                <FileText size={15} />
                Transcrição com Falantes
              </button>

              {(selectedJob.includeVisualDescription ||
                (selectedJob.result?.visualEvents &&
                  selectedJob.result.visualEvents.length > 0)) && (
                <button
                  id="tab-visual"
                  onClick={() => setActiveTab('visual')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 14px',
                    border: 'none',
                    background: 'transparent',
                    color: activeTab === 'visual' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                    fontWeight: activeTab === 'visual' ? 600 : 500,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    borderBottom:
                      activeTab === 'visual'
                        ? '2px solid var(--color-primary)'
                        : '2px solid transparent',
                  }}
                >
                  <Video size={15} />
                  Descrição Visual ({selectedJob.result?.visualEvents?.length ?? 0})
                </button>
              )}

              <button
                id="tab-report"
                onClick={() => setActiveTab('report')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  border: 'none',
                  background: 'transparent',
                  color: activeTab === 'report' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                  fontWeight: activeTab === 'report' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom:
                    activeTab === 'report'
                      ? '2px solid var(--color-primary)'
                      : '2px solid transparent',
                }}
              >
                <FileText size={15} />
                Relatório Oficial
              </button>

              <button
                id="tab-summary"
                onClick={() => setActiveTab('summary')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  border: 'none',
                  background: 'transparent',
                  color: activeTab === 'summary' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                  fontWeight: activeTab === 'summary' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom:
                    activeTab === 'summary'
                      ? '2px solid var(--color-primary)'
                      : '2px solid transparent',
                }}
              >
                <FileText size={15} />
                Resumo
              </button>

              <button
                id="tab-metadata"
                onClick={() => setActiveTab('metadata')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  border: 'none',
                  background: 'transparent',
                  color: activeTab === 'metadata' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                  fontWeight: activeTab === 'metadata' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom:
                    activeTab === 'metadata'
                      ? '2px solid var(--color-primary)'
                      : '2px solid transparent',
                }}
              >
                <Layers size={15} />
                Metadados Técnicos
              </button>
            </div>

            {/* TAB 1: Segments Diarization */}
            {activeTab === 'segments' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Specific banner if file is uploaded or processing without segments yet */}
                {selectedJob.status === 'uploaded' && (
                  <div
                    style={{
                      padding: '36px 24px',
                      textAlign: 'center',
                      background: 'rgba(59, 130, 246, 0.08)',
                      borderRadius: '12px',
                      border: '1px solid rgba(59, 130, 246, 0.25)',
                    }}
                  >
                    <CheckCircle2 size={36} color="#60a5fa" style={{ margin: '0 auto 12px' }} />
                    <h3
                      style={{
                        fontSize: '1.1rem',
                        fontWeight: 600,
                        color: '#93c5fd',
                        marginBottom: '6px',
                      }}
                    >
                      Arquivo enviado com sucesso
                    </h3>
                    <p
                      style={{
                        fontSize: '0.86rem',
                        color: '#cbd5e1',
                        maxWidth: '520px',
                        margin: '0 auto',
                        lineHeight: '1.5',
                      }}
                    >
                      O arquivo foi armazenado de forma segura no Google Cloud Storage e a tarefa de
                      transcrição foi adicionada à fila para execução assíncrona.
                    </p>
                  </div>
                )}

                {/* Speaker roster summary with quick button */}
                {selectedJob.result?.speakers && selectedJob.result.speakers.length > 0 && (
                  <div
                    id="speakers-top-panel"
                    className="speakers-panel"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '10px',
                      background: 'var(--color-surface)',
                      padding: '12px 16px',
                      borderRadius: '10px',
                      border: '1px solid var(--color-border)',
                      boxShadow: 'var(--shadow-card)',
                      color: 'var(--color-text)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span
                        id="label-speakers-heading"
                        style={{
                          fontSize: '0.74rem',
                          color: 'var(--color-text-muted)',
                          fontWeight: 600,
                          letterSpacing: '0.04em',
                        }}
                      >
                        FALANTES:
                      </span>
                      {selectedJob.result.speakers.map((s) => {
                        const hasRealName =
                          s.displayName &&
                          !isGenericSpeakerName(s.displayName, s.technicalLabel, s.speakerId);
                        return (
                          <div
                            key={s.speakerId}
                            className={`speaker-badge ${s.manuallyConfirmed ? 'speaker-badge-confirmed' : ''}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              background: 'var(--color-primary-light)',
                              border: s.manuallyConfirmed
                                ? '1px solid var(--color-accent)'
                                : '1px solid rgba(27, 81, 77, 0.25)',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '0.76rem',
                            }}
                          >
                            <span
                              className="speaker-badge-id"
                              style={{ color: 'var(--color-primary)', fontWeight: 600 }}
                            >
                              {s.technicalLabel || s.speakerId}
                            </span>
                            {hasRealName ? (
                              <span
                                className="speaker-badge-name"
                                style={{ color: 'var(--color-text)', fontWeight: 600 }}
                              >
                                {s.displayName}
                              </span>
                            ) : (
                              <span
                                className="speaker-badge-unidentified"
                                style={{ color: 'var(--color-text-muted)', fontStyle: 'italic', fontSize: '0.72rem' }}
                              >
                                Não identificado
                              </span>
                            )}
                            {s.role && (
                              <span
                                className="speaker-badge-role"
                                style={{ color: 'var(--color-text-muted)', fontSize: '0.7rem' }}
                              >
                                ({s.role})
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        id="btn-copy-transcript-tab"
                        onClick={handleCopyTranscript}
                        title="Copiar transcrição com falantes e timestamps cronológicos"
                        className="btn-ghost-copy"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          background: copied ? 'var(--color-primary-light)' : 'transparent',
                          border: copied ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
                          borderRadius: '6px',
                          color: 'var(--color-primary)',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {copied ? <Check size={13} color="var(--color-primary)" /> : <Copy size={13} color="var(--color-primary)" />}
                        <span style={{ color: 'var(--color-primary)' }}>{copied ? 'Copiado!' : 'Copiar Transcrição'}</span>
                      </button>

                      <button
                        id="btn-open-speaker-modal"
                        onClick={() => setIsSpeakerModalOpen(true)}
                        className="btn-manage-speakers"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          background: 'var(--color-primary-light)',
                          border: '1px solid var(--color-border)',
                          borderRadius: '6px',
                          color: 'var(--color-primary)',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <UserCheck size={13} color="var(--color-primary)" />
                        <span style={{ color: 'var(--color-primary)' }}>Gerenciar Falantes</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Speaker Success Banner */}
                {inlineSpeakerSuccess && (
                  <div
                    style={{
                      background: 'var(--color-success-bg)',
                      border: '1px solid var(--color-success-border)',
                      color: 'var(--color-success)',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      fontSize: '0.8rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>{inlineSpeakerSuccess}</span>
                  </div>
                )}

                {/* Segments Timeline */}
                {selectedJob.status !== 'uploaded' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px' }}>
                    {selectedJob.result?.segments && selectedJob.result.segments.length > 0 ? (
                      selectedJob.result.segments.map((seg) => {
                        const isActiveSegment =
                          currentPlayTime >= seg.startTime && currentPlayTime < seg.endTime;
                        const isEditingThis = editingSpeakerSegmentId === seg.id;

                        return (
                          <div
                            key={seg.id}
                            id={`seg-card-${seg.id}`}
                            style={{
                              background: isActiveSegment
                                ? 'var(--color-primary-light)'
                                : 'var(--color-surface)',
                              border: isActiveSegment
                                ? '1px solid var(--color-primary)'
                                : '1px solid var(--color-border)',
                              borderRadius: '10px',
                              padding: '14px 18px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                              boxShadow: isActiveSegment ? '0 0 12px rgba(27, 81, 77, 0.15)' : 'none',
                              transition: 'all 0.2s ease',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '8px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                {/* Clickable timestamp that seeks the player and auto-stops at endTime */}
                                <button
                                  id={`btn-seek-seg-${seg.id}`}
                                  data-start-time={seg.startTime}
                                  data-end-time={seg.endTime}
                                  onClick={() => handlePlaySegment(seg.startTime, seg.endTime)}
                                  title={`Reproduzir trecho: ${formatTimeDisplay(seg.startTime)} → ${formatTimeDisplay(seg.endTime)}`}
                                  style={{
                                    fontSize: '0.74rem',
                                    fontFamily: 'monospace',
                                    color: 'var(--color-primary)',
                                    background: 'var(--color-primary-light)',
                                    border: '1px solid var(--color-border)',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  ▶ {formatTimeDisplay(seg.startTime)} – {formatTimeDisplay(seg.endTime)}
                                </button>

                                {/* Separate speakerId badge */}
                                <span
                                  id={`badge-speaker-id-${seg.id}`}
                                  style={{
                                    fontSize: '0.72rem',
                                    fontFamily: 'monospace',
                                    background: 'var(--color-divider)',
                                    color: 'var(--color-text-muted)',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    border: '1px solid var(--color-border)',
                                  }}
                                >
                                  {seg.speakerId}
                                </span>

                                {/* Display name and role */}
                                <span
                                  id={`label-speaker-name-${seg.id}`}
                                  style={{
                                    fontSize: '0.78rem',
                                    color: 'var(--color-primary)',
                                    background: 'var(--color-primary-light)',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontWeight: 600,
                                    border: '1px solid var(--color-border)',
                                  }}
                                >
                                  {seg.displayName || seg.speakerId}
                                  {seg.role && ` — ${seg.role}`}
                                </span>

                                {/* Inline speaker identification toggle button */}
                                <button
                                  id={`btn-edit-inline-${seg.id}`}
                                  onClick={() => handleStartInlineEdit(seg)}
                                  title="Identificar este falante inline"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    background: 'var(--color-surface-elevated)',
                                    border: '1px solid var(--color-border)',
                                    color: 'var(--color-primary)',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.72rem',
                                    cursor: 'pointer',
                                    fontWeight: 500,
                                  }}
                                >
                                  <UserCheck size={12} />
                                  Identificar Falante
                                </button>

                                {isActiveSegment && (
                                  <span
                                    style={{
                                      fontSize: '0.72rem',
                                      color: 'var(--color-accent)',
                                      fontWeight: 600,
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}
                                  >
                                    ● Reproduzindo
                                  </span>
                                )}
                              </div>

                              <span style={{ fontSize: '0.72rem', color: 'var(--color-success)', fontWeight: 600 }}>
                                {Math.round(seg.confidence * 100)}% precisão
                              </span>
                            </div>

                            {/* Inline Speaker Edit Form */}
                            {isEditingThis && (
                              <div
                                style={{
                                  background: 'var(--color-surface-elevated)',
                                  border: '1px solid var(--color-primary)',
                                  borderRadius: '8px',
                                  padding: '12px 14px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '10px',
                                  marginTop: '4px',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                                    Identificar participante ({seg.speakerId}) — Propagará para todas as falas deste orador:
                                  </span>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px' }}>
                                  <div>
                                    <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>
                                      Nome Civil / Completo
                                    </label>
                                    <input
                                      id={`input-inline-name-${seg.id}`}
                                      type="text"
                                      value={inlineName}
                                      onChange={(e) => setInlineName(e.target.value)}
                                      placeholder="Ex: Dr. João da Silva"
                                      style={{
                                        width: '100%',
                                        background: 'var(--color-surface)',
                                        border: '1px solid var(--color-border)',
                                        borderRadius: '6px',
                                        padding: '6px 10px',
                                        color: 'var(--color-text)',
                                        fontSize: '0.82rem',
                                        outline: 'none',
                                      }}
                                    />
                                  </div>
                                  <div>
                                    <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>
                                      Função no Ato
                                    </label>
                                    <input
                                      id={`input-inline-role-${seg.id}`}
                                      type="text"
                                      value={inlineRole}
                                      onChange={(e) => setInlineRole(e.target.value)}
                                      placeholder="Ex: Juiz de Direito, Advogado, Testemunha"
                                      style={{
                                        width: '100%',
                                        background: 'var(--color-surface)',
                                        border: '1px solid var(--color-border)',
                                        borderRadius: '6px',
                                        padding: '6px 10px',
                                        color: 'var(--color-text)',
                                        fontSize: '0.82rem',
                                        outline: 'none',
                                      }}
                                    />
                                  </div>
                                  <div>
                                    <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--color-text-muted)', marginBottom: '2px' }}>
                                      Observações
                                    </label>
                                    <input
                                      id={`input-inline-notes-${seg.id}`}
                                      type="text"
                                      value={inlineNotes}
                                      onChange={(e) => setInlineNotes(e.target.value)}
                                      placeholder="Ex: OAB/SP 12345, Presente por videoconferência"
                                      style={{
                                        width: '100%',
                                        background: 'var(--color-surface)',
                                        border: '1px solid var(--color-border)',
                                        borderRadius: '6px',
                                        padding: '6px 10px',
                                        color: 'var(--color-text)',
                                        fontSize: '0.82rem',
                                        outline: 'none',
                                      }}
                                    />
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                                  <button
                                    id={`btn-cancel-inline-${seg.id}`}
                                    type="button"
                                    onClick={() => setEditingSpeakerSegmentId(null)}
                                    style={{
                                      padding: '5px 12px',
                                      borderRadius: '6px',
                                      background: 'transparent',
                                      border: '1px solid var(--color-border)',
                                      color: 'var(--color-text-muted)',
                                      fontSize: '0.76rem',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    id={`btn-save-inline-${seg.id}`}
                                    type="button"
                                    disabled={isSavingInlineSpeaker}
                                    onClick={() => handleSaveInlineSpeaker(seg.speakerId)}
                                    style={{
                                      padding: '5px 14px',
                                      borderRadius: '6px',
                                      background: 'var(--color-primary)',
                                      border: 'none',
                                      color: '#ffffff',
                                      fontSize: '0.76rem',
                                      fontWeight: 600,
                                      cursor: isSavingInlineSpeaker ? 'not-allowed' : 'pointer',
                                    }}
                                  >
                                    {isSavingInlineSpeaker ? 'Salvando...' : 'Salvar e Propagar'}
                                  </button>
                                </div>
                              </div>
                            )}

                            <p style={{ fontSize: '0.92rem', lineHeight: '1.6', color: 'var(--color-text)', margin: 0 }}>
                              {seg.text}
                            </p>
                          </div>
                        );
                      })
                    ) : (
                      <div
                        style={{
                          padding: '40px',
                          textAlign: 'center',
                          color: 'var(--color-text-muted)',
                        }}
                      >
                        {selectedJob.status === 'processing'
                          ? 'A transcrição está em andamento na fila assíncrona...'
                          : 'Nenhum segmento transcrito disponível.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB: Visual Description */}
            {activeTab === 'visual' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    background: 'var(--color-primary-light)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '10px',
                    padding: '16px 20px',
                  }}
                >
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-primary)', marginBottom: '6px' }}>
                    D. DESCRIÇÃO VISUAL DA GRAVAÇÃO
                  </h3>
                  <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', lineHeight: '1.5', margin: 0 }}>
                    Fatos visualmente observáveis registrados cronologicamente pelo modelo multimodal Gemini,
                    com estrita separação da transcrição literal dos depoimentos. Não há inferência de identidade ou juízo de valor.
                  </p>
                </div>

                {selectedJob.result?.visualEvents && selectedJob.result.visualEvents.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {selectedJob.result.visualEvents.map((evt, idx) => (
                      <div
                        key={`vis-${idx}`}
                        style={{
                          background: 'var(--color-surface)',
                          border: evt.needsReview
                            ? '1px solid var(--color-warning)'
                            : '1px solid var(--color-border)',
                          borderRadius: '10px',
                          padding: '14px 18px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <button
                            id={`btn-seek-visual-${idx}`}
                            data-start-time={evt.startTimeSeconds}
                            data-end-time={evt.endTimeSeconds}
                            onClick={() => handlePlaySegment(evt.startTimeSeconds, evt.endTimeSeconds)}
                            title={`Reproduzir trecho do evento: ${formatTimeDisplay(evt.startTimeSeconds)} → ${formatTimeDisplay(evt.endTimeSeconds)}`}
                            style={{
                              fontSize: '0.74rem',
                              fontFamily: 'monospace',
                              color: 'var(--color-primary)',
                              background: 'var(--color-primary-light)',
                              border: '1px solid var(--color-border)',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            ▶ {formatTimeDisplay(evt.startTimeSeconds)} – {formatTimeDisplay(evt.endTimeSeconds)}
                          </button>

                          {evt.needsReview && (
                            <span
                              style={{
                                fontSize: '0.72rem',
                                color: 'var(--color-warning)',
                                background: 'var(--color-warning-bg)',
                                border: '1px solid var(--color-warning-border)',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                fontWeight: 600,
                              }}
                            >
                              ⚠️ Necessita Revisão Humana
                            </span>
                          )}
                        </div>

                        <p id={`visual-event-desc-${idx}`} style={{ fontSize: '0.9rem', lineHeight: '1.5', color: 'var(--color-text)', margin: 0 }}>
                          {evt.description}
                        </p>

                        {evt.visibleText && (
                          <div
                            style={{
                              fontSize: '0.8rem',
                              color: 'var(--color-gold-text)',
                              background: 'var(--color-gold-light)',
                              padding: '6px 12px',
                              borderRadius: '6px',
                              borderLeft: '3px solid var(--color-gold)',
                            }}
                          >
                            <strong>Texto visual exibido:</strong> &ldquo;{evt.visibleText}&rdquo;
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                    {selectedJob.status === 'processing'
                      ? 'Descrição visual sendo gerada junto ao processamento...'
                      : 'Nenhuma descrição visual disponível para esta gravação.'}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: Standardized Report */}
            {activeTab === 'report' && <TranscriptionReport job={selectedJob} token={userToken} />}

            {/* TAB 3: Summary */}
            {activeTab === 'summary' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    background: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '10px',
                    padding: '18px',
                  }}
                >
                  <h4
                    style={{
                      fontSize: '0.94rem',
                      fontWeight: 600,
                      color: 'var(--color-primary)',
                      marginBottom: '8px',
                    }}
                  >
                    Resumo do Registro
                  </h4>
                  <p style={{ fontSize: '0.9rem', lineHeight: '1.6', color: 'var(--color-text)' }}>
                    {selectedJob.result?.summary || 'Nenhum resumo gerado para este arquivo.'}
                  </p>
                </div>
              </div>
            )}

            {/* TAB 4: Metadata & Architecture */}
            {activeTab === 'metadata' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    background: 'var(--color-surface)',
                    padding: '16px',
                    borderRadius: '10px',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <h4
                    style={{
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      color: 'var(--color-primary)',
                      marginBottom: '12px',
                    }}
                  >
                    Parâmetros Técnicos do Arquivo & Nuvem
                  </h4>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      gap: '12px',
                      fontSize: '0.84rem',
                    }}
                  >
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Arquivo Original: </span>
                      <span style={{ color: 'var(--color-text)' }}>
                        {selectedJob.audioMetadata?.fileName || 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>MIME Type: </span>
                      <span style={{ color: 'var(--color-text)' }}>
                        {selectedJob.audioMetadata?.mimeType || 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Duração Real (ffprobe): </span>
                      <span style={{ color: 'var(--color-text)' }}>
                        {selectedJob.audioMetadata?.durationSeconds
                          ? formatTimeDisplay(selectedJob.audioMetadata.durationSeconds)
                          : '00:00'}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Tamanho em Disco: </span>
                      <span style={{ color: 'var(--color-text)' }}>
                        {selectedJob.audioMetadata?.fileSizeBytes
                          ? formatBytes(selectedJob.audioMetadata.fileSizeBytes)
                          : 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Proprietário (UID): </span>
                      <code style={{ color: 'var(--color-accent)', fontSize: '0.76rem' }}>
                        {selectedJob.userId}
                      </code>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Status da Sessão: </span>
                      <span style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                        {STATUS_LABELS[selectedJob.status] || selectedJob.status}
                      </span>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>URI Privada no Cloud Storage: </span>
                      <code style={{ color: 'var(--color-accent)', fontSize: '0.78rem' }}>
                        {selectedJob.audioMetadata?.storageUri || 'In-Memory Mock'}
                      </code>
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--color-surface)',
                    padding: '16px',
                    borderRadius: '10px',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <h4
                    style={{
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      color: 'var(--color-primary)',
                      marginBottom: '12px',
                    }}
                  >
                    Configuração de Reconhecimento e Diarização
                  </h4>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      gap: '12px',
                      fontSize: '0.84rem',
                    }}
                  >
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Idioma: </span>
                      <span style={{ color: 'var(--color-text)' }}>
                        {selectedJob.diarizationConfig.languageCode}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Diarização Ativa: </span>
                      <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>
                        {selectedJob.diarizationConfig.enableSpeakerDiarization ? 'Sim' : 'Não'}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Faixa de Falantes: </span>
                      <span style={{ color: 'var(--color-text)' }}>
                        {selectedJob.diarizationConfig.minSpeakers} a{' '}
                        {selectedJob.diarizationConfig.maxSpeakers}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Identificador Único: </span>
                      <code style={{ color: 'var(--color-text-muted)', fontSize: '0.76rem' }}>
                        {selectedJob.id}
                      </code>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            className="glass-panel"
            style={{ padding: '60px', textAlign: 'center', color: 'var(--color-text-muted)' }}
          >
            Selecione uma sessão à esquerda para inspecionar os detalhes.
          </div>
        )}
      </div>



      {/* Modal: New Transcription Session */}
      {isModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(20, 37, 43, 0.65)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 999,
          }}
        >
          <div
            className="animate-fade-in"
            style={{
              width: '100%',
              maxWidth: '520px',
              padding: '28px',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '14px',
              border: '1px solid var(--color-border)',
              boxShadow: '0 20px 40px -10px rgba(20, 37, 43, 0.2)',
            }}
          >
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '6px', color: 'var(--color-text)' }}>
              Nova Sessão de Transcrição
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--color-text-muted)', marginBottom: '20px' }}>
              Envie um arquivo de áudio ou vídeo para armazenamento privado e processamento assíncrono.
            </p>

            {formError && (
              <div
                style={{
                  background: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger-border)',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  color: 'var(--color-danger)',
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '16px',
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreateJob} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    marginBottom: '6px',
                  }}
                >
                  Título da Gravação *
                </label>
                <input
                  id="input-title"
                  type="text"
                  required
                  placeholder="Ex: Audiência de Instrução e Julgamento 01"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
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
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    marginBottom: '6px',
                  }}
                >
                  Tipo de Sessão
                </label>
                <select
                  id="select-type"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as TranscriptionType)}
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
                >
                  <option value="general">Geral</option>
                  <option value="hearing">Audiência</option>
                  <option value="deposition">Depoimento</option>
                  <option value="meeting">Reunião</option>
                  <option value="interview">Entrevista</option>
                </select>
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    marginBottom: '6px',
                  }}
                >
                  Número ou Referência do Processo (Opcional)
                </label>
                <input
                  id="input-reference"
                  type="text"
                  placeholder="Ex: 0001234-56.2026.8.26.0100"
                  value={newReference}
                  onChange={(e) => setNewReference(e.target.value)}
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
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    marginBottom: '6px',
                  }}
                >
                  Data da Audiência ou Evento (Opcional)
                </label>
                <input
                  id="input-event-date"
                  type="date"
                  value={newEventDate}
                  onChange={(e) => setNewEventDate(e.target.value)}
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
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    marginBottom: '6px',
                  }}
                >
                  Contexto ou Observações Iniciais (Opcional)
                </label>
                <textarea
                  id="input-context"
                  rows={2}
                  placeholder="Ex: Audiência de instrução perante a 2ª Vara Cível. Ação de cobrança..."
                  value={newContext}
                  onChange={(e) => setNewContext(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'var(--color-surface-elevated)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                    fontSize: '0.88rem',
                    outline: 'none',
                    resize: 'vertical',
                  }}
                />
              </div>

              {/* File Upload Selector */}
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--color-text)',
                    marginBottom: '6px',
                  }}
                >
                  Arquivo de Mídia (Áudio ou Vídeo, padrão 1 GB, máx. 2 GB)
                </label>
                <div
                  style={{
                    border: '2px dashed var(--color-border)',
                    borderRadius: '10px',
                    padding: '16px',
                    textAlign: 'center',
                    background: selectedFile ? 'var(--color-primary-light)' : 'var(--color-surface-elevated)',
                    cursor: 'pointer',
                    position: 'relative',
                  }}
                >
                  <input
                    type="file"
                    accept="audio/*,video/*"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        const file = e.target.files[0];
                        if (file.size > 1024 * 1024 * 1024) {
                          setFormError('O arquivo selecionado excede o limite configurado de 1 GB.');
                          return;
                        }
                        setSelectedFile(file);
                        if (!newTitle) {
                          setNewTitle(file.name.replace(/\.[^/.]+$/, ''));
                        }
                        setFormError(null);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      opacity: 0,
                      cursor: 'pointer',
                      width: '100%',
                      height: '100%',
                    }}
                  />
                  {selectedFile ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                      }}
                    >
                      {selectedFile.type.startsWith('video') ? (
                        <FileVideo size={22} color="var(--color-primary)" />
                      ) : (
                        <FileAudio size={22} color="var(--color-accent)" />
                      )}
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--color-text)' }}>
                          {selectedFile.name}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
                          {formatBytes(selectedFile.size)} • {selectedFile.type || 'Formato detectado'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <UploadCloud size={28} color="var(--color-text-muted)" style={{ margin: '0 auto 6px' }} />
                      <div style={{ fontSize: '0.84rem', color: 'var(--color-text)' }}>
                        Clique ou arraste um arquivo de áudio ou vídeo aqui
                      </div>
                      <div
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--color-text-muted)',
                          marginTop: '2px',
                        }}
                      >
                        Formatos suportados: MP4, MOV, MKV, AVI, MP3, WAV, AAC, M4A, OGG
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Visual Description checkbox when video is selected */}
              {Boolean(
                selectedFile &&
                  (selectedFile.type.startsWith('video') ||
                    selectedFile.name.match(/\.(mp4|mov|mkv|avi|webm)$/i))
              ) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 14px',
                    background: 'var(--color-primary-light)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '8px',
                  }}
                >
                  <input
                    type="checkbox"
                    id="check-include-visual-description"
                    checked={includeVisualDescription}
                    onChange={(e) => setIncludeVisualDescription(e.target.checked)}
                    style={{
                      width: '18px',
                      height: '18px',
                      accentColor: 'var(--color-primary)',
                      cursor: 'pointer',
                    }}
                  />
                  <label
                    htmlFor="check-include-visual-description"
                    style={{
                      fontSize: '0.84rem',
                      color: 'var(--color-text)',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    Incluir descrição visual da gravação (Gemini Multimodal)
                  </label>
                </div>
              )}

              {/* Progress Bar during Upload */}
              {uploadProgress !== null && (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.76rem',
                      color: 'var(--color-text-muted)',
                      marginBottom: '4px',
                    }}
                  >
                    <span>Enviando diretamente para o Cloud Storage...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div
                    style={{
                      height: '8px',
                      background: 'var(--color-divider)',
                      borderRadius: '999px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${uploadProgress}%`,
                        background: 'linear-gradient(90deg, var(--color-primary), var(--color-accent))',
                        transition: 'width 0.2s ease',
                      }}
                    />
                  </div>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '10px',
                  marginTop: '12px',
                }}
              >
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                  style={{
                    padding: '10px 16px',
                    borderRadius: '8px',
                    background: 'transparent',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text-muted)',
                    fontWeight: 500,
                    fontSize: '0.86rem',
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  id="btn-submit-job"
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    padding: '10px 20px',
                    borderRadius: '8px',
                    background: 'var(--color-primary)',
                    border: 'none',
                    color: '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.86rem',
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                    opacity: isSubmitting ? 0.7 : 1,
                  }}
                >
                  {isSubmitting
                    ? uploadProgress !== null
                      ? 'Enviando...'
                      : 'Criando...'
                    : 'Iniciar Sessão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GLOBAL SPEAKER MANAGER MODAL */}
      {isSpeakerModalOpen && selectedJob && selectedJob.result?.speakers && (
        <SpeakerModal
          jobId={selectedJob.id}
          speakers={selectedJob.result.speakers}
          segments={selectedJob.result.segments}
          audioMetadata={selectedJob.audioMetadata}
          token={userToken}
          onClose={() => setIsSpeakerModalOpen(false)}
          onSaved={handleSpeakersSaved}
        />
      )}

      {/* SAFE DELETE / CANCEL MODAL */}
      {isDeleteModalOpen && selectedJob && (
        <DeleteConfirmModal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          onConfirm={async () => {
            await handleDeleteJob();
            setIsDeleteModalOpen(false);
          }}
          sessionTitle={selectedJob.title}
          status={selectedJob.status}
          mode={isSelectedJobActive ? 'cancel' : 'delete'}
        />
      )}

      {/* RE-AUTHENTICATION MODAL */}
      {isReauthModalOpen && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(20, 37, 43, 0.65)',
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
              padding: '24px',
              width: '100%',
              maxWidth: '440px',
              boxShadow: '0 20px 40px -10px rgba(20, 37, 43, 0.25)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
              <KeyRound size={22} color="var(--color-primary)" />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
                Confirmar Senha
              </h3>
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--color-text-muted)', marginBottom: '16px', lineHeight: '1.5' }}>
              Por segurança jurídica, confirme sua senha para revalidar a sessão e reproduzir mídias confidenciais.
            </p>
            {reauthError && (
              <div
                style={{
                  background: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger-border)',
                  color: 'var(--color-danger)',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  fontSize: '0.8rem',
                  marginBottom: '14px',
                }}
              >
                {reauthError}
              </div>
            )}
            <form onSubmit={handleReauth} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <input
                id="input-reauth-password"
                type="password"
                placeholder="Sua senha atual"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                required
                style={{
                  background: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  color: 'var(--color-text)',
                  fontSize: '0.88rem',
                  outline: 'none',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsReauthModalOpen(false);
                    setReauthPassword('');
                    setReauthError(null);
                  }}
                  disabled={isReauthenticating}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    background: 'transparent',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text-muted)',
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  id="btn-submit-reauth"
                  type="submit"
                  disabled={isReauthenticating}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '8px',
                    background: 'var(--color-primary)',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    cursor: isReauthenticating ? 'not-allowed' : 'pointer',
                  }}
                >
                  {isReauthenticating ? 'Verificando...' : 'Reautenticar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
