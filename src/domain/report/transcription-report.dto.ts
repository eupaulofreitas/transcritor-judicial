import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  formatTimeDisplay,
  formatTimestampFull,
  isGenericSpeakerName,
  formatDateTimeCuiaba,
} from '@/domain/formatting/time-format';

export {
  formatTimeDisplay,
  formatTimestampFull,
  isGenericSpeakerName,
  formatDateTimeCuiaba,
};

export const LEGAL_DISCLAIMER_NOTICE =
  'A transcrição foi produzida automaticamente e pode exigir conferência humana, especialmente em trechos ambíguos, nomes próprios, números, horários e valores.';

export const TYPE_TRANSLATIONS: Record<string, string> = {
  hearing: 'Audiência',
  deposition: 'Depoimento',
  meeting: 'Reunião',
  interview: 'Entrevista',
  general: 'Geral',
};

export const STATUS_TRANSLATIONS: Record<string, string> = {
  pending: 'Pendente',
  uploading: 'Enviando',
  uploaded: 'Arquivo enviado',
  queued: 'Na fila',
  processing: 'Em processamento',
  completed: 'Concluído',
  failed: 'Falhou',
  cancelled: 'Cancelado',
};

export interface CanonicalParticipant {
  speakerId: string;
  technicalLabel: string;
  displayName: string;
  role?: string;
  notes?: string;
  manuallyConfirmed: boolean;
}

export interface CanonicalSegment {
  id: string;
  speakerId: string;
  technicalLabel: string;
  speakerName: string;
  role?: string;
  speakerHeader: string;
  startTime: number;
  endTime: number;
  timeRangeFormatted: string;
  text: string;
  confidence: number;
  needsReview: boolean;
}

export interface CanonicalReviewItem {
  timeRangeFormatted: string;
  speakerName: string;
  text: string;
  confidence?: number;
}

export interface CanonicalVisualEvent {
  startTimeSeconds: number;
  endTimeSeconds: number;
  timeRangeFormatted: string;
  description: string;
  visibleText?: string;
  needsReview: boolean;
}

export interface TranscriptionReportData {
  title: string;
  subtitle: string;
  session: {
    id: string;
    title: string;
    type: string;
    typeLabel: string;
    caseReference: string | null;
    context: string | null;
    eventDate: string | null;
    originalFileName: string;
    durationSeconds: number;
    durationFormatted: string;
    languageCode: string;
    status: string;
    statusLabel: string;
    createdAtFormatted: string;
    completedAtFormatted: string | null;
  };
  participants: CanonicalParticipant[];
  segments: CanonicalSegment[];
  visualEvents?: CanonicalVisualEvent[];
  reviewItems: CanonicalReviewItem[];
  mandatoryNotice: string;
  technicalMetadata: {
    id: string;
    fileSizeBytes: number;
    fileSizeFormatted: string;
    mimeType: string;
    sampleRateHertz?: number;
    channels?: number;
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function buildTranscriptionReportData(job: TranscriptionJobProps): TranscriptionReportData {
  const durationSecs = job.audioMetadata?.durationSeconds ?? 0;
  const createdDate = formatDateTimeCuiaba(job.createdAt);
  const completedDate =
    job.status === 'completed'
      ? (job.completedAt ? formatDateTimeCuiaba(job.completedAt) : 'Não registrado')
      : null;

  const rawSpeakers = job.result?.speakers || [];
  const rawSegments = job.result?.segments || [];

  // Map participants: Section B of the report
  // RULE: speakerId technical label is NEVER used as civil name. If empty or technical, displayName is 'Não identificado'.
  const participants: CanonicalParticipant[] = rawSpeakers.map((spk) => {
    const hasRealName =
      spk.displayName &&
      !isGenericSpeakerName(spk.displayName, spk.technicalLabel, spk.speakerId);

    return {
      speakerId: spk.speakerId,
      technicalLabel: spk.technicalLabel || spk.speakerId,
      displayName: hasRealName ? spk.displayName!.trim() : 'Não identificado',
      role: spk.role?.trim() || undefined,
      notes: spk.notes?.trim() || undefined,
      manuallyConfirmed: Boolean(spk.manuallyConfirmed),
    };
  });

  // Map participant dictionary for quick segment lookup
  const participantMap = new Map<string, CanonicalParticipant>();
  for (const p of participants) {
    participantMap.set(p.speakerId, p);
    participantMap.set(p.technicalLabel, p);
  }

  // Map chronological segments
  const segments: CanonicalSegment[] = rawSegments.map((seg) => {
    const spkIndex = rawSpeakers.findIndex(
      (s) => s.speakerId === seg.speakerId || s.technicalLabel === seg.speakerId
    );
    const part = participantMap.get(seg.speakerId) || participantMap.get(seg.technicalLabel);
    const hasRealName = part
      ? part.displayName !== 'Não identificado'
      : Boolean(
          seg.displayName &&
            !isGenericSpeakerName(seg.displayName, seg.technicalLabel, seg.speakerId)
        );

    const fallbackLabel =
      spkIndex >= 0 ? `Falante ${spkIndex + 1}` : seg.technicalLabel || seg.speakerId;
    const speakerName = hasRealName
      ? (part ? part.displayName : seg.displayName!.trim())
      : fallbackLabel;
    const role = part?.role || seg.role;
    const speakerHeader = role ? `${speakerName} — ${role}` : speakerName;
    const timeRangeFormatted = `${formatTimestampFull(seg.startTime)} – ${formatTimestampFull(seg.endTime)}`;

    return {
      id: seg.id,
      speakerId: seg.speakerId,
      technicalLabel: seg.technicalLabel || seg.speakerId,
      speakerName,
      role,
      speakerHeader,
      startTime: seg.startTime,
      endTime: seg.endTime,
      timeRangeFormatted,
      text: seg.text,
      confidence: seg.confidence ?? 1.0,
      needsReview: Boolean(seg.needsReview || (seg.confidence && seg.confidence < 0.85)),
    };
  });

  // Review items
  const reviewItems: CanonicalReviewItem[] = segments
    .filter((s) => s.needsReview)
    .map((s) => ({
      timeRangeFormatted: s.timeRangeFormatted,
      speakerName: s.speakerName,
      text: s.text,
      confidence: s.confidence,
    }));

  // Visual Events: Section D of report
  const visualEvents: CanonicalVisualEvent[] = (job.result?.visualEvents || []).map((ve) => ({
    startTimeSeconds: ve.startTimeSeconds,
    endTimeSeconds: ve.endTimeSeconds,
    timeRangeFormatted: `${formatTimestampFull(ve.startTimeSeconds)} – ${formatTimestampFull(ve.endTimeSeconds)}`,
    description: ve.description,
    visibleText: ve.visibleText,
    needsReview: Boolean(ve.needsReview),
  }));

  const fileBytes = job.audioMetadata?.fileSizeBytes ?? 0;

  return {
    title: 'TRANSCRITOR JUDICIAL',
    subtitle: 'RELATÓRIO DE TRANSCRIÇÃO',
    session: {
      id: job.id,
      title: job.title,
      type: job.type,
      typeLabel: TYPE_TRANSLATIONS[job.type] || job.type,
      caseReference: job.caseReference || null,
      context: job.context || null,
      eventDate: job.eventDate || null,
      originalFileName: job.audioMetadata?.fileName || 'N/A',
      durationSeconds: durationSecs,
      durationFormatted: formatTimeDisplay(durationSecs),
      languageCode: job.diarizationConfig?.languageCode || 'pt-BR',
      status: job.status,
      statusLabel: STATUS_TRANSLATIONS[job.status] || job.status,
      createdAtFormatted: createdDate,
      completedAtFormatted: completedDate,
    },
    participants,
    segments,
    visualEvents,
    reviewItems,
    mandatoryNotice: LEGAL_DISCLAIMER_NOTICE,
    technicalMetadata: {
      id: job.id,
      fileSizeBytes: fileBytes,
      fileSizeFormatted: formatBytes(fileBytes),
      mimeType: job.audioMetadata?.mimeType || 'audio/mpeg',
      sampleRateHertz: job.audioMetadata?.sampleRateHertz,
      channels: job.audioMetadata?.channels,
    },
  };
}

/**
 * Produces plain text of the transcript only, with timestamps and speaker roles,
 * formatted strictly according to Section 3 and 12 requirements.
 */
export function formatTranscriptOnlyPlainText(data: TranscriptionReportData): string {
  return data.segments
    .map((seg) => `[${seg.timeRangeFormatted}]\n${seg.speakerHeader}\n${seg.text}`)
    .join('\n\n');
}

/**
 * Produces full canonical plain text report (Sections A through G).
 */
export function formatReportPlainText(data: TranscriptionReportData): string {
  const parts: string[] = [];

  parts.push('==================================================');
  parts.push(data.title);
  parts.push(data.subtitle);
  parts.push('==================================================\n');

  parts.push('A. DADOS DO ATO');
  parts.push('--------------------------------------------------');
  parts.push(`Título: ${data.session.title}`);
  parts.push(`Tipo: ${data.session.typeLabel}`);
  if (data.session.caseReference) {
    parts.push(`Processo / Referência: ${data.session.caseReference}`);
  }
  if (data.session.context) {
    parts.push(`Contexto: ${data.session.context}`);
  }
  if (data.session.eventDate) {
    parts.push(`Data do Evento / Audiência: ${data.session.eventDate}`);
  }
  parts.push(`Arquivo Original: ${data.session.originalFileName}`);
  parts.push(`Duração: ${data.session.durationFormatted}`);
  parts.push(`Idioma: ${data.session.languageCode}`);
  parts.push(`Data de Envio: ${data.session.createdAtFormatted}`);
  if (data.session.completedAtFormatted) {
    parts.push(`Data de Conclusão: ${data.session.completedAtFormatted}`);
  }
  parts.push(`Status: ${data.session.statusLabel}\n`);

  parts.push('B. PARTICIPANTES');
  parts.push('--------------------------------------------------');
  if (data.participants.length > 0) {
    for (const p of data.participants) {
      const roleStr = p.role ? ` | Função: ${p.role}` : '';
      const notesStr = p.notes ? ` | Notas: ${p.notes}` : '';
      const confStr = p.manuallyConfirmed ? ' (Confirmado manualmente)' : '';
      parts.push(`• [${p.technicalLabel}] ${p.displayName}${roleStr}${notesStr}${confStr}`);
    }
  } else {
    parts.push('Nenhum participante registrado.');
  }
  parts.push('');

  parts.push('C. TRANSCRIÇÃO CRONOLÓGICA');
  parts.push('--------------------------------------------------');
  if (data.segments.length > 0) {
    for (const seg of data.segments) {
      parts.push(`[${seg.timeRangeFormatted}]`);
      parts.push(seg.speakerHeader);
      parts.push(`${seg.text}\n`);
    }
  } else {
    parts.push('Nenhuma fala transcrita disponível.\n');
  }

  parts.push('D. DESCRIÇÃO VISUAL DA GRAVAÇÃO');
  parts.push('--------------------------------------------------');
  if (data.visualEvents && data.visualEvents.length > 0) {
    for (const ve of data.visualEvents) {
      const reviewBadge = ve.needsReview ? ' [Requer Revisão]' : '';
      const textLine = ve.visibleText ? `\n  Texto na tela: "${ve.visibleText}"` : '';
      parts.push(`[${ve.timeRangeFormatted}] ${ve.description}${reviewBadge}${textLine}`);
    }
  } else {
    parts.push('Nenhuma descrição visual registrada ou solicitada para esta gravação.');
  }
  parts.push('');

  parts.push('E. TRECHOS PARA REVISÃO');
  parts.push('--------------------------------------------------');
  if (data.reviewItems.length > 0) {
    for (const r of data.reviewItems) {
      parts.push(`[${r.timeRangeFormatted}] ${r.speakerName}: "${r.text}"`);
    }
  } else {
    parts.push('Nenhum trecho marcado para revisão.');
  }
  parts.push('');

  parts.push('F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA');
  parts.push('--------------------------------------------------');
  parts.push(data.mandatoryNotice);
  parts.push('');

  parts.push('G. METADADOS TÉCNICOS');
  parts.push('--------------------------------------------------');
  parts.push(`ID da Sessão: ${data.technicalMetadata.id}`);
  parts.push(`Tamanho do Arquivo: ${data.technicalMetadata.fileSizeFormatted}`);
  parts.push(`Tipo MIME: ${data.technicalMetadata.mimeType}`);
  if (data.technicalMetadata.sampleRateHertz) {
    parts.push(`Taxa de Amostragem: ${data.technicalMetadata.sampleRateHertz} Hz`);
  }
  if (data.technicalMetadata.channels) {
    parts.push(`Canais: ${data.technicalMetadata.channels}`);
  }

  return parts.join('\n');
}

/**
 * Sanitizes filename for downloads (e.g. Relatorio_Transcricao_1017876-56.2023.8.11.0003.docx).
 */
export function buildReportFileName(job: { caseReference?: string | null; title: string }, extension: 'docx' | 'pdf'): string {
  const base = job.caseReference && job.caseReference.trim()
    ? job.caseReference.trim()
    : job.title.trim();

  // Sanitize: remove characters not allowed in filenames
  const safeBase = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove accents
    .replace(/[^a-zA-Z0-9._-]/g, '_') // replace spaces and special chars
    .replace(/_+/g, '_')
    .substring(0, 80);

  return `Relatorio_Transcricao_${safeBase}.${extension}`;
}
