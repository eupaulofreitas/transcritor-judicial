'use client';

import React, { useState, useEffect } from 'react';
import {
  FileAudio,
  Scale,
  Sparkles,
  Users,
  Search,
  Plus,
  Clock,
  CheckCircle2,
  AlertCircle,
  Play,
  Volume2,
  Copy,
  Shield,
  Layers,
  FileText,
} from 'lucide-react';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { SpeakerRole, TranscriptionType } from '@/domain/enums/transcription-enums';
import { formatCnjProcessNumber } from '@/domain/validation/transcription-schemas';

export default function DashboardPage() {
  const [jobs, setJobs] = useState<TranscriptionJobProps[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'segments' | 'analysis' | 'metadata'>('segments');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<TranscriptionType | 'all'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // New Job Form State
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<TranscriptionType>('hearing');
  const [newCnj, setNewCnj] = useState('');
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
      (job.caseNumber && job.caseNumber.includes(searchQuery));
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
          caseNumber: newCnj.trim() ? newCnj.trim() : null,
          diarizationConfig: {
            languageCode: 'pt-BR',
            enableSpeakerDiarization: true,
            minSpeakers: 2,
            maxSpeakers: 5,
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
      setNewCnj('');
    } catch (err) {
      console.error(err);
      setFormError('Falha na comunicação com o servidor.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function getRoleBadge(role: SpeakerRole) {
    switch (role) {
      case 'judge':
        return <span className="speaker-badge speaker-judge">Magistrado</span>;
      case 'prosecutor':
        return <span className="speaker-badge speaker-prosecutor">Ministério Público</span>;
      case 'defense_lawyer':
        return <span className="speaker-badge speaker-defense">Advogado Defesa</span>;
      case 'plaintiff_lawyer':
        return <span className="speaker-badge speaker-plaintiff">Advogado Autor</span>;
      case 'witness':
        return <span className="speaker-badge speaker-witness">Testemunha</span>;
      case 'defendant':
        return <span className="speaker-badge speaker-defendant">Réu</span>;
      default:
        return <span className="speaker-badge speaker-judge">Declarante</span>;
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
                Legal Transcriber Google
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
                Clean Architecture • v0.1
              </span>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', marginTop: '3px' }}>
              Transcrição fonética, diarização de polos processuais e extração jurídica para atos orais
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
              Sessões Registradas
            </span>
            <FileAudio size={18} color="#a5b4fc" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '8px' }}>{jobs.length}</div>
          <div style={{ color: '#10b981', fontSize: '0.76rem', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <CheckCircle2 size={12} /> Audiências & Depoimentos
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Mecanismo de Validação
            </span>
            <Shield size={18} color="#06b6d4" />
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '8px', color: '#38bdf8' }}>
            CNJ Res. 65/2008
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Módulo 97 Base 10 Ativo
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Diarização e Polos
            </span>
            <Users size={18} color="#f59e0b" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '8px' }}>Multi-Orador</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Magistrado, MP, Defesa, Partes
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', fontWeight: 500 }}>
              Inteligência Jurídica
            </span>
            <Sparkles size={18} color="#ec4899" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '8px' }}>IA Semântica</div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '4px' }}>
            Resumos, Fatos e Contradições
          </div>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '380px 1fr',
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
                placeholder="Buscar por título ou CNJ..."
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
            {(['all', 'hearing', 'deposition', 'interrogation'] as const).map(type => (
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
                  : type === 'hearing'
                  ? 'Audiências'
                  : type === 'deposition'
                  ? 'Depoimentos'
                  : 'Interrogatórios'}
              </button>
            ))}
          </div>

          {/* Jobs List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '680px', overflowY: 'auto' }}>
            {isLoading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                Carregando atos processuais...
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
                        className={`badge badge-${
                          job.type === 'hearing' ? 'hearing' : job.type === 'deposition' ? 'deposition' : 'interrogation'
                        }`}
                      >
                        {job.type === 'hearing'
                          ? 'Audiência'
                          : job.type === 'deposition'
                          ? 'Depoimento'
                          : 'Interrogatório'}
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

                    {job.caseNumber && (
                      <div
                        style={{
                          fontSize: '0.78rem',
                          fontFamily: 'monospace',
                          color: '#38bdf8',
                          marginBottom: '8px',
                        }}
                      >
                        CNJ: {formatCnjProcessNumber(job.caseNumber)}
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
                        {job.result?.detectedSpeakers.length || 0} oradores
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
                  <span
                    className={`badge badge-${
                      selectedJob.type === 'hearing'
                        ? 'hearing'
                        : selectedJob.type === 'deposition'
                        ? 'deposition'
                        : 'interrogation'
                    }`}
                  >
                    {selectedJob.type === 'hearing'
                      ? 'Audiência Judicial'
                      : selectedJob.type === 'deposition'
                      ? 'Depoimento / Oitiva'
                      : 'Interrogatório'}
                  </span>
                  {selectedJob.caseNumber && (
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
                      CNJ: {formatCnjProcessNumber(selectedJob.caseNumber)}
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
                  {copied ? 'Copiado!' : 'Copiar Texto'}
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
                        width: '35%',
                        background: 'linear-gradient(90deg, #6366f1, #06b6d4)',
                        borderRadius: '999px',
                      }}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)' }}>
                  <Volume2 size={16} />
                  <span style={{ fontSize: '0.76rem' }}>16 kHz</span>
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
                Transcrição Diarizada
              </button>

              <button
                id="tab-analysis"
                onClick={() => setActiveTab('analysis')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  border: 'none',
                  background: 'transparent',
                  color: activeTab === 'analysis' ? '#ffffff' : 'var(--text-secondary)',
                  fontWeight: activeTab === 'analysis' ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  borderBottom: activeTab === 'analysis' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                }}
              >
                <Sparkles size={15} />
                Análise Jurídica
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
                Metadados & Arquitetura
              </button>
            </div>

            {/* Tab 1: Segments Diarization */}
            {activeTab === 'segments' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Speaker roster legend */}
                {selectedJob.result?.detectedSpeakers && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                      background: 'rgba(255, 255, 255, 0.02)',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                      ORADORES IDENTIFICADOS:
                    </span>
                    {selectedJob.result.detectedSpeakers.map(s => (
                      <span key={s.speakerTag} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {getRoleBadge(s.assignedRole)}
                        <span style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>
                          {s.assignedName || s.speakerTag}
                        </span>
                      </span>
                    ))}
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
                            {getRoleBadge(seg.speakerRole)}
                            <span style={{ fontSize: '0.84rem', fontWeight: 600, color: '#f1f5f9' }}>
                              {seg.speakerName || seg.speakerTag}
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
                        ? 'O áudio está sendo processado na esteira assíncrona...'
                        : 'Nenhum segmento transcrito disponível.'}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Legal AI Analysis */}
            {activeTab === 'analysis' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {selectedJob.result?.analysis ? (
                  <>
                    {/* Summary box */}
                    <div
                      style={{
                        background: 'rgba(99, 102, 241, 0.08)',
                        border: '1px solid rgba(99, 102, 241, 0.25)',
                        borderRadius: '10px',
                        padding: '18px',
                      }}
                    >
                      <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.94rem', fontWeight: 600, color: '#c7d2fe', marginBottom: '8px' }}>
                        <Sparkles size={16} /> Resumo Semântico do Ato
                      </h4>
                      <p style={{ fontSize: '0.9rem', lineHeight: '1.6', color: '#e2e8f0' }}>
                        {selectedJob.result.analysis.summary}
                      </p>
                    </div>

                    {/* Key Statements & Contradictions */}
                    <div>
                      <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '12px' }}>
                        Declarações Fáticas e Contradições Registradas
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {selectedJob.result.analysis.statements.map((stmt, idx) => (
                          <div
                            key={idx}
                            style={{
                              background: 'rgba(255, 255, 255, 0.02)',
                              borderLeft: `4px solid ${stmt.category === 'contradiction' ? '#ef4444' : '#6366f1'}`,
                              borderRadius: '0 8px 8px 0',
                              padding: '12px 16px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                              {getRoleBadge(stmt.speakerRole)}
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  textTransform: 'uppercase',
                                  fontWeight: 700,
                                  color: stmt.category === 'contradiction' ? '#f87171' : '#a5b4fc',
                                }}
                              >
                                {stmt.category === 'contradiction'
                                  ? 'Contradição / Inconsistência'
                                  : stmt.category === 'allegation'
                                  ? 'Alegação Controvertida'
                                  : 'Fato Relevante'}
                              </span>
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                ({formatSeconds(stmt.timestamp)})
                              </span>
                            </div>
                            <blockquote style={{ fontSize: '0.88rem', fontStyle: 'italic', color: '#f8fafc', lineHeight: '1.5' }}>
                              &ldquo;{stmt.quote}&rdquo;
                            </blockquote>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Entities Extracted */}
                    <div>
                      <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '10px' }}>
                        Entidades Jurídicas Detectadas
                      </h4>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {selectedJob.result.analysis.entities.map((ent, idx) => (
                          <span
                            key={idx}
                            style={{
                              background: 'rgba(255, 255, 255, 0.05)',
                              border: '1px solid var(--border-subtle)',
                              padding: '4px 10px',
                              borderRadius: '6px',
                              fontSize: '0.78rem',
                              color: '#cbd5e1',
                            }}
                          >
                            <strong>{ent.name}</strong> ({ent.type})
                          </span>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                    Análise semântica pendente para este registro.
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Metadata & Architecture */}
            {activeTab === 'metadata' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ background: 'rgba(0, 0, 0, 0.3)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '12px' }}>
                    Parâmetros do Arquivo de Áudio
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
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.durationSeconds || 0} segundos</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Taxa de Amostragem: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.audioMetadata?.sampleRateHertz || 16000} Hz</span>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--text-muted)' }}>Armazenamento Cloud URI: </span>
                      <code style={{ color: '#38bdf8', fontSize: '0.78rem' }}>
                        {selectedJob.audioMetadata?.storageUri || 'In-Memory Simulation'}
                      </code>
                    </div>
                  </div>
                </div>

                <div style={{ background: 'rgba(0, 0, 0, 0.3)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#f1f5f9', marginBottom: '12px' }}>
                    Configuração de Diarização Acústica
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', fontSize: '0.84rem' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Idioma: </span>
                      <span style={{ color: '#f8fafc' }}>{selectedJob.diarizationConfig.languageCode}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Diarização Habilitada: </span>
                      <span style={{ color: '#10b981' }}>{selectedJob.diarizationConfig.enableSpeakerDiarization ? 'Sim' : 'Não'}</span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Oradores (Mín / Máx): </span>
                      <span style={{ color: '#f8fafc' }}>
                        {selectedJob.diarizationConfig.minSpeakers} a {selectedJob.diarizationConfig.maxSpeakers} oradores
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Job ID: </span>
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
              maxWidth: '520px',
              padding: '28px',
              backgroundColor: '#0d1322',
            }}
          >
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, marginBottom: '6px' }}>
              Nova Sessão de Transcrição
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              Cadastre um novo ato processual oral para ingestão e diarização.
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
                  Título do Ato Processual *
                </label>
                <input
                  id="input-title"
                  type="text"
                  required
                  placeholder="Ex: Audiência de Instrução e Julgamento - 3ª Vara Cível"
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
                  Tipo de Procedimento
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
                  <option value="hearing">Audiência Judicial</option>
                  <option value="deposition">Depoimento / Oitiva de Testemunha</option>
                  <option value="interrogation">Interrogatório Policial/Judicial</option>
                  <option value="client_interview">Entrevista / Consulta Preliminar</option>
                  <option value="meeting">Reunião Jurídica</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                  Número do Processo CNJ (Opcional - Res. 65/2008)
                </label>
                <input
                  id="input-cnj"
                  type="text"
                  placeholder="Ex: 5001234-83.2024.8.26.0100"
                  value={newCnj}
                  onChange={e => setNewCnj(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid var(--border-subtle)',
                    color: '#ffffff',
                    fontSize: '0.88rem',
                    outline: 'none',
                    fontFamily: 'monospace',
                  }}
                />
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  Validação algorítmica Módulo 97 automática.
                </span>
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
