'use client';

import React, { useState, useMemo } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  FileText,
  Download,
  AlertCircle,
} from 'lucide-react';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  buildTranscriptionReportData,
  buildReportFileName,
} from '@/domain/report/transcription-report.dto';

interface TranscriptionReportProps {
  job: TranscriptionJobProps;
  token?: string | null;
}

export function TranscriptionReport({ job, token }: TranscriptionReportProps) {
  const [isDownloadingDocx, setIsDownloadingDocx] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [technicalOpen, setTechnicalOpen] = useState(false);

  const isCompleted = job.status === 'completed';

  // Single canonical report model for UI and export
  const reportData = useMemo(() => buildTranscriptionReportData(job), [job]);

  const handleDownloadDocx = async () => {
    if (!isCompleted) return;
    setIsDownloadingDocx(true);
    setDownloadError(null);
    try {
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`/api/transcriptions/${job.id}/report?format=docx`, { headers });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Erro ao gerar arquivo DOCX.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildReportFileName(job, 'docx');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      console.error('Falha ao baixar DOCX:', err);
      setDownloadError(err instanceof Error ? err.message : 'Erro ao baixar DOCX.');
    } finally {
      setIsDownloadingDocx(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!isCompleted) return;
    setIsDownloadingPdf(true);
    setDownloadError(null);
    try {
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`/api/transcriptions/${job.id}/report?format=pdf`, { headers });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Erro ao gerar arquivo PDF.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildReportFileName(job, 'pdf');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      console.error('Falha ao baixar PDF:', err);
      setDownloadError(err instanceof Error ? err.message : 'Erro ao baixar PDF.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div
      style={{
        background: 'rgba(15, 23, 42, 0.6)',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '12px',
        padding: '24px 28px',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
        color: '#f8fafc',
      }}
    >
      {/* Top Action Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
          paddingBottom: '16px',
        }}
      >
        <div>
          <div style={{ fontSize: '0.72rem', letterSpacing: '0.08em', color: '#818cf8', fontWeight: 700 }}>
            {reportData.title}
          </div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '2px 0 0', color: '#f8fafc' }}>
            {reportData.subtitle}
          </h2>
        </div>

        {/* Action Buttons: Only DOCX and PDF */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          {!isCompleted && (
            <div
              id="report-not-completed-badge"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                borderRadius: '6px',
                background: 'rgba(234, 179, 8, 0.12)',
                border: '1px solid rgba(234, 179, 8, 0.25)',
                color: '#fde047',
                fontSize: '0.8rem',
                fontWeight: 500,
              }}
            >
              <AlertCircle size={15} />
              <span>Relatório disponível após a conclusão do processamento.</span>
            </div>
          )}

          {/* Download DOCX */}
          <button
            id="btn-download-docx"
            onClick={handleDownloadDocx}
            disabled={!isCompleted || isDownloadingDocx}
            title={isCompleted ? 'Baixar Relatório em formato Word (.docx editável)' : 'Relatório disponível após a conclusão do processamento.'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: !isCompleted ? 'rgba(255, 255, 255, 0.04)' : 'rgba(59, 130, 246, 0.15)',
              border: !isCompleted ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(59, 130, 246, 0.35)',
              borderRadius: '6px',
              padding: '7px 14px',
              color: !isCompleted ? '#64748b' : '#93c5fd',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: !isCompleted || isDownloadingDocx ? 'not-allowed' : 'pointer',
              opacity: !isCompleted ? 0.6 : 1,
              transition: 'background 0.15s ease',
            }}
          >
            <FileText size={15} />
            <span>{isDownloadingDocx ? 'Gerando DOCX...' : 'Baixar DOCX'}</span>
          </button>

          {/* Download PDF */}
          <button
            id="btn-download-pdf"
            onClick={handleDownloadPdf}
            disabled={!isCompleted || isDownloadingPdf}
            title={isCompleted ? 'Baixar Relatório Oficial em PDF' : 'Relatório disponível após a conclusão do processamento.'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: !isCompleted ? 'rgba(255, 255, 255, 0.04)' : 'rgba(239, 68, 68, 0.15)',
              border: !isCompleted ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(239, 68, 68, 0.35)',
              borderRadius: '6px',
              padding: '7px 14px',
              color: !isCompleted ? '#64748b' : '#fca5a5',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: !isCompleted || isDownloadingPdf ? 'not-allowed' : 'pointer',
              opacity: !isCompleted ? 0.6 : 1,
              transition: 'background 0.15s ease',
            }}
          >
            <Download size={15} />
            <span>{isDownloadingPdf ? 'Gerando PDF...' : 'Baixar PDF'}</span>
          </button>
        </div>
      </div>

      {downloadError && (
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
          <span>{downloadError}</span>
        </div>
      )}

      {/* A. Dados da Sessão */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          A. Dados da Sessão
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '12px',
            background: 'rgba(255, 255, 255, 0.02)',
            border: '1px solid rgba(255, 255, 255, 0.06)',
            borderRadius: '8px',
            padding: '14px 16px',
            fontSize: '0.82rem',
          }}
        >
          <div>
            <span style={{ color: '#64748b' }}>Título: </span>
            <span style={{ fontWeight: 600 }}>{reportData.session.title}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Tipo de Ato: </span>
            <span style={{ fontWeight: 600 }}>{reportData.session.typeLabel}</span>
          </div>
          {reportData.session.caseReference && (
            <div>
              <span style={{ color: '#64748b' }}>Processo / Referência: </span>
              <span style={{ fontWeight: 600 }}>{reportData.session.caseReference}</span>
            </div>
          )}
          {reportData.session.context && (
            <div style={{ gridColumn: 'span 2' }}>
              <span style={{ color: '#64748b' }}>Contexto: </span>
              <span style={{ color: '#e2e8f0' }}>{reportData.session.context}</span>
            </div>
          )}
          {reportData.session.eventDate && (
            <div>
              <span style={{ color: '#64748b' }}>Data da Audiência / Evento: </span>
              <span style={{ fontWeight: 600 }}>{reportData.session.eventDate}</span>
            </div>
          )}
          <div>
            <span style={{ color: '#64748b' }}>Arquivo: </span>
            <span style={{ fontWeight: 600 }}>{reportData.session.originalFileName}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Data de Envio: </span>
            <span>{reportData.session.createdAtFormatted}</span>
          </div>
          {reportData.session.completedAtFormatted && (
            <div>
              <span style={{ color: '#64748b' }}>Data de Conclusão: </span>
              <span>{reportData.session.completedAtFormatted}</span>
            </div>
          )}
          <div>
            <span style={{ color: '#64748b' }}>Duração Total: </span>
            <span style={{ fontWeight: 600, color: '#38bdf8' }}>{reportData.session.durationFormatted}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Idioma: </span>
            <span>{reportData.session.languageCode}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Status da Sessão: </span>
            <span style={{ color: '#4ade80', fontWeight: 600 }}>{reportData.session.statusLabel}</span>
          </div>
        </div>
      </section>

      {/* B. Participantes Identificados */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          B. Participantes Identificados
        </h3>
        <div style={{ overflowX: 'auto', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '8px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'rgba(255, 255, 255, 0.05)', color: '#94a3b8' }}>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Falante Técnico</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Nome Identificado</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Função</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Observações</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {reportData.participants.length > 0 ? (
                reportData.participants.map((spk, idx) => (
                  <tr
                    key={spk.speakerId}
                    style={{
                      borderBottom: idx < reportData.participants.length - 1 ? '1px solid rgba(255, 255, 255, 0.04)' : 'none',
                      background: idx % 2 === 0 ? 'transparent' : 'rgba(255, 255, 255, 0.015)',
                    }}
                  >
                    <td style={{ padding: '10px 14px', fontFamily: 'monospace', color: '#a5b4fc' }}>{spk.technicalLabel}</td>
                    <td
                      style={{
                        padding: '10px 14px',
                        fontWeight: spk.displayName === 'Não identificado' ? 400 : 600,
                        color: spk.displayName === 'Não identificado' ? '#94a3b8' : '#f8fafc',
                        fontStyle: spk.displayName === 'Não identificado' ? 'italic' : 'normal',
                      }}
                    >
                      {spk.displayName}
                    </td>
                    <td style={{ padding: '10px 14px', color: '#cbd5e1' }}>{spk.role || 'Não informada'}</td>
                    <td style={{ padding: '10px 14px', color: '#94a3b8' }}>{spk.notes || '—'}</td>
                    <td style={{ padding: '10px 14px' }}>
                      {spk.manuallyConfirmed ? (
                        <span style={{ color: '#4ade80', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <ShieldCheck size={14} /> Confirmado
                        </span>
                      ) : (
                        <span style={{ color: '#64748b' }}>Automático</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} style={{ padding: '12px 14px', color: '#64748b', fontStyle: 'italic' }}>
                    Nenhum falante registrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* C. Transcrição Cronológica */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          C. Transcrição Cronológica
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {reportData.segments.length > 0 ? (
            reportData.segments.map((seg) => (
              <div
                key={seg.id}
                style={{
                  background: seg.needsReview ? 'rgba(245, 158, 11, 0.06)' : 'rgba(255, 255, 255, 0.02)',
                  border: seg.needsReview
                    ? '1px solid rgba(245, 158, 11, 0.25)'
                    : '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '8px',
                  padding: '14px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        fontFamily: 'monospace',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        background: 'rgba(99, 102, 241, 0.2)',
                        color: '#a5b4fc',
                        padding: '2px 8px',
                        borderRadius: '4px',
                      }}
                    >
                      [{seg.timeRangeFormatted}]
                    </span>
                    <span style={{ fontWeight: 600, fontSize: '0.88rem', color: '#f8fafc' }}>
                      {seg.speakerHeader}
                    </span>
                  </div>

                  {seg.needsReview && (
                    <span
                      style={{
                        fontSize: '0.72rem',
                        background: 'rgba(245, 158, 11, 0.2)',
                        color: '#f59e0b',
                        padding: '2px 6px',
                        borderRadius: '4px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <AlertTriangle size={12} /> Revisão Sugerida
                    </span>
                  )}
                </div>

                <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: '1.6', color: '#e2e8f0', whiteSpace: 'pre-wrap' }}>
                  {seg.text}
                </p>
              </div>
            ))
          ) : (
            <div style={{ padding: '16px', color: '#64748b', fontStyle: 'italic' }}>
              Nenhum segmento transcrito disponível.
            </div>
          )}
        </div>
      </section>

      {/* D. Descrição Visual da Gravação */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          D. Descrição Visual da Gravação
        </h3>
        {reportData.visualEvents && reportData.visualEvents.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {reportData.visualEvents.map((ve, idx) => (
              <div
                key={idx}
                style={{
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: ve.needsReview ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '8px',
                  padding: '12px 16px',
                  fontSize: '0.82rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ fontFamily: 'monospace', color: '#a5b4fc', fontWeight: 600 }}>
                    [{ve.timeRangeFormatted}]
                  </span>
                  {ve.needsReview && (
                    <span style={{ color: '#f59e0b', fontSize: '0.72rem', background: 'rgba(245, 158, 11, 0.15)', padding: '2px 6px', borderRadius: '4px' }}>
                      Requer Revisão
                    </span>
                  )}
                </div>
                <div style={{ color: '#e2e8f0' }}>{ve.description}</div>
                {ve.visibleText && (
                  <div style={{ color: '#94a3b8', fontStyle: 'italic', marginTop: '4px' }}>
                    Texto legível na tela: &ldquo;{ve.visibleText}&rdquo;
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: '12px 16px', color: '#64748b', fontStyle: 'italic', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)', fontSize: '0.82rem' }}>
            Nenhuma descrição visual registrada ou solicitada para esta gravação.
          </div>
        )}
      </section>

      {/* E. Trechos para Revisão */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f59e0b', textTransform: 'uppercase', marginBottom: '10px' }}>
          E. Trechos para Revisão Humana
        </h3>
        {reportData.reviewItems.length > 0 ? (
          <div
            style={{
              background: 'rgba(245, 158, 11, 0.05)',
              border: '1px solid rgba(245, 158, 11, 0.2)',
              borderRadius: '8px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {reportData.reviewItems.map((item, idx) => (
              <div key={idx} style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                <span style={{ fontFamily: 'monospace', color: '#f59e0b', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  [{item.timeRangeFormatted}]
                </span>
                <span style={{ fontWeight: 600, color: '#f8fafc' }}>{item.speakerName}:</span>
                <span style={{ color: '#cbd5e1', fontStyle: 'italic' }}>&ldquo;{item.text}&rdquo;</span>
              </div>
            ))}
          </div>
        ) : (
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid rgba(255, 255, 255, 0.06)',
              borderRadius: '8px',
              padding: '12px 16px',
              fontSize: '0.82rem',
              color: '#94a3b8',
              fontStyle: 'italic',
            }}
          >
            Nenhum trecho marcado para revisão.
          </div>
        )}
      </section>

      {/* F. Observação Legal Obrigatória */}
      <section
        style={{
          background: 'rgba(99, 102, 241, 0.08)',
          border: '1px solid rgba(99, 102, 241, 0.25)',
          borderRadius: '8px',
          padding: '14px 18px',
        }}
      >
        <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: '#a5b4fc', textTransform: 'uppercase', margin: '0 0 6px 0' }}>
          F. Observação Legal Obrigatória
        </h4>
        <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: '1.5', color: '#cbd5e1', fontStyle: 'italic' }}>
          {reportData.mandatoryNotice}
        </p>
      </section>

      {/* G. Metadados Técnicos (Collapsible) */}
      <section style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '16px' }}>
        <button
          onClick={() => setTechnicalOpen((prev) => !prev)}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            fontSize: '0.82rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            cursor: 'pointer',
            padding: 0,
          }}
        >
          {technicalOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <span>G. Metadados Técnicos (Auditoria e Nuvem)</span>
        </button>

        {technicalOpen && (
          <div
            style={{
              marginTop: '12px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '10px',
              background: 'rgba(0, 0, 0, 0.25)',
              padding: '12px 14px',
              borderRadius: '6px',
              fontSize: '0.78rem',
              fontFamily: 'monospace',
              color: '#94a3b8',
            }}
          >
            <div>
              <span>ID: </span>
              <span style={{ color: '#cbd5e1' }}>{reportData.technicalMetadata.id}</span>
            </div>
            <div>
              <span>Tamanho: </span>
              <span style={{ color: '#cbd5e1' }}>{reportData.technicalMetadata.fileSizeFormatted}</span>
            </div>
            <div>
              <span>MIME: </span>
              <span style={{ color: '#cbd5e1' }}>{reportData.technicalMetadata.mimeType}</span>
            </div>
            {reportData.technicalMetadata.sampleRateHertz && (
              <div>
                <span>Amostragem: </span>
                <span style={{ color: '#cbd5e1' }}>{reportData.technicalMetadata.sampleRateHertz} Hz</span>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
