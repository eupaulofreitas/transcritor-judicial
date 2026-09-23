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
  Play,
  Volume2,
  Copy,
  Layers,
  FileText,
  Edit2,
  Check,
  LogOut,
  UploadCloud,
  FileVideo,
} from 'lucide-react';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionType } from '@/domain/enums/transcription-enums';
import { useAuth } from '@/infrastructure/auth/auth-context';
import { AuthView } from '@/app/components/auth-view';

export default function DashboardPage() {
  const { user, loading: authLoading, signOut, getIdToken } = useAuth();

  const [jobs, setJobs] = useState<TranscriptionJobProps[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'segments' | 'summary' | 'metadata'>('segments');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<TranscriptionType | 'all'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Speaker Renaming State
  const [editingSpeakerId, setEditingSpeakerId] = useState<string | null>(null);
  const [editSpeakerName, setEditSpeakerName] = useState('');

  // New Job Form State
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<TranscriptionType>('general');
  const [newReference, setNewReference] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getAuthHeader = useCallback(async (): Promise<HeadersInit> => {
    const token = await getIdToken();
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
    // Fallback token for local testing without configured Firebase
    if (user?.uid) {
      return { Authorization: `Bearer mock-token-for-${user.uid}` };
    }
    return {};
  }, [getIdToken, user]);

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      if (!user) {
        setIsLoading(false);
        return;
      }
      try {
        const authHeaders = await getAuthHeader();
        const res = await fetch('/api/transcriptions', {
          headers: authHeaders,
        });
        if (res.ok && isMounted) {
          const data = await res.json();
          setJobs(data.items);
          if (data.items.length > 0) {
            setSelectedJobId(prev => prev ?? data.items[0].id);
          }
        }
      } catch (err) {
        console.error('Failed to load transcriptions:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [user, getAuthHeader]);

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
          background: 'radial-gradient(ellipse at top, #111827 0%, #030712 100%)',
          color: '#94a3b8',
        }}
      >
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            border: '3px solid rgba(99, 102, 241, 0.2)',
            borderTopColor: '#6366f1',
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

  const selectedJob = jobs.find(j => j.id === selectedJobId) ?? jobs[0];

  const filteredJobs = jobs.filter(job => {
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

      // FLOW 1: With direct media file upload
      if (selectedFile) {
        // Step 1: Request signed upload authorization from backend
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

        // Step 2: Upload file directly to Google Cloud Storage signed URL
        setUploadProgress(0);
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', uploadUrl);
          xhr.setRequestHeader('Content-Type', selectedFile.type || 'audio/mpeg');

          xhr.upload.onprogress = evt => {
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

        // Step 3: Confirm upload with backend (verifies physical object in Storage & enqueues Cloud Task)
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

        setJobs(prev => [confirmedJob, ...prev]);
        setSelectedJobId(confirmedJob.id);
        setIsModalOpen(false);
        setNewTitle('');
        setNewReference('');
        setSelectedFile(null);
        setUploadProgress(null);
        return;
      }

      // FLOW 2: Standard job creation without immediate media file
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

      setJobs(prev => [data, ...prev]);
      setSelectedJobId(data.id);
      setIsModalOpen(false);
      setNewTitle('');
      setNewReference('');
      setSelectedFile(null);
    } catch (err: unknown) {
      console.error(err);
      const msg = err instanceof Error ? err.message : 'Falha na comunicação com o servidor.';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleUpdateSpeaker(speakerId: string) {
    if (!selectedJob || !editSpeakerName.trim()) {
      setEditingSpeakerId(null);
      return;
    }

    try {
      const authHeaders = await getAuthHeader();
      const res = await fetch(`/api/transcriptions/${selectedJob.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          speakerId,
          displayName: editSpeakerName.trim(),
        }),
      });

      if (res.ok) {
        const updatedJob = await res.json();
        setJobs(prev => prev.map(j => (j.id === updatedJob.id ? updatedJob : j)));
      }
    } catch (err) {
      console.error('Failed to update speaker:', err);
    } finally {
      setEditingSpeakerId(null);
      setEditSpeakerName('');
    }
  }

  function formatSeconds(sec: number) {
    const mins = Math.floor(sec / 60);
    const remainingSecs = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 10);
    return `${mins.toString().padStart(2, '0')}:${remainingSecs
      .toString()
      .padStart(2, '0')}.${ms}`;
  }

  function formatBytes(bytes: number) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  function handleCopyTranscript() {
    if (selectedJob?.result?.fullText) {
      navigator.clipboard.writeText(selectedJob.result.fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '28px 24px' }}>
      {/* Top Header */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '28px',
          borderBottom: '1px solid var(--border-subtle)',
          paddingBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #4f46e5, #06b6d4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 20px rgba(79, 70, 229, 0.4)',
            }}
          >
            <Scale size={24} color="#ffffff" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1 style={{ fontSize: '1.45rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
                Legal Transcriber
              </h1>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  background: 'rgba(99, 102, 241, 0.2)',
                  color: '#a5b4fc',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  border: '1px solid rgba(99, 102, 241, 0.3)',
                }}
              >
                F0.2 Cloud • Falantes Neutros
              </span>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', marginTop: '3px' }}>
              Armazenamento privado no Google Cloud Storage, Cloud Tasks e diarização técnica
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
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border-subtle)',
              padding: '6px 14px',
              borderRadius: '10px',
            }}
          >
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #6366f1, #38bdf8)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: 700,
              }}
            >
              {user.displayName ? user.displayName.charAt(0).toUpperCase() : user.email?.charAt(0).toUpperCase() || 'U'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '0.78rem', color: '#f8fafc', fontWeight: 600 }}>
                {user.displayName || user.email?.split('@')[0]}
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                {user.email}
              </span>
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
              border: '1px solid rgba(239, 68, 68, 0.25)',
              background: 'rgba(239, 68, 68, 0.08)',
              color: '#fca5a5',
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
              setIsModalOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: 'var(--accent-primary)',
              color: '#ffffff',
              padding: '10px 18px',
              borderRadius: '10px',
              fontWeight: 600,
              fontSize: '0.88rem',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(99, 102, 241, 0.35)',
              transition: 'all 0.2s ease',
            }}
          >
            <Plus size={16} />
            Nova Sessão de Transcrição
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
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Sessões do Usuário
            </span>
            <FileAudio size={18} color="#a5b4fc" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '8px' }}>{jobs.length}</div>
          <div style={{ color: '#10b981', fontSize: '0.76rem', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <CheckCircle2 size={12} /> Isolamento Multi-tenant Ativo
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Armazenamento
            </span>
            <UploadCloud size={18} color="#06b6d4" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px', color: '#38bdf8' }}>
            Cloud Storage Privado
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Upload Resumível (1 GB, máx. 2 GB)
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Fila Assíncrona
            </span>
            <Layers size={18} color="#f59e0b" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px' }}>Google Cloud Tasks</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Idempotência determinística & OIDC
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Diarização Neutra
            </span>
            <Users size={18} color="#ec4899" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px' }}>Falantes Neutros</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Identificadores técnicos e edição livre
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
        <div className="glass-panel" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'rgba(0, 0, 0, 0.25)',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <Search size={15} color="var(--text-muted)" />
              <input
                id="search-input"
                type="text"
                placeholder="Buscar arquivo ou referência..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: '#ffffff',
                  fontSize: '0.85rem',
                  width: '100%',
                }}
              />
            </div>
          </div>

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['all', 'general', 'hearing', 'deposition', 'meeting', 'interview'] as const).map(type => (
              <button
                key={type}
                onClick={() => setSelectedType(type)}
                style={{
                  fontSize: '0.72rem',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  border: '1px solid',
                  borderColor: selectedType === type ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  background: selectedType === type ? 'rgba(99, 102, 241, 0.25)' : 'transparent',
                  color: selectedType === type ? '#ffffff' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontWeight: selectedType === type ? 600 : 400,
                  transition: 'all 0.15s ease',
                }}
              >
                {type === 'all'
                  ? 'Todos'
                  : type === 'general'
                    ? 'Geral'
                    : type === 'hearing'
                      ? 'Audiência'
                      : type === 'deposition'
                        ? 'Depoimento'
                        : type === 'meeting'
                          ? 'Reunião'
                          : 'Entrevista'}
              </button>
            ))}
          </div>

          {/* Job List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '600px', overflowY: 'auto' }}>
            {isLoading ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Carregando sessões...
              </div>
            ) : filteredJobs.length === 0 ? (
              <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Nenhuma sessão encontrada para este usuário.
              </div>
            ) : (
              filteredJobs.map(job => {
                const isSelected = job.id === selectedJob?.id;
                return (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      border: '1px solid',
                      borderColor: isSelected ? 'rgba(99, 102, 241, 0.5)' : 'transparent',
                      background: isSelected ? 'rgba(99, 102, 241, 0.12)' : 'rgba(255, 255, 255, 0.02)',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background:
                            job.status === 'completed'
                              ? 'rgba(16, 185, 129, 0.2)'
                              : job.status === 'uploaded'
                                ? 'rgba(59, 130, 246, 0.2)'
                                : job.status === 'processing'
                                  ? 'rgba(245, 158, 11, 0.2)'
                                  : 'rgba(148, 163, 184, 0.2)',
                          color:
                            job.status === 'completed'
                              ? '#34d399'
                              : job.status === 'uploaded'
                                ? '#60a5fa'
                                : job.status === 'processing'
                                  ? '#fbbf24'
                                  : '#cbd5e1',
                        }}
                      >
                        {job.status === 'completed'
                          ? 'Concluído'
                          : job.status === 'uploaded'
                            ? 'Arquivo Enviado'
                            : job.status === 'processing'
                              ? 'Processando'
                              : job.status === 'uploading'
                                ? 'Enviando'
                                : 'Pendente'}
                      </span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {new Date(job.createdAt).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                    <h3 style={{ fontSize: '0.88rem', fontWeight: 600, color: '#f8fafc', marginBottom: '4px' }}>
                      {job.title}
                    </h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      <span>{job.type}</span>
                      {job.caseReference && <span>• {job.caseReference}</span>}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Job Workspace Detail */}
        {selectedJob ? (
          <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header info */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      padding: '2px 8px',
                      borderRadius: '4px',
                      background:
                        selectedJob.status === 'completed'
                          ? 'rgba(16, 185, 129, 0.2)'
                          : selectedJob.status === 'uploaded'
                            ? 'rgba(59, 130, 246, 0.2)'
                            : 'rgba(245, 158, 11, 0.2)',
                      color:
                        selectedJob.status === 'completed'
                          ? '#34d399'
                          : selectedJob.status === 'uploaded'
                            ? '#60a5fa'
                            : '#fbbf24',
                    }}
                  >
                    {selectedJob.status === 'completed'
                      ? 'Concluído'
                      : selectedJob.status === 'uploaded'
                        ? 'Arquivo Enviado'
                        : selectedJob.status === 'processing'
                          ? 'Processando'
                          : selectedJob.status}
                  </span>
                  {selectedJob.caseReference && (
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      Ref: {selectedJob.caseReference}
                    </span>
                  )}
                </div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 700, color: '#f8fafc' }}>
                  {selectedJob.title}
                </h2>
              </div>

              {selectedJob.result?.fullText && (
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    id="btn-copy-transcript"
                    onClick={handleCopyTranscript}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: '8px',
                      color: '#ffffff',
                      fontSize: '0.8rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    <Copy size={14} />
                    {copied ? 'Copiado!' : 'Copiar Texto Integral'}
                  </button>
                </div>
              )}
            </div>

            {/* Audio Scrubber Mock Player */}
            {selectedJob.audioMetadata && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  background: 'rgba(0, 0, 0, 0.3)',
                  padding: '12px 18px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <button
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: 'var(--accent-primary)',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#ffffff',
                  }}
                >
                  <Play size={16} style={{ marginLeft: '2px' }} />
                </button>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    <span>00:00.0</span>
                    <span>
                      {selectedJob.audioMetadata.durationSeconds > 0
                        ? formatSeconds(selectedJob.audioMetadata.durationSeconds)
                        : formatBytes(selectedJob.audioMetadata.fileSizeBytes)}
                    </span>
                  </div>
                  <div
                    style={{
                      height: '6px',
                      background: 'rgba(255, 255, 255, 0.1)',
                      borderRadius: '999px',
                      overflow: 'hidden',
                      position: 'relative',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: selectedJob.status === 'completed' ? '100%' : '35%',
                        background: 'linear-gradient(90deg, #6366f1, #06b6d4)',
                        borderRadius: '999px',
                      }}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)' }}>
                  <Volume2 size={16} />
                  <span style={{ fontSize: '0.76rem' }}>
                    {selectedJob.audioMetadata.mimeType.includes('video') ? 'Vídeo (Áudio Privado)' : '16 kHz mono'}
                  </span>
                </div>
              </div>
            )}

            {/* Navigation Tabs */}
            <div style={{ display: 'flex', gap: '12px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '2px' }}>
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
                  color: activeTab === 'segments' ? '#ffffff' : 'var(--text-secondary)',
                  fontWeight: activeTab === 'segments' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom: activeTab === 'segments' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                }}
              >
                <FileText size={15} />
                Transcrição com Falantes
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
                  color: activeTab === 'summary' ? '#ffffff' : 'var(--text-secondary)',
                  fontWeight: activeTab === 'summary' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom: activeTab === 'summary' ? '2px solid var(--accent-primary)' : '2px solid transparent',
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
                  color: activeTab === 'metadata' ? '#ffffff' : 'var(--text-secondary)',
                  fontWeight: activeTab === 'metadata' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom: activeTab === 'metadata' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                }}
              >
                <Layers size={15} />
                Metadados Técnicos
              </button>
            </div>

            {/* Tab 1: Segments Diarization or Uploaded State Banner */}
            {activeTab === 'segments' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Specific requirement for F0.2: File uploaded waiting processing */}
                {selectedJob.status === 'uploaded' && (
                  <div
                    style={{
                      padding: '42px 24px',
                      textAlign: 'center',
                      background: 'rgba(59, 130, 246, 0.08)',
                      borderRadius: '12px',
                      border: '1px solid rgba(59, 130, 246, 0.25)',
                    }}
                  >
                    <CheckCircle2 size={40} color="#60a5fa" style={{ margin: '0 auto 14px' }} />
                    <h3 style={{ fontSize: '1.15rem', fontWeight: 600, color: '#93c5fd', marginBottom: '8px' }}>
                      Arquivo enviado — aguardando processamento
                    </h3>
                    <p style={{ fontSize: '0.88rem', color: '#cbd5e1', maxWidth: '520px', margin: '0 auto', lineHeight: '1.5' }}>
                      O arquivo foi armazenado de forma segura no Google Cloud Storage e a tarefa de transcrição foi enfileirada no Google Cloud Tasks.
                    </p>
                  </div>
                )}

                {/* Speaker roster legend with renaming button */}
                {selectedJob.result?.speakers && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      flexWrap: 'wrap',
                      background: 'rgba(255, 255, 255, 0.02)',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                      FALANTES DIARIZADOS:
                    </span>
                    {selectedJob.result.speakers.map(s => {
                      const isEditing = editingSpeakerId === s.speakerId;
                      return (
                        <div
                          key={s.speakerId}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            background: 'rgba(99, 102, 241, 0.1)',
                            border: '1px solid rgba(99, 102, 241, 0.25)',
                            padding: '3px 8px',
                            borderRadius: '6px',
                          }}
                        >
                          <span style={{ fontSize: '0.72rem', color: '#818cf8', fontWeight: 600 }}>
                            {s.technicalLabel}
                          </span>
                          {isEditing ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <input
                                type="text"
                                value={editSpeakerName}
                                onChange={e => setEditSpeakerName(e.target.value)}
                                style={{
                                  background: '#0f172a',
                                  border: '1px solid #6366f1',
                                  color: '#ffffff',
                                  fontSize: '0.78rem',
                                  padding: '2px 4px',
                                  borderRadius: '4px',
                                  width: '90px',
                                }}
                                autoFocus
                              />
                              <button
                                onClick={() => handleUpdateSpeaker(s.speakerId)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: '#34d399',
                                  cursor: 'pointer',
                                  display: 'flex',
                                }}
                              >
                                <Check size={14} />
                              </button>
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.78rem', color: '#cbd5e1', fontWeight: 500 }}>
                              {s.displayName}
                            </span>
                          )}
                          {!isEditing && (
                            <button
                              onClick={() => {
                                setEditingSpeakerId(s.speakerId);
                                setEditSpeakerName(s.displayName);
                              }}
                              title="Renomear falante"
                              style={{
                                background: 'none',
                                border: 'none',
                                color: 'var(--text-muted)',
                                cursor: 'pointer',
                                display: 'flex',
                                padding: '1px',
                              }}
                            >
                              <Edit2 size={12} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Segments Timeline */}
                {selectedJob.status !== 'uploaded' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '6px' }}>
                    {selectedJob.result?.segments && selectedJob.result.segments.length > 0 ? (
                      selectedJob.result.segments.map(seg => (
                        <div
                          key={seg.id}
                          style={{
                            background: 'rgba(255, 255, 255, 0.02)',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: '10px',
                            padding: '14px 18px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  fontFamily: 'monospace',
                                  color: '#94a3b8',
                                  background: 'rgba(0, 0, 0, 0.3)',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                }}
                              >
                                {formatSeconds(seg.startTime)} - {formatSeconds(seg.endTime)}
                              </span>
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  color: '#a5b4fc',
                                  background: 'rgba(99, 102, 241, 0.15)',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  fontWeight: 600,
                                }}
                              >
                                {seg.displayName} ({seg.technicalLabel})
                              </span>
                            </div>
                            <span style={{ fontSize: '0.72rem', color: '#10b981', fontWeight: 600 }}>
                              {Math.round(seg.confidence * 100)}% precisão
                            </span>
                          </div>
                          <p style={{ fontSize: '0.92rem', lineHeight: '1.6', color: '#e2e8f0' }}>
                            {seg.text}
                          </p>
                        </div>
                      ))
                    ) : (
                      <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                        {selectedJob.status === 'processing'
                          ? 'O áudio está sendo processado na fila...'
                          : 'Nenhum segmento transcrito disponível.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Summary */}
            {activeTab === 'summary' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    background: 'rgba(99, 102, 241, 0.08)',
                    border: '1px solid rgba(99, 102, 241, 0.25)',
                    borderRadius: '10px',
                    padding: '18px',
                  }}
                >
                  <h4 style={{ fontSize: '0.94rem', fontWeight: 600, color: '#c7d2fe', marginBottom: '8px' }}>
                    Resumo do Registro
                  </h4>
                  <p style={{ fontSize: '0.9rem', lineHeight: '1.6', color: '#e2e8f0' }}>
                    {selectedJob.result?.summary || 'Nenhum resumo gerado para este arquivo.'}
                  </p>
                </div>
              </div>
            )}

            {/* Tab 3: Metadata & Architecture */}
            {activeTab === 'metadata' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ background: 'rgba(0, 0, 0, 0.3)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '12px' }}>
                    Parâmetros Técnicos do Arquivo & Nuvem
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', fontSize: '0.84rem' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Arquivo Original: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.fileName || 'N/A'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>MIME Type: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.mimeType || 'N/A'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Tamanho em Disco: </span>
                      <span style={{ color: '#f8fafc' }}>
                        {selectedJob.audioMetadata?.fileSizeBytes
                          ? formatBytes(selectedJob.audioMetadata.fileSizeBytes)
                          : 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Proprietário (UID): </span>
                      <code style={{ color: '#a5b4fc', fontSize: '0.76rem' }}>{selectedJob.userId}</code>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--text-muted)' }}>URI Privada no Cloud Storage: </span>
                      <code style={{ color: '#38bdf8', fontSize: '0.78rem' }}>
                        {selectedJob.audioMetadata?.storageUri || 'In-Memory Mock'}
                      </code>
                    </div>
                  </div>
                </div>

                <div style={{ background: 'rgba(0, 0, 0, 0.3)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '12px' }}>
                    Configuração de Reconhecimento e Diarização
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', fontSize: '0.84rem' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Idioma: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.diarizationConfig.languageCode}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Diarização Ativa: </span>
                      <span style={{ color: '#10b981' }}>{selectedJob.diarizationConfig.enableSpeakerDiarization ? 'Sim' : 'Não'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Faixa de Falantes: </span>
                      <span style={{ color: '#f8fafc' }}>
                        {selectedJob.diarizationConfig.minSpeakers} a {selectedJob.diarizationConfig.maxSpeakers}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Identificador Único: </span>
                      <code style={{ color: '#94a3b8', fontSize: '0.76rem' }}>{selectedJob.id}</code>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="glass-panel" style={{ padding: '60px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Selecione uma sessão à esquerda para inspecionar os detalhes.
          </div>
        )}
      </div>

      {/* Modal: New Transcription Session with Direct Cloud Storage Upload */}
      {isModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 999,
          }}
        >
          <div
            className="glass-panel animate-fade-in"
            style={{
              width: '100%',
              maxWidth: '520px',
              padding: '28px',
              backgroundColor: '#0d1322',
            }}
          >
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '6px' }}>
              Nova Sessão de Transcrição
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              Envie um arquivo de áudio ou vídeo para armazenamento privado e processamento assíncrono.
            </p>

            {formError && (
              <div
                style={{
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  color: '#fca5a5',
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
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                  Título da Gravação *
                </label>
                <input
                  id="input-title"
                  type="text"
                  required
                  placeholder="Ex: Audiência de Instrução e Julgamento 01"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid var(--border-subtle)',
                    color: '#ffffff',
                    fontSize: '0.88rem',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                  Tipo de Sessão
                </label>
                <select
                  id="select-type"
                  value={newType}
                  onChange={e => setNewType(e.target.value as TranscriptionType)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: '#151d30',
                    border: '1px solid var(--border-subtle)',
                    color: '#ffffff',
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
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                  Referência Interna do Usuário (Opcional)
                </label>
                <input
                  id="input-reference"
                  type="text"
                  placeholder="Ex: Pasta 102/2026 ou código interno"
                  value={newReference}
                  onChange={e => setNewReference(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid var(--border-subtle)',
                    color: '#ffffff',
                    fontSize: '0.88rem',
                    outline: 'none',
                  }}
                />
              </div>

              {/* File Upload Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                  Arquivo de Mídia (Áudio ou Vídeo, padrão 1 GB, máx. 2 GB)
                </label>
                <div
                  style={{
                    border: '2px dashed rgba(255, 255, 255, 0.15)',
                    borderRadius: '10px',
                    padding: '16px',
                    textAlign: 'center',
                    background: selectedFile ? 'rgba(99, 102, 241, 0.08)' : 'rgba(0, 0, 0, 0.2)',
                    cursor: 'pointer',
                    position: 'relative',
                  }}
                >
                  <input
                    type="file"
                    accept="audio/*,video/*"
                    onChange={e => {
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
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                      {selectedFile.type.startsWith('video') ? (
                        <FileVideo size={22} color="#38bdf8" />
                      ) : (
                        <FileAudio size={22} color="#818cf8" />
                      )}
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#f8fafc' }}>
                          {selectedFile.name}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {formatBytes(selectedFile.size)} • {selectedFile.type || 'Formato detectado'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <UploadCloud size={28} color="#94a3b8" style={{ margin: '0 auto 6px' }} />
                      <div style={{ fontSize: '0.84rem', color: '#cbd5e1' }}>
                        Clique ou arraste um arquivo de áudio ou vídeo aqui
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        Formatos permitidos: MP3, WAV, AAC, M4A, OGG, MP4, MOV, MKV, etc.
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Progress Bar during Upload */}
              {uploadProgress !== null && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: '#cbd5e1', marginBottom: '4px' }}>
                    <span>Enviando diretamente para o Cloud Storage...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div
                    style={{
                      height: '8px',
                      background: 'rgba(255, 255, 255, 0.1)',
                      borderRadius: '999px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${uploadProgress}%`,
                        background: 'linear-gradient(90deg, #6366f1, #06b6d4)',
                        transition: 'width 0.2s ease',
                      }}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                  style={{
                    padding: '10px 16px',
                    borderRadius: '8px',
                    background: 'transparent',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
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
                    background: 'var(--accent-primary)',
                    border: 'none',
                    color: '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.86rem',
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                    opacity: isSubmitting ? 0.7 : 1,
                  }}
                >
                  {isSubmitting ? (uploadProgress !== null ? 'Enviando...' : 'Criando...') : 'Iniciar Sessão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
