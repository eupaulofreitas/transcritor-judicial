import PDFDocument from 'pdfkit';
import { TranscriptionReportData } from '@/domain/report/transcription-report.dto';

// Nexo Jurídico Canonical Palette Accents for Legal Reports (on White Background)
const COLOR_PRIMARY = '#1B514D'; // Deep forest teal (Nexo primary)
const COLOR_ACCENT = '#2D7069'; // Secondary teal
const COLOR_GOLD = '#8B7248'; // Muted gold / amber for review / highlights
const COLOR_TEXT = '#1A292C'; // Ink text
const COLOR_MUTED = '#667673'; // Slate muted text
const COLOR_BORDER = '#DCE2DB'; // Clean border
const COLOR_DIVIDER = '#E1E5E0'; // Light table divider
const COLOR_TABLE_HEAD = '#EFF3F1'; // Very subtle table header tint
const COLOR_CALLOUT_BG = '#F5F6F4'; // Subtle legal notice background

export function generatePdfReport(data: TranscriptionReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 48, bottom: 52, left: 50, right: 50 },
        bufferPages: true,
        info: {
          Title: data.session.title,
          Author: 'Transcritor Judicial',
          Subject: 'Relatório Oficial de Transcrição',
          Creator: 'Transcritor Judicial — Google Cloud & Gemini',
        },
        autoFirstPage: true,
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const LEFT = doc.page.margins.left;

      // Helper: draw horizontal separator line
      const drawSeparator = (color = COLOR_DIVIDER, lineWidth = 0.5) => {
        doc.strokeColor(color).lineWidth(lineWidth)
          .moveTo(LEFT, doc.y + 2)
          .lineTo(LEFT + pageWidth, doc.y + 2)
          .stroke();
        doc.moveDown(0.45);
      };

      // Helper: check if near page bottom and add page if needed
      const checkPage = (minSpace = 75) => {
        if (doc.y > doc.page.height - doc.page.margins.bottom - minSpace) {
          doc.addPage();
        }
      };

      // Helper: draw section header
      const sectionHeader = (text: string, color = COLOR_PRIMARY) => {
        checkPage(90);
        doc.moveDown(0.5);
        doc.fontSize(10.5).font('Helvetica-Bold').fillColor(color).text(text);
        drawSeparator();
      };

      // ── HEADER DISCRETO & OFICIAL ───────────────────────────────────────
      doc.fontSize(9.5).font('Helvetica-Bold').fillColor(COLOR_PRIMARY)
        .text('TRANSCRITOR JUDICIAL', { align: 'center', characterSpacing: 1.2 });
      doc.moveDown(0.2);
      doc.fontSize(13.5).font('Helvetica-Bold').fillColor(COLOR_TEXT)
        .text('Relatório de Transcrição', { align: 'center' });

      if (data.session.caseReference) {
        doc.moveDown(0.25);
        doc.fontSize(9.5).font('Helvetica-Bold').fillColor(COLOR_PRIMARY)
          .text(`Processo: ${data.session.caseReference}`, { align: 'center' });
      }
      doc.moveDown(0.4);

      // Linha fina na cor primary do Nexo
      doc.strokeColor(COLOR_PRIMARY).lineWidth(1.2)
        .moveTo(LEFT, doc.y)
        .lineTo(LEFT + pageWidth, doc.y)
        .stroke();
      doc.moveDown(0.6);

      // ── A. DADOS DO ATO ─────────────────────────────────────────────────
      sectionHeader('A. DADOS DO ATO');

      const sessionItems: Array<[string, string]> = [];
      if (data.session.caseReference) {
        sessionItems.push(['Processo / Referência', data.session.caseReference]);
      }
      sessionItems.push(
        ['Título da Sessão', data.session.title],
        ['Tipo do Ato', data.session.typeLabel]
      );
      if (data.session.eventDate) {
        sessionItems.push(['Data da Audiência / Evento', data.session.eventDate]);
      }
      sessionItems.push(
        ['Duração Real', data.session.durationFormatted],
        ['Idioma', data.session.languageCode],
        ['Arquivo Original', data.session.originalFileName],
        ['Data / Hora de Envio', data.session.createdAtFormatted],
        ['Data / Hora de Conclusão', data.session.completedAtFormatted || 'Não registrado'],
        ['Status da Transcrição', data.session.statusLabel]
      );
      if (data.session.context) {
        sessionItems.push(['Contexto da Gravação', data.session.context]);
      }

      doc.fontSize(8.5);
      for (const [lbl, val] of sessionItems) {
        checkPage(24);
        const startY = doc.y;
        doc.font('Helvetica').fillColor(COLOR_MUTED).text(lbl, LEFT, startY, { width: 140, continued: false });
        const labelH = doc.heightOfString(lbl, { width: 140 });

        const isHighlight = lbl === 'Processo / Referência' || lbl === 'Status da Transcrição';
        doc.font(isHighlight ? 'Helvetica-Bold' : 'Helvetica')
          .fillColor(isHighlight ? COLOR_PRIMARY : COLOR_TEXT)
          .text(val, LEFT + 145, startY, { width: pageWidth - 145 });
        const valH = doc.heightOfString(val, { width: pageWidth - 145 });

        doc.y = startY + Math.max(labelH, valH) + 3;
      }
      doc.moveDown(0.5);

      // ── B. PARTICIPANTES ─────────────────────────────────────────────────
      sectionHeader('B. PARTICIPANTES');

      if (data.participants.length > 0) {
        const colLabel = LEFT;
        const colName = LEFT + 90;
        const colRole = LEFT + 260;
        const colNotes = LEFT + 380;
        const rowH = 18;

        // Table header with subtle background tint
        checkPage(40);
        const headY = doc.y;
        doc.rect(LEFT, headY, pageWidth, rowH).fill(COLOR_TABLE_HEAD);

        doc.fontSize(8).font('Helvetica-Bold').fillColor(COLOR_TEXT);
        doc.text('Falante', colLabel + 4, headY + 5, { width: 84 });
        doc.text('Nome Identificado', colName, headY + 5, { width: 165 });
        doc.text('Função', colRole, headY + 5, { width: 115 });
        doc.text('Observações', colNotes, headY + 5, { width: pageWidth - (colNotes - LEFT) - 4 });

        doc.y = headY + rowH;
        doc.strokeColor(COLOR_BORDER).lineWidth(0.5)
          .moveTo(LEFT, doc.y).lineTo(LEFT + pageWidth, doc.y).stroke();
        doc.moveDown(0.25);

        doc.fontSize(8.5);
        for (const p of data.participants) {
          checkPage(28);
          const rowY = doc.y;

          doc.font('Courier-Bold').fillColor(COLOR_ACCENT)
            .text(p.technicalLabel, colLabel + 4, rowY, { width: 82 });
          const labelH = doc.heightOfString(p.technicalLabel, { width: 82 });

          const isUnidentified = p.displayName === 'Não identificado';
          doc.font(isUnidentified ? 'Helvetica-Oblique' : 'Helvetica-Bold')
            .fillColor(isUnidentified ? COLOR_MUTED : COLOR_TEXT)
            .text(p.displayName, colName, rowY, { width: 165 });
          const nameH = doc.heightOfString(p.displayName, { width: 165 });

          doc.font('Helvetica').fillColor(COLOR_TEXT)
            .text(p.role || '—', colRole, rowY, { width: 115 });
          const roleH = doc.heightOfString(p.role || '—', { width: 115 });

          doc.font('Helvetica').fillColor(COLOR_MUTED)
            .text(p.notes || '—', colNotes, rowY, { width: pageWidth - (colNotes - LEFT) - 4 });
          const notesH = doc.heightOfString(p.notes || '—', { width: pageWidth - (colNotes - LEFT) - 4 });

          doc.y = rowY + Math.max(labelH, nameH, roleH, notesH) + 4;
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor(COLOR_MUTED).text('Nenhum participante identificado.');
      }
      doc.moveDown(0.5);

      // ── C. TRANSCRIÇÃO CRONOLÓGICA ───────────────────────────────────────
      sectionHeader('C. TRANSCRIÇÃO CRONOLÓGICA');

      if (data.segments.length > 0) {
        for (const seg of data.segments) {
          checkPage(50);
          doc.fontSize(8.5);

          // Timestamp + Speaker Header
          doc.font('Courier-Bold').fillColor(COLOR_PRIMARY)
            .text(`[${seg.timeRangeFormatted}] `, LEFT, doc.y, { continued: true });
          doc.font('Helvetica-Bold').fillColor(COLOR_TEXT)
            .text(seg.speakerName, { continued: Boolean(seg.role) });

          if (seg.role) {
            doc.font('Helvetica').fillColor(COLOR_MUTED).text(` — ${seg.role}`);
          } else {
            doc.text('');
          }
          doc.moveDown(0.12);

          // Speech text (clean document flow, comfortable line-height)
          doc.font('Helvetica').fillColor(COLOR_TEXT).text(seg.text, {
            indent: 12,
            align: 'justify',
            lineGap: 1.35,
          });
          doc.moveDown(0.4);
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor(COLOR_MUTED).text('Nenhuma transcrição disponível.');
      }
      doc.moveDown(0.5);

      // ── D. DESCRIÇÃO VISUAL DA GRAVAÇÃO ──────────────────────────────────
      sectionHeader('D. DESCRIÇÃO VISUAL DA GRAVAÇÃO');

      if (data.visualEvents && data.visualEvents.length > 0) {
        for (const ve of data.visualEvents) {
          checkPage(45);
          doc.fontSize(8.5);

          doc.font('Courier-Bold').fillColor(COLOR_PRIMARY)
            .text(`[${ve.timeRangeFormatted}] `, LEFT, doc.y, { continued: true });

          if (ve.needsReview) {
            doc.font('Helvetica-Bold').fillColor(COLOR_GOLD).text('  [Requer Revisão]', { continued: true });
          }
          doc.font('Helvetica').fillColor(COLOR_TEXT).text(`  ${ve.description}`);

          if (ve.visibleText) {
            doc.moveDown(0.1);
            const quoteY = doc.y;
            // Draw subtle accent bar on the left
            doc.strokeColor(COLOR_ACCENT).lineWidth(1.5)
              .moveTo(LEFT + 12, quoteY)
              .lineTo(LEFT + 12, quoteY + 12)
              .stroke();

            doc.font('Helvetica-Oblique').fillColor(COLOR_ACCENT)
              .text(`Texto legível na tela: "${ve.visibleText}"`, LEFT + 20, quoteY);
          }
          doc.moveDown(0.35);
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor(COLOR_MUTED)
          .text('Nenhuma descrição visual registrada ou solicitada para esta gravação.');
      }
      doc.moveDown(0.5);

      // ── E. TRECHOS PARA REVISÃO HUMANA ─────────────────────────────────
      sectionHeader('E. TRECHOS PARA REVISÃO HUMANA', COLOR_GOLD);

      if (data.reviewItems.length > 0) {
        for (const r of data.reviewItems) {
          checkPage(35);
          doc.fontSize(8.5);
          doc.font('Helvetica-Bold').fillColor(COLOR_GOLD)
            .text(`• [${r.timeRangeFormatted}] ${r.speakerName}: `, LEFT, doc.y, { continued: true });
          doc.font('Helvetica-Oblique').fillColor(COLOR_TEXT)
            .text(`"${r.text}"`);
          doc.moveDown(0.2);
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor(COLOR_MUTED)
          .text('Nenhum trecho marcado para revisão.');
      }
      doc.moveDown(0.5);

      // ── F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA ──────────────────────
      checkPage(60);
      doc.moveDown(0.2);
      doc.fontSize(9.5).font('Helvetica-Bold').fillColor(COLOR_TEXT)
        .text('F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA');
      doc.moveDown(0.25);

      const noticeText = data.mandatoryNotice;
      const noticeBoxY = doc.y;
      const textH = doc.heightOfString(noticeText, { width: pageWidth - 24 });
      const boxH = textH + 14;

      // Discrete callout (Nexo surface with subtle border and left primary bar)
      doc.roundedRect(LEFT, noticeBoxY, pageWidth, boxH, 3)
        .fillAndStroke(COLOR_CALLOUT_BG, COLOR_BORDER);

      doc.strokeColor(COLOR_PRIMARY).lineWidth(2.5)
        .moveTo(LEFT, noticeBoxY)
        .lineTo(LEFT, noticeBoxY + boxH)
        .stroke();

      doc.font('Helvetica-Oblique').fontSize(8).fillColor(COLOR_MUTED).text(
        noticeText,
        LEFT + 12,
        noticeBoxY + 7,
        { width: pageWidth - 24, align: 'justify' }
      );
      doc.y = noticeBoxY + boxH + 8;
      doc.moveDown(0.3);

      // ── G. METADADOS TÉCNICOS (sem gs://, sem UID, sem bucket) ──────────
      checkPage(35);
      doc.fontSize(9).font('Helvetica-Bold').fillColor(COLOR_MUTED).text('G. METADADOS TÉCNICOS');
      drawSeparator(COLOR_DIVIDER, 0.4);

      doc.fontSize(7.5).font('Helvetica').fillColor(COLOR_MUTED);
      doc.text(`ID da Sessão: ${data.technicalMetadata.id}`);
      doc.text(
        `Tamanho: ${data.technicalMetadata.fileSizeFormatted}  |  MIME: ${data.technicalMetadata.mimeType}${
          data.technicalMetadata.sampleRateHertz ? `  |  Taxa: ${data.technicalMetadata.sampleRateHertz} Hz` : ''
        }${data.technicalMetadata.channels ? `  |  Canais: ${data.technicalMetadata.channels}` : ''}`
      );
      // NOTE: storageUri and userId are intentionally omitted from reports for security/privacy reasons.

      // ── GUARDA ANTI-PÁGINA EM BRANCO ─────────────────────────────────────
      // Se porventura uma quebra de margem adicionou uma página sem conteúdo no final, remove-a antes do footer
      const rawDoc = doc as unknown as {
        _pageBuffer?: unknown[];
        _root?: { data?: { Pages?: { data?: { Kids?: unknown[]; Count?: number } } } };
      };
      if (
        rawDoc._pageBuffer &&
        rawDoc._pageBuffer.length > 1 &&
        doc.y <= doc.page.margins.top + 2
      ) {
        rawDoc._pageBuffer.pop();
        if (rawDoc._root?.data?.Pages?.data?.Kids) {
          rawDoc._root.data.Pages.data.Kids.pop();
          if (typeof rawDoc._root.data.Pages.data.Count === 'number') {
            rawDoc._root.data.Pages.data.Count--;
          }
        }
      }

      // ── FOOTER PAGINATION (Corrigido: nunca cria páginas adicionais) ──────
      // Define page.margins.bottom = 0 temporariamente durante a escrita do rodapé
      // para evitar que o PDFKit dispare auto-pagebreak em posições próximas ao rodapé.
      const range = doc.bufferedPageRange();
      const totalPages = range.count;
      for (let i = range.start; i < range.start + totalPages; i++) {
        doc.switchToPage(i);
        const originalBottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.fontSize(8).font('Helvetica').fillColor(COLOR_MUTED);
        doc.text(
          `${data.title} — Página ${i + 1} de ${totalPages}`,
          LEFT,
          doc.page.height - 35,
          { align: 'right', width: pageWidth, lineBreak: false }
        );
        doc.page.margins.bottom = originalBottomMargin;
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
