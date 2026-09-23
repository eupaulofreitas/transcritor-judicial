'use client';

import React, { useState, useEffect } from 'react';
import {
  FileAudio,
  Scale,
  Users,
  Search,
  Plus,
  Clock,
  CheckCircle2,
  AlertCircle,
  Play,
  Volume2,
  Copy,
  Layers,
  FileText,
  Edit2,
  Check,
} from 'lucide-react';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { TranscriptionType } from '@/domain/enums/transcription-enums';

export default function DashboardPage() {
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
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function loadData() {
      try {
        setIsLoading(true);
        const res = await fetch('/api/transcriptions');
        if (res.ok) {
          const data = await res.json();
          setJobs(data.items);
          if (data.items.length > 0) {
            setSelectedJobId(prev => prev ?? data.items[0].id);
          }
        }
      } catch (err) {
        console.error('Failed to load transcriptions:', err);
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, []);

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

    try {
      const res = await fetch('/api/transcriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
    } catch (err) {
      console.error(err);
      setFormError('Falha na comunicação com o servidor.');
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
      const res = await fetch(`/api/transcriptions/${selectedJob.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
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
                MVP Verbatim • Falantes Neutros
              </span>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', marginTop: '3px' }}>
              Transcrição verbatim com diarização técnica e identificadores de oradores editáveis
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            id="btn-new-transcription"
            onClick={() => setIsModalOpen(true)}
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
              Sessões de Áudio
            </span>
            <FileAudio size={18} color="#a5b4fc" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '8px' }}>{jobs.length}</div>
          <div style={{ color: '#10b981', fontSize: '0.76rem', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <CheckCircle2 size={12} /> Processamento Local Ativo
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Modo de Transcrição
            </span>
            <FileText size={18} color="#06b6d4" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px', color: '#38bdf8' }}>
            Verbatim Estrito
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Fidelidade fonética integral
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Identificação de Vozes
            </span>
            <Users size={18} color="#f59e0b" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px' }}>Diarização Neutra</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Falantes com rótulo técnico e renomeação
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Motor Planejado
            </span>
            <Layers size={18} color="#ec4899" />
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: '8px' }}>gemini-3.5-transcribe</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Segmentação em blocos de até 28m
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
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
            {(['all', 'general', 'hearing', 'deposition', 'meeting', 'interview'] as const).map(type => (
              <button
                key={type}
                onClick={() => setSelectedType(type)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: 'none',
                  background: selectedType === type ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.05)',
                  color: selectedType === type ? '#ffffff' : 'var(--text-secondary)',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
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

          {/* Jobs List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '680px', overflowY: 'auto' }}>
            {isLoading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                Carregando sessões...
              </div>
            ) : filteredJobs.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                Nenhuma transcrição encontrada.
              </div>
            ) : (
              filteredJobs.map(job => {
                const isSelected = job.id === selectedJob?.id;
                return (
                  <div
                    key={job.id}
                    id={`job-card-${job.id}`}
                    onClick={() => setSelectedJobId(job.id)}
                    style={{
                      padding: '14px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      background: isSelected ? 'var(--bg-surface-hover)' : 'rgba(255, 255, 255, 0.02)',
                      border: isSelected ? '1px solid var(--border-focus)' : '1px solid transparent',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                      <span
                        className="badge badge-hearing"
                        style={{ textTransform: 'capitalize' }}
                      >
                        {job.type}
                      </span>
                      <span
                        className={`badge badge-${
                          job.status === 'completed' ? 'completed' : 'processing'
                        }`}
                      >
                        {job.status === 'completed' ? 'Concluído' : 'Processando'}
                      </span>
                    </div>

                    <h3 style={{ fontSize: '0.92rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '6px' }}>
                      {job.title}
                    </h3>

                    {job.caseReference && (
                      <div
                        style={{
                          fontSize: '0.78rem',
                          fontFamily: 'monospace',
                          color: '#38bdf8',
                          marginBottom: '8px',
                        }}
                      >
                        Ref: {job.caseReference}
                      </div>
                    )}

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Clock size={12} />
                        {job.audioMetadata
                          ? `${Math.round(job.audioMetadata.durationSeconds / 60)} min`
                          : 'Pendente'}
                      </span>
                      <span>
                        {job.result?.speakers.length || 0} falantes
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Workbench & Inspector */}
        {selectedJob ? (
          <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header of Selected Job */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: '1px solid var(--border-subtle)',
                paddingBottom: '18px',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                  <span className="badge badge-hearing" style={{ textTransform: 'capitalize' }}>
                    {selectedJob.type}
                  </span>
                  {selectedJob.caseReference && (
                    <span
                      style={{
                        fontSize: '0.84rem',
                        fontFamily: 'monospace',
                        color: '#38bdf8',
                        background: 'rgba(6, 182, 212, 0.12)',
                        padding: '2px 8px',
                        borderRadius: '6px',
                        border: '1px solid rgba(6, 182, 212, 0.25)',
                      }}
                    >
                      Ref: {selectedJob.caseReference}
                    </span>
                  )}
                </div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 700, color: '#f8fafc' }}>
                  {selectedJob.title}
                </h2>
              </div>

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
                    <span>{formatSeconds(selectedJob.audioMetadata.durationSeconds)}</span>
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
                        width: '45%',
                        background: 'linear-gradient(90deg, #6366f1, #06b6d4)',
                        borderRadius: '999px',
                      }}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)' }}>
                  <Volume2 size={16} />
                  <span style={{ fontSize: '0.76rem' }}>16 kHz mono</span>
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

            {/* Tab 1: Segments Diarization */}
            {activeTab === 'segments' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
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
                        ? 'O áudio está sendo processado...'
                        : 'Nenhum segmento transcrito disponível.'}
                    </div>
                  )}
                </div>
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
                    Parâmetros Técnicos do Áudio
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', fontSize: '0.84rem' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Arquivo: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.fileName || 'N/A'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>MIME Type: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.mimeType || 'N/A'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Duração: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.durationSeconds || 0}s</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Taxa de Amostragem: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.sampleRateHertz || 16000} Hz</span>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--text-muted)' }}>URI Canônica: </span>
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

      {/* Modal: New Transcription Session */}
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
              maxWidth: '500px',
              padding: '28px',
              backgroundColor: '#0d1322',
            }}
          >
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '6px' }}>
              Nova Sessão de Transcrição
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              Cadastre um novo arquivo para transcrição verbatim com diarização de falantes.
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
                <AlertCircle size={16} />
                {formError}
              </div>
            )}

            <form onSubmit={handleCreateJob} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                  Título do Arquivo *
                </label>
                <input
                  id="input-title"
                  type="text"
                  required
                  placeholder="Ex: Arquivo de demonstração 01"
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
                  Tipo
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
                  Referência Interna (Opcional)
                </label>
                <input
                  id="input-reference"
                  type="text"
                  placeholder="Ex: REF-DEMO-01 ou identificador do usuário"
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

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={{
                    padding: '10px 16px',
                    borderRadius: '8px',
                    background: 'transparent',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                    fontWeight: 500,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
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
                  {isSubmitting ? 'Criando...' : 'Iniciar Sessão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
