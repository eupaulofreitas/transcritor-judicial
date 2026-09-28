import { describe, it, expect } from 'vitest';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  buildTranscriptionReportData,
  formatTranscriptOnlyPlainText,
  buildReportFileName,
} from '@/domain/report/transcription-report.dto';
import { generateDocxReport } from '@/infrastructure/reports/docx-report.generator';
import { generatePdfReport } from '@/infrastructure/reports/pdf-report.generator';
import { rankRepresentativeSegments } from '@/app/components/speaker-modal';

describe('Canonical Report Model & Export Generators', () => {
  const sampleJob: TranscriptionJobProps = {
    id: 'job-test-report-01',
    userId: 'user-lawyer-01',
    title: 'Audiência de Instrução e Julgamento - Caso Alpha',
    type: 'hearing',
    caseReference: '1017876-56.2023.8.11.0003',
    context: 'Audiência cível realizada na 2ª Vara Cível de Cuiabá',
    eventDate: '2026-03-15',
    status: 'completed',
    createdAt: new Date('2026-03-15T14:00:00Z'),
    updatedAt: new Date('2026-03-15T14:30:00Z'),
    audioMetadata: {
      storageUri: 'gs://transcritor-adv-paulo-audio/user-lawyer-01/job-test-report-01/audiencia.mp4',
      fileName: 'audiencia.mp4',
      mimeType: 'video/mp4',
      durationSeconds: 185,
      fileSizeBytes: 24500000,
      channels: 2,
      sampleRateHertz: 48000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 1,
      maxSpeakers: 5,
    },
    result: {
      fullText: 'Declaro aberta a presente audiência. Boa tarde a todos os presentes.',
      speakers: [
        {
          speakerId: 'spk:0',
          technicalLabel: 'spk:0',
          displayName: 'Dra. Maria Helena',
          role: 'Magistrado(a)',
          notes: 'Juíza titular',
          manuallyConfirmed: true,
        },
        {
          speakerId: 'spk:1',
          technicalLabel: 'spk:1',
          displayName: 'Dr. João Advogado',
          role: 'Advogado(a)',
          notes: 'Patrono do autor',
          manuallyConfirmed: true,
        },
        {
          speakerId: 'spk:2',
          technicalLabel: 'spk:2',
          displayName: 'spk:2', // Unidentified civil name
          role: undefined,
          manuallyConfirmed: false,
        },
      ],
      segments: [
        {
          id: 'seg-1',
          speakerId: 'spk:0',
          technicalLabel: 'spk:0',
          displayName: 'Dra. Maria Helena',
          role: 'Magistrado(a)',
          startTime: 3.2,
          endTime: 8.5,
          text: 'Declaro aberta a presente audiência de instrução.',
          confidence: 0.98,
        },
        {
          id: 'seg-2',
          speakerId: 'spk:1',
          technicalLabel: 'spk:1',
          displayName: 'Dr. João Advogado',
          role: 'Advogado(a)',
          startTime: 9.1,
          endTime: 16.4,
          text: 'Pela ordem, Excelência, o autor ratifica os termos da petição inicial.',
          confidence: 0.95,
        },
        {
          id: 'seg-3',
          speakerId: 'spk:2',
          technicalLabel: 'spk:2',
          displayName: 'spk:2',
          startTime: 17.0,
          endTime: 21.3,
          text: 'Boa tarde a todos.',
          confidence: 0.90,
          needsReview: true,
        },
      ],
      summary: 'Audiência aberta pela magistrada com ratificação da inicial pelo patrono do autor.',
    },
  };

  it('1. buildTranscriptionReportData maps all metadata, context, process reference, and segments accurately', () => {
    const data = buildTranscriptionReportData(sampleJob);

    expect(data.session.title).toBe('Audiência de Instrução e Julgamento - Caso Alpha');
    expect(data.session.caseReference).toBe('1017876-56.2023.8.11.0003');
    expect(data.session.context).toBe('Audiência cível realizada na 2ª Vara Cível de Cuiabá');
    expect(data.session.eventDate).toBe('2026-03-15');
    expect(data.session.originalFileName).toBe('audiencia.mp4');
    expect(data.session.durationFormatted).toBe('03:05');
    expect(data.session.languageCode).toBe('pt-BR');

    expect(data.participants).toHaveLength(3);
    expect(data.participants[0].displayName).toBe('Dra. Maria Helena');
    expect(data.participants[0].role).toBe('Magistrado(a)');
    // Unidentified speaker displays "Não identificado" in participants table
    expect(data.participants[2].displayName).toBe('Não identificado');

    expect(data.segments).toHaveLength(3);
    expect(data.segments[0].timeRangeFormatted).toBe('00:00:03 – 00:00:08');
    expect(data.segments[0].speakerHeader).toBe('Dra. Maria Helena — Magistrado(a)');

    expect(data.reviewItems).toHaveLength(1);
    expect(data.reviewItems[0].speakerName).toBe('Falante 3');
    expect(data.reviewItems[0].text).toBe('Boa tarde a todos.');

    expect(data.mandatoryNotice).toContain('A transcrição foi produzida automaticamente');
  });

  it('2. formatTranscriptOnlyPlainText generates formatted transcription with exact [HH:MM:SS – HH:MM:SS] timestamps', () => {
    const data = buildTranscriptionReportData(sampleJob);
    const plainText = formatTranscriptOnlyPlainText(data);

    expect(plainText).toContain('[00:00:03 – 00:00:08]');
    expect(plainText).toContain('Dra. Maria Helena — Magistrado(a)');
    expect(plainText).toContain('Declaro aberta a presente audiência de instrução.');

    expect(plainText).toContain('[00:00:09 – 00:00:16]');
    expect(plainText).toContain('Dr. João Advogado — Advogado(a)');

    // Fallback for unidentified speaker
    expect(plainText).toContain('[00:00:17 – 00:00:21]');
    expect(plainText).toContain('Falante 3');
  });

  it('3. buildReportFileName generates sanitized filenames for case reference or title', () => {
    const nameWithProcess = buildReportFileName(sampleJob, 'docx');
    expect(nameWithProcess).toBe('Relatorio_Transcricao_1017876-56.2023.8.11.0003.docx');

    const jobWithoutRef = { ...sampleJob, caseReference: undefined };
    const nameWithTitle = buildReportFileName(jobWithoutRef, 'pdf');
    expect(nameWithTitle).toMatch(/^Relatorio_Transcricao_Audiencia_de_Instrucao/);
    expect(nameWithTitle).toMatch(/\.pdf$/);
  });

  it('4. generateDocxReport produces a valid OOXML/ZIP buffer starting with PK signature', async () => {
    const data = buildTranscriptionReportData(sampleJob);
    const buffer = await generateDocxReport(data);

    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(1000);
    // OOXML/DOCX files are standard PK zip archives (Magic bytes: 0x50, 0x4B, 0x03, 0x04)
    expect(buffer[0]).toBe(0x50); // 'P'
    expect(buffer[1]).toBe(0x4b); // 'K'
    expect(buffer[2]).toBe(0x03);
    expect(buffer[3]).toBe(0x04);
  });

  it('5. generatePdfReport produces a valid PDF buffer starting with %PDF signature', async () => {
    const data = buildTranscriptionReportData(sampleJob);
    const buffer = await generatePdfReport(data);

    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(1000);
    // PDF Magic bytes: "%PDF-"
    const magic = buffer.subarray(0, 5).toString('ascii');
    expect(magic).toBe('%PDF-');
  });

  it('6. buildTranscriptionReportData maps visualEvents and never exposes gs://, bucket or internal paths', async () => {
    const jobWithVisual: TranscriptionJobProps = {
      ...sampleJob,
      result: {
        ...sampleJob.result!,
        visualEvents: [
          {
            startTimeSeconds: 12.0,
            endTimeSeconds: 15.5,
            description: 'Participante levanta documento para a câmera',
            visibleText: 'CONTRATO DE LOCAÇÃO Nº 452',
            needsReview: false,
          },
          {
            startTimeSeconds: 30.0,
            endTimeSeconds: 35.0,
            description: 'Pessoa entra na sala ao fundo',
            needsReview: true,
          },
        ],
      },
    };

    const data = buildTranscriptionReportData(jobWithVisual);
    expect(data.visualEvents).toBeDefined();
    expect(data.visualEvents).toHaveLength(2);
    expect(data.visualEvents![0].description).toBe('Participante levanta documento para a câmera');
    expect(data.visualEvents![0].visibleText).toBe('CONTRATO DE LOCAÇÃO Nº 452');
    expect(data.visualEvents![0].timeRangeFormatted).toBe('00:00:12 – 00:00:15');
    expect(data.visualEvents![1].needsReview).toBe(true);

    // Verify neither data object JSON nor plain text contains gs://
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain('gs://');
    expect(serialized).not.toContain('transcritor-adv-paulo-audio');
    expect(serialized).not.toContain('user-lawyer-01');

    // Generate DOCX and PDF with visualEvents
    const docxBuf = await generateDocxReport(data);
    expect(docxBuf[0]).toBe(0x50); // PK magic
    expect(docxBuf[1]).toBe(0x4b);

    const pdfBuf = await generatePdfReport(data);
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  describe('Representative Segment Selector for Speaker Preview', () => {
    it('ranks segments prioritizing clean, sufficiently long, and chronological segments', () => {
      const segs = [
        {
          id: 's1',
          speakerId: 'spk:0',
          technicalLabel: 'spk:0',
          displayName: 'Dra. Maria',
          startTime: 1.0,
          endTime: 2.0, // 1 sec (too short)
          text: 'Sim.',
          confidence: 0.9,
        },
        {
          id: 's2',
          speakerId: 'spk:0',
          technicalLabel: 'spk:0',
          displayName: 'Dra. Maria',
          startTime: 10.0,
          endTime: 16.0, // 6 sec, clean
          text: 'Vamos ouvir o depoimento da testemunha de defesa.',
          confidence: 0.95,
        },
        {
          id: 's3',
          speakerId: 'spk:0',
          technicalLabel: 'spk:0',
          displayName: 'Dra. Maria',
          startTime: 20.0,
          endTime: 27.0, // 7 sec, but needsReview
          text: 'Qual seu nome completo e profissão?',
          confidence: 0.7,
          needsReview: true,
        },
      ];

      const ranked = rankRepresentativeSegments(segs, 'spk:0');
      expect(ranked).toHaveLength(3);
      // Top choice should be s2: clean, optimal length (3-15s), good text
      expect(ranked[0].id).toBe('s2');
    });
  });
});
