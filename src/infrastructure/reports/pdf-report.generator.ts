import PDFDocument from 'pdfkit';
import { TranscriptionReportData } from '@/domain/report/transcription-report.dto';

export function generatePdfReport(data: TranscriptionReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 50, bottom: 55, left: 50, right: 50 },
        bufferPages: true,
        info: {
          Title: data.session.title,
          Author: 'Transcritor Judicial',
          Subject: 'Relatório Oficial de Transcrição',
          Creator: 'Transcritor Judicial — Google Cloud & Gemini',
        },
        // Ensure only pages with content are created
        autoFirstPage: true,
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const LEFT = doc.page.margins.left;

      // Helper: draw horizontal separator line
      const drawSeparator = (color = '#CBD5E1', lineWidth = 0.6) => {
        doc.strokeColor(color).lineWidth(lineWidth)
          .moveTo(LEFT, doc.y + 2)
          .lineTo(LEFT + pageWidth, doc.y + 2)
          .stroke();
        doc.moveDown(0.5);
      };

      // Helper: check if near page bottom and add page if needed
      const checkPage = (minSpace = 80) => {
        if (doc.y > doc.page.height - doc.page.margins.bottom - minSpace) {
          doc.addPage();
        }
      };

      // Helper: draw section header
      const sectionHeader = (text: string, color = '#1E293B') => {
        checkPage(100);
        doc.moveDown(0.6);
        doc.fontSize(11).font('Helvetica-Bold').fillColor(color).text(text);
        drawSeparator();
      };

      // ── HEADER ──────────────────────────────────────────────────────────
      doc.fontSize(9).font('Helvetica-Bold').fillColor('#4F46E5').text(data.title, { align: 'center' });
      doc.moveDown(0.2);
      doc.fontSize(15).font('Helvetica-Bold').fillColor('#0F172A').text(data.subtitle, { align: 'center' });
      doc.moveDown(0.3);
      // Thin colored bar under title
      doc.strokeColor('#4F46E5').lineWidth(1.5)
        .moveTo(LEFT + pageWidth * 0.2, doc.y)
        .lineTo(LEFT + pageWidth * 0.8, doc.y)
        .stroke();
      doc.moveDown(0.8);

      // ── A. DADOS DO ATO ─────────────────────────────────────────────────
      sectionHeader('A. DADOS DO ATO');

      const sessionItems: Array<[string, string]> = [
        ['Título da Sessão', data.session.title],
        ['Tipo', data.session.typeLabel],
      ];
      if (data.session.caseReference) sessionItems.push(['Processo / Referência', data.session.caseReference]);
      if (data.session.context) sessionItems.push(['Contexto da Gravação', data.session.context]);
      if (data.session.eventDate) sessionItems.push(['Data da Audiência / Evento', data.session.eventDate]);
      sessionItems.push(
        ['Arquivo Original', data.session.originalFileName],
        ['Duração Real', data.session.durationFormatted],
        ['Idioma', data.session.languageCode],
        ['Data de Envio', data.session.createdAtFormatted],
      );
      if (data.session.completedAtFormatted) {
        sessionItems.push(['Data de Conclusão', data.session.completedAtFormatted]);
      }
      sessionItems.push(['Status', data.session.statusLabel]);

      doc.fontSize(8.5);
      for (const [lbl, val] of sessionItems) {
        const startY = doc.y;
        doc.font('Helvetica-Bold').fillColor('#475569').text(lbl, LEFT, startY, { width: 135, continued: false });
        // Position cursor manually
        const labelH = doc.heightOfString(lbl, { width: 135 });
        doc.font('Helvetica').fillColor('#0F172A').text(val, LEFT + 140, startY, { width: pageWidth - 140 });
        // Move to max of both heights
        const valH = doc.heightOfString(val, { width: pageWidth - 140 });
        doc.y = startY + Math.max(labelH, valH) + 3;
      }
      doc.moveDown(0.6);

      // ── B. PARTICIPANTES ─────────────────────────────────────────────────
      sectionHeader('B. PARTICIPANTES');

      if (data.participants.length > 0) {
        // Table header
        const colLabel = LEFT;
        const colName = LEFT + 90;
        const colRole = LEFT + 260;
        const colNotes = LEFT + 380;

        doc.fontSize(8).font('Helvetica-Bold').fillColor('#64748B');
        doc.text('Falante', colLabel, doc.y, { width: 88, continued: false });
        const headerY = doc.y - 10;
        doc.text('Nome Identificado', colName, headerY, { width: 165 });
        doc.text('Função', colRole, headerY, { width: 115 });
        doc.text('Observações', colNotes, headerY, { width: pageWidth - (colNotes - LEFT) });
        doc.moveDown(0.3);
        doc.strokeColor('#E2E8F0').lineWidth(0.5)
          .moveTo(LEFT, doc.y).lineTo(LEFT + pageWidth, doc.y).stroke();
        doc.moveDown(0.3);

        doc.fontSize(8.5);
        for (const p of data.participants) {
          checkPage(40);
          const rowY = doc.y;
          doc.font('Helvetica-Bold').fillColor('#4F46E5').text(p.technicalLabel, colLabel, rowY, { width: 86 });
          const labelH = doc.heightOfString(p.technicalLabel, { width: 86 });
          
          const nameColor = p.displayName === 'Não identificado' ? '#64748B' : '#0F172A';
          doc.font(p.displayName === 'Não identificado' ? 'Helvetica-Oblique' : 'Helvetica-Bold')
            .fillColor(nameColor)
            .text(p.displayName, colName, rowY, { width: 165 });
          const nameH = doc.heightOfString(p.displayName, { width: 165 });

          doc.font('Helvetica').fillColor('#334155')
            .text(p.role || '—', colRole, rowY, { width: 115 });
          const roleH = doc.heightOfString(p.role || '—', { width: 115 });

          doc.font('Helvetica').fillColor('#64748B')
            .text(p.notes || '—', colNotes, rowY, { width: pageWidth - (colNotes - LEFT) });
          const notesH = doc.heightOfString(p.notes || '—', { width: pageWidth - (colNotes - LEFT) });

          doc.y = rowY + Math.max(labelH, nameH, roleH, notesH) + 4;
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor('#64748B').text('Nenhum participante identificado.');
      }
      doc.moveDown(0.6);

      // ── C. TRANSCRIÇÃO CRONOLÓGICA ───────────────────────────────────────
      sectionHeader('C. TRANSCRIÇÃO CRONOLÓGICA');

      if (data.segments.length > 0) {
        for (const seg of data.segments) {
          checkPage(60);

          doc.fontSize(8.5);
          // Speaker + timestamp header
          doc.font('Courier-Bold').fillColor('#4F46E5').text(`[${seg.timeRangeFormatted}]`, LEFT, doc.y, { continued: true });
          doc.font('Helvetica-Bold').fillColor('#0F172A').text(`  ${seg.speakerHeader}`);
          doc.moveDown(0.1);

          // Transcript text
          doc.font('Helvetica').fillColor('#1E293B').text(seg.text, {
            indent: 14,
            align: 'justify',
            lineGap: 1.2,
          });
          doc.moveDown(0.45);
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor('#64748B').text('Nenhuma transcrição disponível.');
      }
      doc.moveDown(0.6);

      // ── D. DESCRIÇÃO VISUAL DA GRAVAÇÃO ──────────────────────────────────
      sectionHeader('D. DESCRIÇÃO VISUAL DA GRAVAÇÃO');

      if (data.visualEvents && data.visualEvents.length > 0) {
        for (const ve of data.visualEvents) {
          checkPage(50);
          doc.fontSize(8.5);
          doc.font('Courier-Bold').fillColor('#4F46E5').text(`[${ve.timeRangeFormatted}]`, LEFT, doc.y, { continued: true });
          if (ve.needsReview) {
            doc.font('Helvetica-Bold').fillColor('#B45309').text('  [Requer Revisão]', { continued: true });
          }
          doc.font('Helvetica').fillColor('#1E293B').text(`  ${ve.description}`);
          if (ve.visibleText) {
            doc.font('Helvetica-Oblique').fillColor('#475569').text(`Texto legível na tela: "${ve.visibleText}"`, { indent: 14 });
          }
          doc.moveDown(0.35);
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor('#64748B').text('Nenhuma descrição visual registrada ou solicitada para esta gravação.');
      }
      doc.moveDown(0.6);

      // ── E. TRECHOS PARA REVISÃO HUMANA ─────────────────────────────────
      sectionHeader('E. TRECHOS PARA REVISÃO HUMANA', '#B45309');
      if (data.reviewItems.length > 0) {
        for (const r of data.reviewItems) {
          checkPage(40);
          doc.fontSize(8.5);
          doc.font('Helvetica-Bold').fillColor('#B45309').text(`• [${r.timeRangeFormatted}] ${r.speakerName}: `, { continued: true });
          doc.font('Helvetica-Oblique').fillColor('#334155').text(`"${r.text}"`);
          doc.moveDown(0.2);
        }
      } else {
        doc.fontSize(8.5).font('Helvetica-Oblique').fillColor('#64748B').text('Nenhum trecho marcado para revisão.');
      }
      doc.moveDown(0.6);

      // ── F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA ──────────────────────
      checkPage(70);
      doc.moveDown(0.3);
      doc.fontSize(10).font('Helvetica-Bold').fillColor('#1E293B').text('F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA');
      doc.moveDown(0.25);

      const noticeText = data.mandatoryNotice;
      const noticeBoxY = doc.y;
      const textH = doc.heightOfString(noticeText, { width: pageWidth - 20 });
      const boxH = textH + 16;

      doc.roundedRect(LEFT, noticeBoxY, pageWidth, boxH, 4)
        .fillAndStroke('#EFF6FF', '#93C5FD');

      doc.font('Helvetica-Oblique').fontSize(8).fillColor('#1E3A8A').text(
        noticeText,
        LEFT + 10,
        noticeBoxY + 8,
        { width: pageWidth - 20, align: 'justify' }
      );
      doc.y = noticeBoxY + boxH + 10;
      doc.moveDown(0.3);

      // ── G. METADADOS TÉCNICOS (sem gs://, sem UID, sem bucket) ──────────
      checkPage(35);
      doc.fontSize(9).font('Helvetica-Bold').fillColor('#64748B').text('G. METADADOS TÉCNICOS');
      doc.strokeColor('#E2E8F0').lineWidth(0.4)
        .moveTo(LEFT, doc.y + 2).lineTo(LEFT + pageWidth, doc.y + 2).stroke();
      doc.moveDown(0.3);

      doc.fontSize(7.5).font('Helvetica').fillColor('#64748B');
      doc.text(`ID da Sessão: ${data.technicalMetadata.id}`);
      doc.text(
        `Tamanho: ${data.technicalMetadata.fileSizeFormatted}  |  MIME: ${data.technicalMetadata.mimeType}${data.technicalMetadata.sampleRateHertz ? `  |  Taxa: ${data.technicalMetadata.sampleRateHertz} Hz` : ''}${data.technicalMetadata.channels ? `  |  Canais: ${data.technicalMetadata.channels}` : ''}`,
        { lineBreak: false }
      );
      // NOTE: storageUri and userId are intentionally omitted from reports for security/privacy reasons.

      // ── EMPTY PAGE PRUNING (Guarda anti-página órfã) ──────────────────────
      // If a line break or margin boundary triggered an accidental trailing blank page, prune it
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

      // ── FOOTER PAGINATION ────────────────────────────────────────────────
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        doc.fontSize(8).font('Helvetica').fillColor('#94A3B8');
        doc.text(
          `${data.title} — Página ${i + 1} de ${range.count}`,
          LEFT,
          doc.page.height - 35,
          { align: 'right', width: pageWidth }
        );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
