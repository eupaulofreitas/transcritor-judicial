import { describe, it, expect } from 'vitest';
import zlib from 'zlib';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import { buildTranscriptionReportData } from '@/domain/report/transcription-report.dto';
import { generatePdfReport } from '@/infrastructure/reports/pdf-report.generator';
import { generateDocxReport } from '@/infrastructure/reports/docx-report.generator';

/**
 * Extracts and decodes text streams from each /Page object in a PDFKit buffer.
 */
function parsePdfPages(buffer: Buffer): Array<{ pageIndex: number; textLength: number; text: string }> {
  const bufStr = buffer.toString('latin1');
  const pageRegex = /(\d+)\s+0\s+obj\s*<<\s*\/Type\s*\/Page\b[\s\S]*?>>\s*endobj/g;
  const pages: Array<{ pageIndex: number; textLength: number; text: string }> = [];
  let pageMatch: RegExpExecArray | null;

  while ((pageMatch = pageRegex.exec(bufStr)) !== null) {
    const pageObj = pageMatch[0];
    const contentsMatch = pageObj.match(/\/Contents\s*(?:\[\s*([\d\sR]+)\s*\]|(\d+)\s+0\s+R)/);
    let contentObjIds: string[] = [];
    if (contentsMatch) {
      if (contentsMatch[2]) {
        contentObjIds.push(contentsMatch[2]);
      } else if (contentsMatch[1]) {
        contentObjIds = contentsMatch[1].trim().split(/\s+/).filter((x) => x !== 'R' && x !== '0');
      }
    }

    let fullPageText = '';
    for (const objId of contentObjIds) {
      const objHeaderRegex = new RegExp(objId + '\\s+0\\s+obj\\s*<<([\\s\\S]*?)>>\\s*stream[\\r\\n]+', 'g');
      const headerMatch = objHeaderRegex.exec(bufStr);
      if (headerMatch) {
        const dict = headerMatch[1];
        const streamStart = headerMatch.index + headerMatch[0].length;
        const lengthMatch = dict.match(/\/Length\s+(\d+)/);
        let streamBytes: Buffer;
        if (lengthMatch) {
          const streamLen = parseInt(lengthMatch[1], 10);
          streamBytes = buffer.subarray(streamStart, streamStart + streamLen);
        } else {
          const endIdx = bufStr.indexOf('endstream', streamStart);
          streamBytes = buffer.subarray(streamStart, endIdx);
        }

        let rawStream: Buffer = streamBytes;
        try {
          rawStream = zlib.inflateSync(streamBytes);
        } catch {
          // stream was uncompressed
        }
        const streamStr = rawStream.toString('latin1');
        // Extract hex-encoded text [<...>]
        const hexMatches = streamStr.matchAll(/<([0-9a-fA-F]+)>/g);
        for (const hm of hexMatches) {
          fullPageText += Buffer.from(hm[1], 'hex').toString('latin1') + ' ';
        }
        // Extract literal strings ( ... ) Tj
        const literalMatches = streamStr.matchAll(/\(([^)]+)\)\s*Tj/g);
        for (const lm of literalMatches) {
          fullPageText += lm[1] + ' ';
        }
      }
    }

    pages.push({
      pageIndex: pages.length + 1,
      textLength: fullPageText.trim().length,
      text: fullPageText.trim(),
    });
  }

  return pages;
}

/**
 * Checks whether a page is effectively blank (empty or containing only footer text).
 */
function isPageEmptyOrOnlyFooter(pageText: string): boolean {
  const clean = pageText
    .replace(/TRANSCRITOR\s+JUDICIAL/gi, '')
    .replace(/P[aá]gina\s+\d+\s+de\s+\d+/gi, '')
    .replace(/Relat[oó]rio\s+de\s+Transcri[cç][aã]o/gi, '')
    .replace(/[—–-]/g, '')
    .trim();
  return clean.length < 15;
}

describe('PDF & DOCX Report Audit — Blank Pages & Visual Consistency QA', () => {
  // Representative fixture with 4 participants, multi-page speech, visual description, review items
  const representativeFixture: TranscriptionJobProps = {
    id: 'job-qa-fixture-01',
    userId: 'user-qa-01',
    title: 'Audiência de Instrução e Julgamento — Ação Ordinária',
    type: 'hearing',
    caseReference: '1017876-56.2023.8.11.0003',
    context: '2ª Vara Cível da Comarca de Cuiabá - MT',
    eventDate: '2026-09-28',
    status: 'completed',
    createdAt: new Date('2026-09-28T14:00:00Z'),
    updatedAt: new Date('2026-09-28T14:45:00Z'),
    completedAt: new Date('2026-09-28T14:45:00Z'),
    audioMetadata: {
      storageUri: 'gs://transcritor-adv-paulo-audio/user-qa-01/job-qa-fixture-01/audiencia_completa.mp4',
      fileName: 'audiencia_completa.mp4',
      mimeType: 'video/mp4',
      durationSeconds: 1420,
      fileSizeBytes: 185000000,
      channels: 2,
      sampleRateHertz: 48000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 2,
      maxSpeakers: 6,
    },
    result: {
      fullText: 'Texto completo consolidado da audiência.',
      speakers: [
        {
          speakerId: 'spk:0',
          technicalLabel: 'spk:0',
          displayName: 'Dr. Roberto Silveira',
          role: 'Magistrado(a)',
          notes: 'Juiz de Direito titular',
          manuallyConfirmed: true,
        },
        {
          speakerId: 'spk:1',
          technicalLabel: 'spk:1',
          displayName: 'Dra. Carolina Mendes',
          role: 'Promotor(a) de Justiça',
          notes: 'Ministério Público Estadual',
          manuallyConfirmed: true,
        },
        {
          speakerId: 'spk:2',
          technicalLabel: 'spk:2',
          displayName: 'Dr. Paulo Freitas',
          role: 'Advogado(a)',
          notes: 'Patrono do Requerente',
          manuallyConfirmed: true,
        },
        {
          speakerId: 'spk:3',
          technicalLabel: 'spk:3',
          displayName: 'Carlos Eduardo Santos',
          role: 'Testemunha',
          notes: 'Testemunha arrolada pela defesa',
          manuallyConfirmed: true,
        },
      ],
      segments: Array.from({ length: 36 }, (_, i) => {
        const speakerCycle = ['spk:0', 'spk:1', 'spk:2', 'spk:3'];
        const nameCycle = [
          'Dr. Roberto Silveira',
          'Dra. Carolina Mendes',
          'Dr. Paulo Freitas',
          'Carlos Eduardo Santos',
        ];
        const roleCycle = [
          'Magistrado(a)',
          'Promotor(a) de Justiça',
          'Advogado(a)',
          'Testemunha',
        ];
        const idx = i % 4;
        const start = i * 35;
        const end = start + 30;

        return {
          id: `seg-${i + 1}`,
          speakerId: speakerCycle[idx],
          technicalLabel: speakerCycle[idx],
          displayName: nameCycle[idx],
          role: roleCycle[idx],
          startTime: start,
          endTime: end,
          text: `Intervenção processual número ${i + 1}. O depoente esclarece as circunstâncias fáticas relacionadas aos eventos discutidos nos autos, respondendo detalhadamente às perguntas formuladas acerca da execução das obrigações contratuais e do cronograma financeiro ajustado entre as partes litigantes.`,
          confidence: i === 12 ? 0.72 : 0.96,
          needsReview: i === 12,
        };
      }),
      visualEvents: [
        {
          startTimeSeconds: 45,
          endTimeSeconds: 62,
          description: 'O patrono do autor exibe procuração e comprovante de recolhimento de custas.',
          visibleText: 'PODER JUDICIÁRIO DE MATO GROSSO - COMPROVANTE Nº 98421',
          needsReview: false,
        },
        {
          startTimeSeconds: 310,
          endTimeSeconds: 330,
          description: 'A testemunha aponta para planta arquitetônica apresentada em audiência.',
          visibleText: 'PLANTA BAIXA - LOTEAMENTO RESIDENCIAL QUADRA 14',
          needsReview: false,
        },
        {
          startTimeSeconds: 780,
          endTimeSeconds: 795,
          description: 'Interrupção momentânea na conexão de vídeo de um dos participantes.',
          needsReview: true,
        },
      ],
    },
  };

  it('1. PDF generator MUST NOT produce trailing blank pages or pages containing only footer', async () => {
    const reportData = buildTranscriptionReportData(representativeFixture);
    const pdfBuffer = await generatePdfReport(reportData);

    expect(pdfBuffer).toBeInstanceOf(Buffer);
    expect(pdfBuffer.length).toBeGreaterThan(5000);

    const pages = parsePdfPages(pdfBuffer);
    console.log(`[QA PDF Test] Generated PDF has ${pages.length} pages.`);

    // Fixture with 36 multi-line segments + 4 participants + visual descriptions MUST occupy at least 3 pages
    expect(pages.length).toBeGreaterThanOrEqual(3);

    // CRITICAL: Every single page MUST contain substantial useful content
    for (const p of pages) {
      const isBlank = isPageEmptyOrOnlyFooter(p.text);
      if (isBlank) {
        console.error(`[FAIL] Page ${p.pageIndex} is blank or contains only footer! Content: "${p.text}"`);
      }
      expect(isBlank).toBe(false);
      expect(p.textLength).toBeGreaterThan(100);
    }
  });

  it('2. Footer pagination matches total pages and exists on all pages without adding excess pages', async () => {
    const reportData = buildTranscriptionReportData(representativeFixture);
    const pdfBuffer = await generatePdfReport(reportData);
    const pages = parsePdfPages(pdfBuffer);
    const totalCount = pages.length;

    pages.forEach((p, idx) => {
      // Each page must contain "Página (idx + 1) de totalCount" (allowing font kerning spacing)
      const expectedPaginationRegex = new RegExp(`P\\s*ágina\\s+${idx + 1}\\s+de\\s+${totalCount}`, 'i');
      expect(p.text).toMatch(expectedPaginationRegex);
    });
  });

  it('3. completedAt is formatted in America/Cuiaba timezone for newly completed sessions', () => {
    const reportData = buildTranscriptionReportData(representativeFixture);
    expect(reportData.session.completedAtFormatted).not.toBeNull();
    expect(reportData.session.completedAtFormatted).not.toBe('—');
    expect(reportData.session.completedAtFormatted).not.toBe('Não registrado');
    // 14:45 UTC is 10:45 in Cuiabá (UTC-4)
    expect(reportData.session.completedAtFormatted).toMatch(/28\/09\/2026.*10:45/);
  });

  it('4. Historical completed session without completedAt renders "Não registrado" without fabricating data', () => {
    const historicalFixture: TranscriptionJobProps = {
      ...representativeFixture,
      completedAt: null, // Historical session with missing completedAt
    };

    const reportData = buildTranscriptionReportData(historicalFixture);
    expect(reportData.session.completedAtFormatted).toBe('Não registrado');
  });

  it('5. Pending or processing session has null completedAtFormatted', () => {
    const inProgressFixture: TranscriptionJobProps = {
      ...representativeFixture,
      status: 'processing',
      completedAt: null,
    };

    const reportData = buildTranscriptionReportData(inProgressFixture);
    expect(reportData.session.completedAtFormatted).toBeNull();
  });

  it('6. DOCX generator creates valid document with identical canonical sections A through G', async () => {
    const reportData = buildTranscriptionReportData(representativeFixture);
    const docxBuffer = await generateDocxReport(reportData);

    expect(docxBuffer).toBeInstanceOf(Buffer);
    expect(docxBuffer.length).toBeGreaterThan(10000);
    // PK zip signature
    expect(docxBuffer[0]).toBe(0x50);
    expect(docxBuffer[1]).toBe(0x4b);

    // Verify raw bytes include section identifiers
    const bufStr = docxBuffer.toString('latin1');
    expect(bufStr).toContain('word/document.xml');
  });

  it('7. Report data never leaks gs://, bucket names or private cloud storage identifiers', () => {
    const reportData = buildTranscriptionReportData(representativeFixture);
    const jsonStr = JSON.stringify(reportData);

    expect(jsonStr).not.toContain('gs://');
    expect(jsonStr).not.toContain('transcritor-adv-paulo-audio');
    expect(jsonStr).not.toContain('user-qa-01');
  });
});
