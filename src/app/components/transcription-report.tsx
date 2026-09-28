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
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-card)',
        padding: '28px 32px',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
        color: 'var(--color-text)',
      }}
    >
      {/* Top Action Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
          borderBottom: '1px solid var(--color-border-subtle)',
          paddingBottom: '18px',
        }}
      >
        <div>
          <div style={{ fontSize: '0.74rem', letterSpacing: '0.12em', color: 'var(--color-primary)', fontWeight: 700 }}>
            {reportData.title}
          </div>
          <h2 style={{ fontSize: '1.3rem', fontWeight: 700, margin: '2px 0 0', color: 'var(--color-text)' }}>
            {reportData.subtitle}
          </h2>
          {reportData.session.caseReference && (
            <div style={{ fontSize: '0.84rem', color: 'var(--color-primary)', fontWeight: 600, marginTop: '2px' }}>
              Processo: {reportData.session.caseReference}
            </div>
          )}
        </div>

        {/* Action Buttons: DOCX and PDF */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          {!isCompleted && (
            <div
              id="report-not-completed-badge"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--color-warning-bg)',
                border: '1px solid var(--color-warning-border)',
                color: 'var(--color-warning)',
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
              background: !isCompleted ? 'transparent' : 'var(--color-surface)',
              border: !isCompleted ? '1px solid var(--color-border)' : '1px solid var(--color-primary)',
              borderRadius: 'var(--radius-sm)',
              padding: '8px 16px',
              color: !isCompleted ? 'var(--color-text-muted)' : 'var(--color-primary)',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: !isCompleted || isDownloadingDocx ? 'not-allowed' : 'pointer',
              opacity: !isCompleted ? 0.6 : 1,
              transition: 'all 0.15s ease',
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
              background: !isCompleted ? 'var(--color-border)' : 'var(--color-primary)',
              border: '1px solid var(--color-primary)',
              borderRadius: 'var(--radius-sm)',
              padding: '8px 16px',
              color: '#ffffff',
              fontSize: '0.82rem',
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
            borderRadius: 'var(--radius-sm)',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger-border)',
            color: 'var(--color-danger)',
            fontSize: '0.82rem',
          }}
        >
          <AlertCircle size={16} />
          <span>{downloadError}</span>
        </div>
      )}

      {/* A. DADOS DO ATO */}
      <section>
        <h3 style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--color-primary)', textTransform: 'uppercase', marginBottom: '10px', letterSpacing: '0.04em' }}>
          A. DADOS DO ATO
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
            gap: '12px',
            background: 'var(--color-surface-elevated)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
            padding: '16px 18px',
            fontSize: '0.83rem',
          }}
        >
          {reportData.session.caseReference && (
            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Processo / Referência: </span>
              <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>{reportData.session.caseReference}</span>
            </div>
          )}
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Título da Sessão: </span>
            <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>{reportData.session.title}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Tipo do Ato: </span>
            <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>{reportData.session.typeLabel}</span>
          </div>
          {reportData.session.eventDate && (
            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Data da Audiência: </span>
              <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>{reportData.session.eventDate}</span>
            </div>
          )}
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Duração Real: </span>
            <span style={{ fontWeight: 600, color: 'var(--color-accent)' }}>{reportData.session.durationFormatted}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Idioma: </span>
            <span>{reportData.session.languageCode}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Arquivo Original: </span>
            <span style={{ fontWeight: 500 }}>{reportData.session.originalFileName}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Data de Envio: </span>
            <span>{reportData.session.createdAtFormatted}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Data de Conclusão: </span>
            <span style={{ fontWeight: reportData.session.completedAtFormatted && reportData.session.completedAtFormatted !== 'Não registrado' ? 600 : 400 }}>
              {reportData.session.completedAtFormatted || 'Não registrado'}
            </span>
          </div>
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Status: </span>
            <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>{reportData.session.statusLabel}</span>
          </div>
          {reportData.session.context && (
            <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '8px', marginTop: '4px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>Contexto: </span>
              <span style={{ color: 'var(--color-text)' }}>{reportData.session.context}</span>
            </div>
          )}
        </div>
      </section>

      {/* B. PARTICIPANTES */}
      <section>
        <h3 style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--color-primary)', textTransform: 'uppercase', marginBottom: '10px', letterSpacing: '0.04em' }}>
          B. PARTICIPANTES
        </h3>
        <div style={{ overflowX: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'var(--color-surface-elevated)', color: 'var(--color-text)' }}>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-border)' }}>Falante</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-border)' }}>Nome Identificado</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-border)' }}>Função</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-border)' }}>Observações</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-border)' }}>Validação</th>
              </tr>
            </thead>
            <tbody>
              {reportData.participants.length > 0 ? (
                reportData.participants.map((spk, idx) => (
                  <tr
                    key={spk.speakerId}
                    style={{
                      borderBottom: idx < reportData.participants.length - 1 ? '1px solid var(--color-border-subtle)' : 'none',
                      background: idx % 2 === 0 ? 'transparent' : 'var(--color-surface-elevated)',
                    }}
                  >
                    <td style={{ padding: '10px 14px', fontFamily: 'monospace', color: 'var(--color-accent)', fontWeight: 600 }}>{spk.technicalLabel}</td>
                    <td
                      style={{
                        padding: '10px 14px',
                        fontWeight: spk.displayName === 'Não identificado' ? 400 : 600,
                        color: spk.displayName === 'Não identificado' ? 'var(--color-text-muted)' : 'var(--color-text)',
                        fontStyle: spk.displayName === 'Não identificado' ? 'italic' : 'normal',
                      }}
                    >
                      {spk.displayName}
                    </td>
                    <td style={{ padding: '10px 14px', color: 'var(--color-text)' }}>{spk.role || '—'}</td>
                    <td style={{ padding: '10px 14px', color: 'var(--color-text-muted)' }}>{spk.notes || '—'}</td>
                    <td style={{ padding: '10px 14px' }}>
                      {spk.manuallyConfirmed ? (
                        <span style={{ color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 500 }}>
                          <ShieldCheck size={14} /> Confirmado
                        </span>
                      ) : (
                        <span style={{ color: 'var(--color-text-subtle)' }}>Automático</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} style={{ padding: '12px 14px', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                    Nenhum participante identificado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* C. TRANSCRIÇÃO CRONOLÓGICA */}
      <section>
        <h3 style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--color-primary)', textTransform: 'uppercase', marginBottom: '10px', letterSpacing: '0.04em' }}>
          C. TRANSCRIÇÃO CRONOLÓGICA
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {reportData.segments.length > 0 ? (
            reportData.segments.map((seg) => (
              <div
                key={seg.id}
                style={{
                  background: seg.needsReview ? 'var(--color-warning-bg)' : 'var(--color-surface)',
                  border: seg.needsReview
                    ? '1px solid var(--color-warning-border)'
                    : '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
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
                        color: 'var(--color-primary)',
                        padding: '2px 0',
                      }}
                    >
                      [{seg.timeRangeFormatted}]
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--color-text)' }}>
                      {seg.speakerName}
                    </span>
                    {seg.role && (
                      <span style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
                        — {seg.role}
                      </span>
                    )}
                  </div>

                  {seg.needsReview && (
                    <span
                      style={{
                        fontSize: '0.72rem',
                        background: 'var(--color-warning-bg)',
                        color: 'var(--color-warning)',
                        border: '1px solid var(--color-warning-border)',
                        padding: '2px 8px',
                        borderRadius: 'var(--radius-sm)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontWeight: 600,
                      }}
                    >
                      <AlertTriangle size={12} /> Requer Revisão
                    </span>
                  )}
                </div>

                <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: '1.5', color: 'var(--color-text)', whiteSpace: 'pre-wrap' }}>
                  {seg.text}
                </p>
              </div>
            ))
          ) : (
            <div style={{ padding: '16px', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
              Nenhuma transcrição disponível.
            </div>
          )}
        </div>
      </section>

      {/* D. DESCRIÇÃO VISUAL DA GRAVAÇÃO */}
      <section>
        <h3 style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--color-primary)', textTransform: 'uppercase', marginBottom: '10px', letterSpacing: '0.04em' }}>
          D. DESCRIÇÃO VISUAL DA GRAVAÇÃO
        </h3>
        {reportData.visualEvents && reportData.visualEvents.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {reportData.visualEvents.map((ve, idx) => (
              <div
                key={idx}
                style={{
                  background: 'var(--color-surface)',
                  border: ve.needsReview ? '1px solid var(--color-warning-border)' : '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '12px 16px',
                  fontSize: '0.84rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ fontFamily: 'monospace', color: 'var(--color-primary)', fontWeight: 700 }}>
                    [{ve.timeRangeFormatted}]
                  </span>
                  {ve.needsReview && (
                    <span style={{ color: 'var(--color-warning)', fontSize: '0.72rem', background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning-border)', padding: '2px 6px', borderRadius: '4px', fontWeight: 600 }}>
                      Requer Revisão
                    </span>
                  )}
                </div>
                <div style={{ color: 'var(--color-text)' }}>{ve.description}</div>
                {ve.visibleText && (
                  <div
                    style={{
                      borderLeft: '2px solid var(--color-accent)',
                      paddingLeft: '10px',
                      color: 'var(--color-accent)',
                      fontStyle: 'italic',
                      marginTop: '6px',
                      fontSize: '0.82rem',
                    }}
                  >
                    Texto legível na tela: &ldquo;{ve.visibleText}&rdquo;
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: '12px 16px', color: 'var(--color-text-muted)', fontStyle: 'italic', background: 'var(--color-surface-elevated)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', fontSize: '0.82rem' }}>
            Nenhuma descrição visual registrada ou solicitada para esta gravação.
          </div>
        )}
      </section>

      {/* E. TRECHOS PARA REVISÃO HUMANA */}
      <section>
        <h3 style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--color-warning)', textTransform: 'uppercase', marginBottom: '10px', letterSpacing: '0.04em' }}>
          E. TRECHOS PARA REVISÃO HUMANA
        </h3>
        {reportData.reviewItems.length > 0 ? (
          <div
            style={{
              background: 'var(--color-warning-bg)',
              border: '1px solid var(--color-warning-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {reportData.reviewItems.map((item, idx) => (
              <div key={idx} style={{ fontSize: '0.83rem', display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                <span style={{ fontFamily: 'monospace', color: 'var(--color-warning)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  [{item.timeRangeFormatted}]
                </span>
                <span style={{ fontWeight: 700, color: 'var(--color-text)' }}>{item.speakerName}:</span>
                <span style={{ color: 'var(--color-text)', fontStyle: 'italic' }}>&ldquo;{item.text}&rdquo;</span>
              </div>
            ))}
          </div>
        ) : (
          <div
            style={{
              background: 'var(--color-surface-elevated)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px 16px',
              fontSize: '0.82rem',
              color: 'var(--color-text-muted)',
              fontStyle: 'italic',
            }}
          >
            Nenhum trecho marcado para revisão.
          </div>
        )}
      </section>

      {/* F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA */}
      <section
        style={{
          background: 'var(--color-surface-elevated)',
          border: '1px solid var(--color-border)',
          borderLeft: '3px solid var(--color-primary)',
          borderRadius: 'var(--radius-sm)',
          padding: '14px 18px',
        }}
      >
        <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--color-text)', textTransform: 'uppercase', margin: '0 0 6px 0', letterSpacing: '0.04em' }}>
          F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA
        </h4>
        <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: '1.5', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
          {reportData.mandatoryNotice}
        </p>
      </section>

      {/* G. METADADOS TÉCNICOS (Collapsible) */}
      <section style={{ borderTop: '1px solid var(--color-border-subtle)', paddingTop: '16px' }}>
        <button
          onClick={() => setTechnicalOpen((prev) => !prev)}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--color-text-muted)',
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
          <span>G. METADADOS TÉCNICOS</span>
        </button>

        {technicalOpen && (
          <div
            style={{
              marginTop: '12px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '10px',
              background: 'var(--color-surface-elevated)',
              border: '1px solid var(--color-border)',
              padding: '14px 16px',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.78rem',
              color: 'var(--color-text-muted)',
            }}
          >
            <div>
              <span>ID da Sessão: </span>
              <span style={{ color: 'var(--color-text)', fontFamily: 'monospace' }}>{reportData.technicalMetadata.id}</span>
            </div>
            <div>
              <span>Tamanho do Arquivo: </span>
              <span style={{ color: 'var(--color-text)' }}>{reportData.technicalMetadata.fileSizeFormatted}</span>
            </div>
            <div>
              <span>Tipo MIME: </span>
              <span style={{ color: 'var(--color-text)' }}>{reportData.technicalMetadata.mimeType}</span>
            </div>
            {reportData.technicalMetadata.sampleRateHertz && (
              <div>
                <span>Taxa de Amostragem: </span>
                <span style={{ color: 'var(--color-text)' }}>{reportData.technicalMetadata.sampleRateHertz} Hz</span>
              </div>
            )}
            {reportData.technicalMetadata.channels && (
              <div>
                <span>Canais de Áudio: </span>
                <span style={{ color: 'var(--color-text)' }}>{reportData.technicalMetadata.channels}</span>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
