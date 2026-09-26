'use client';

import React, { useState } from 'react';
import {
  Copy,
  Printer,
  Check,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { formatTimeDisplay } from './media-player';

interface TranscriptionReportProps {
  job: TranscriptionJobProps;
}

const TYPE_TRANSLATIONS: Record<string, string> = {
  hearing: 'Audiência',
  deposition: 'Depoimento',
  meeting: 'Reunião',
  interview: 'Entrevista',
  general: 'Geral',
};

export function TranscriptionReport({ job }: TranscriptionReportProps) {
  const [copied, setCopied] = useState(false);
  const [technicalOpen, setTechnicalOpen] = useState(false);

  const durationSecs = job.audioMetadata?.durationSeconds ?? 0;
  const durationFormatted = formatTimeDisplay(durationSecs);
  const typeDisplay = TYPE_TRANSLATIONS[job.type] || job.type;
  const createdDate = new Date(job.createdAt).toLocaleString('pt-BR');
  const updatedDate = new Date(job.updatedAt).toLocaleString('pt-BR');

  const segments = job.result?.segments || [];
  const speakers = job.result?.speakers || [];

  const needsReviewSegments = segments.filter((s) => s.needsReview || (s.confidence && s.confidence < 0.85));

  // Build full plain text report for clipboard copying
  const generatePlainTextReport = (): string => {
    let out = '';
    out += '==================================================\n';
    out += 'TRANSCRITOR JUDICIAL\n';
    out += 'RELATÓRIO DE TRANSCRIÇÃO\n';
    out += '==================================================\n\n';

    out += 'B. DADOS DA SESSÃO\n';
    out += `Título: ${job.title}\n`;
    out += `Tipo: ${typeDisplay}\n`;
    out += `Referência do Processo: ${job.caseReference || 'Não informada'}\n`;
    out += `Arquivo Original: ${job.audioMetadata?.fileName || 'N/A'}\n`;
    out += `Data de Envio: ${createdDate}\n`;
    out += `Data de Conclusão: ${updatedDate}\n`;
    out += `Duração: ${durationFormatted}\n`;
    out += `Idioma: ${job.diarizationConfig.languageCode || 'pt-BR'}\n`;
    out += `Status da Revisão: ${job.status === 'completed' ? 'Concluída' : job.status}\n\n`;

    out += 'C. PARTICIPANTES\n';
    out += '--------------------------------------------------\n';
    speakers.forEach((s) => {
      const confirmed = s.manuallyConfirmed ? 'Sim' : 'Não';
      out += `Falante Técnico: ${s.technicalLabel} | Nome: ${s.displayName || 'Não identificado'} | Função: ${s.role || 'Não informada'} | Confirmado: ${confirmed}\n`;
    });
    out += '\n';

    out += 'D. TRANSCRIÇÃO CRONOLÓGICA\n';
    out += '--------------------------------------------------\n';
    segments.forEach((seg) => {
      const speakerName = seg.displayName || seg.technicalLabel;
      const roleStr = seg.role ? ` — ${seg.role}` : '';
      out += `[${speakerName}${roleStr}] [${formatTimeDisplay(seg.startTime)}]\n`;
      out += `${seg.text}\n\n`;
    });

    if (needsReviewSegments.length > 0) {
      out += 'E. TRECHOS PARA REVISÃO\n';
      out += '--------------------------------------------------\n';
      needsReviewSegments.forEach((nr) => {
        out += `[${formatTimeDisplay(nr.startTime)} - ${formatTimeDisplay(nr.endTime)}] ${nr.displayName}: "${nr.text}"\n`;
      });
      out += '\n';
    }

    out += 'F. OBSERVAÇÃO OBRIGATÓRIA\n';
    out += '--------------------------------------------------\n';
    out +=
      'A transcrição foi produzida automaticamente e pode exigir conferência humana, especialmente em trechos ambíguos, nomes próprios, números, horários e valores.\n\n';

    out += 'G. METADADOS TÉCNICOS\n';
    out += '--------------------------------------------------\n';
    out += `ID da Sessão: ${job.id}\n`;
    out += `Tamanho do Arquivo: ${job.audioMetadata?.fileSizeBytes || 0} bytes\n`;
    out += `Taxa de Amostragem: ${job.audioMetadata?.sampleRateHertz || 16000} Hz\n`;
    out += `Canais de Áudio: ${job.audioMetadata?.channels || 1}\n`;
    out += `Tipo MIME: ${job.audioMetadata?.mimeType || 'N/A'}\n`;

    return out;
  };

  const handleCopy = () => {
    const text = generatePlainTextReport();
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handlePrint = () => {
    window.print();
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
            TRANSCRITOR JUDICIAL
          </div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '2px 0 0', color: '#f8fafc' }}>
            RELATÓRIO DE TRANSCRIÇÃO
          </h2>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={handleCopy}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: copied ? 'rgba(34, 197, 94, 0.2)' : 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: '6px',
              padding: '6px 12px',
              color: copied ? '#4ade80' : '#f8fafc',
              fontSize: '0.8rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? 'Copiado!' : 'Copiar Relatório'}</span>
          </button>

          <button
            onClick={handlePrint}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
              border: 'none',
              borderRadius: '6px',
              padding: '6px 14px',
              color: '#ffffff',
              fontSize: '0.8rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Printer size={14} />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* B. Dados da Sessão */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          B. Dados da Sessão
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
            <span style={{ fontWeight: 600 }}>{job.title}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Tipo de Ato: </span>
            <span style={{ fontWeight: 600 }}>{typeDisplay}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Processo / Referência: </span>
            <span style={{ fontWeight: 600 }}>{job.caseReference || 'Não informada'}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Arquivo: </span>
            <span style={{ fontWeight: 600 }}>{job.audioMetadata?.fileName || 'N/A'}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Data de Envio: </span>
            <span>{createdDate}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Data de Conclusão: </span>
            <span>{updatedDate}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Duração Total: </span>
            <span style={{ fontWeight: 600, color: '#38bdf8' }}>{durationFormatted}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Idioma: </span>
            <span>{job.diarizationConfig.languageCode || 'pt-BR'}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Status da Revisão: </span>
            <span style={{ color: '#4ade80', fontWeight: 600 }}>Pronto para conferência</span>
          </div>
        </div>
      </section>

      {/* C. Participantes */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          C. Participantes
        </h3>
        <div style={{ overflowX: 'auto', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '8px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'rgba(255, 255, 255, 0.05)', color: '#94a3b8' }}>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Falante Técnico</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Nome Identificado</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Função</th>
                <th style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>Confirmado</th>
              </tr>
            </thead>
            <tbody>
              {speakers.map((spk, idx) => (
                <tr
                  key={spk.speakerId}
                  style={{
                    borderBottom: idx < speakers.length - 1 ? '1px solid rgba(255, 255, 255, 0.04)' : 'none',
                    background: idx % 2 === 0 ? 'transparent' : 'rgba(255, 255, 255, 0.015)',
                  }}
                >
                  <td style={{ padding: '10px 14px', fontFamily: 'monospace', color: '#a5b4fc' }}>{spk.technicalLabel}</td>
                  <td style={{ padding: '10px 14px', fontWeight: 500 }}>{spk.displayName || 'Não identificado'}</td>
                  <td style={{ padding: '10px 14px', color: '#cbd5e1' }}>{spk.role || 'Não informada'}</td>
                  <td style={{ padding: '10px 14px' }}>
                    {spk.manuallyConfirmed ? (
                      <span style={{ color: '#4ade80', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <ShieldCheck size={14} /> Sim
                      </span>
                    ) : (
                      <span style={{ color: '#64748b' }}>Automático</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* D. Transcrição Cronológica */}
      <section>
        <h3 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '10px' }}>
          D. Transcrição Cronológica
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {segments.map((seg) => {
            const speakerName = seg.displayName || seg.technicalLabel;
            return (
              <div
                key={seg.id}
                style={{
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid rgba(255, 255, 255, 0.05)',
                  borderRadius: '8px',
                  padding: '12px 16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 600, color: '#38bdf8', fontSize: '0.86rem' }}>
                    {speakerName}
                  </span>
                  {seg.role && (
                    <span style={{ fontSize: '0.74rem', color: '#94a3b8', background: 'rgba(255,255,255,0.06)', padding: '1px 6px', borderRadius: '4px' }}>
                      {seg.role}
                    </span>
                  )}
                  <span style={{ fontFamily: 'monospace', fontSize: '0.76rem', color: '#a5b4fc', marginLeft: 'auto' }}>
                    [{formatTimeDisplay(seg.startTime)}]
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: '1.6', color: '#e2e8f0', whiteSpace: 'pre-wrap' }}>
                  {seg.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* E. Trechos para Revisão */}
      {needsReviewSegments.length > 0 && (
        <section>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#f59e0b', marginBottom: '10px' }}>
            <AlertTriangle size={16} />
            <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0, textTransform: 'uppercase' }}>
              E. Trechos Sugeridos para Conferência
            </h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {needsReviewSegments.map((nr) => (
              <div
                key={nr.id}
                style={{
                  padding: '8px 12px',
                  background: 'rgba(245, 158, 11, 0.08)',
                  border: '1px solid rgba(245, 158, 11, 0.2)',
                  borderRadius: '6px',
                  fontSize: '0.8rem',
                }}
              >
                <span style={{ fontFamily: 'monospace', color: '#f59e0b', fontWeight: 600 }}>
                  [{formatTimeDisplay(nr.startTime)} - {formatTimeDisplay(nr.endTime)}]
                </span>{' '}
                <span style={{ fontWeight: 600 }}>{nr.displayName}:</span> &ldquo;{nr.text}&rdquo;
              </div>
            ))}
          </div>
        </section>
      )}

      {/* F. Observação Obrigatória */}
      <section
        style={{
          background: 'rgba(99, 102, 241, 0.08)',
          borderLeft: '4px solid #6366f1',
          padding: '14px 18px',
          borderRadius: '0 8px 8px 0',
        }}
      >
        <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#818cf8', textTransform: 'uppercase', marginBottom: '4px' }}>
          F. Observação Obrigatória
        </div>
        <p style={{ margin: 0, fontSize: '0.83rem', lineHeight: '1.5', color: '#cbd5e1' }}>
          &ldquo;A transcrição foi produzida automaticamente e pode exigir conferência humana, especialmente em trechos ambíguos, nomes próprios, números, horários e valores.&rdquo;
        </p>
      </section>

      {/* G. Metadados Técnicos (Recolhível) */}
      <section style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '14px' }}>
        <button
          onClick={() => setTechnicalOpen((prev) => !prev)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            fontSize: '0.82rem',
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          {technicalOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          <span>G. Metadados Técnicos e Rastreabilidade</span>
        </button>

        {technicalOpen && (
          <div
            style={{
              marginTop: '12px',
              padding: '12px 16px',
              background: 'rgba(0, 0, 0, 0.3)',
              borderRadius: '8px',
              fontSize: '0.78rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              fontFamily: 'monospace',
              color: '#94a3b8',
            }}
          >
            <div>Identificador Único (ID): <span style={{ color: '#f8fafc' }}>{job.id}</span></div>
            <div>Proprietário (UID): <span style={{ color: '#f8fafc' }}>{job.userId}</span></div>
            <div>Armazenamento Seguro: <span style={{ color: '#38bdf8' }}>{job.audioMetadata?.storageUri || 'N/A'}</span></div>
            <div>Taxa de Amostragem: {job.audioMetadata?.sampleRateHertz || 16000} Hz</div>
            <div>Canais de Áudio: {job.audioMetadata?.channels || 1} canal (Mono otimizado)</div>
            <div>Formato MIME: {job.audioMetadata?.mimeType || 'N/A'}</div>
            <div>Tamanho de Arquivo: {job.audioMetadata?.fileSizeBytes || 0} bytes</div>
            <div>Total de Segmentos: {segments.length} blocos sincronizados</div>
          </div>
        )}
      </section>
    </div>
  );
}
