import PDFDocument from 'pdfkit';
import { TranscriptionReportData } from '@/domain/report/transcription-report.dto';

export function generatePdfReport(data: TranscriptionReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 40, bottom: 50, left: 45, right: 45 },
        bufferPages: true,
        info: {
          Title: `${data.title} - ${data.session.title}`,
          Author: 'Transcritor Judicial',
          Subject: 'Relatório Oficial de Transcrição',
          Creator: 'Transcritor Judicial (Google Cloud & Gemini)',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      // Header branding
      doc.fontSize(10).font('Helvetica-Bold').fillColor('#4F46E5').text(data.title, { align: 'center' });
      doc.moveDown(0.2);
      doc.fontSize(16).font('Helvetica-Bold').fillColor('#0F172A').text(data.subtitle, { align: 'center' });
      doc.moveDown(1.0);

      // Section A: DADOS DA SESSÃO
      doc.fontSize(12).font('Helvetica-Bold').fillColor('#1E293B').text('A. DADOS DA SESSÃO');
      doc.strokeColor('#CBD5E1').lineWidth(0.8).moveTo(doc.x, doc.y + 2).lineTo(doc.x + pageWidth, doc.y + 2).stroke();
      doc.moveDown(0.6);

      const sessionItems: Array<[string, string]> = [
        ['Título da Sessão', data.session.title],
        ['Tipo', data.session.typeLabel],
      ];
      if (data.session.caseReference) {
        sessionItems.push(['Processo / Referência', data.session.caseReference]);
      }
      if (data.session.context) {
        sessionItems.push(['Contexto da Gravação', data.session.context]);
      }
      if (data.session.eventDate) {
        sessionItems.push(['Data da Audiência / Evento', data.session.eventDate]);
      }
      sessionItems.push(
        ['Arquivo Original', data.session.originalFileName],
        ['Duração Real', data.session.durationFormatted],
        ['Idioma', data.session.languageCode],
        ['Data de Envio', data.session.createdAtFormatted]
      );
      if (data.session.completedAtFormatted) {
        sessionItems.push(['Data de Conclusão', data.session.completedAtFormatted]);
      }
      sessionItems.push(['Status', data.session.statusLabel]);

      doc.fontSize(9);
      for (const [lbl, val] of sessionItems) {
        const startY = doc.y;
        doc.font('Helvetica-Bold').fillColor('#475569').text(lbl, doc.page.margins.left, startY, { width: 140 });
        doc.font('Helvetica').fillColor('#0F172A').text(val, doc.page.margins.left + 145, startY, { width: pageWidth - 145 });
        doc.moveDown(0.25);
      }
      doc.moveDown(0.8);

      // Section B: PARTICIPANTES
      doc.fontSize(12).font('Helvetica-Bold').fillColor('#1E293B').text('B. PARTICIPANTES IDENTIFICADOS');
      doc.strokeColor('#CBD5E1').lineWidth(0.8).moveTo(doc.x, doc.y + 2).lineTo(doc.x + pageWidth, doc.y + 2).stroke();
      doc.moveDown(0.6);

      if (data.participants.length > 0) {
        for (const p of data.participants) {
          const roleStr = p.role ? ` — ${p.role}` : '';
          const notesStr = p.notes ? ` (${p.notes})` : '';
          const confirmedStr = p.manuallyConfirmed ? ' [Confirmado]' : '';

          doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#4F46E5').text(`[${p.technicalLabel}] `, { continued: true });
          if (p.displayName === 'Não identificado') {
            doc.font('Helvetica-Oblique').fillColor('#64748B').text('Não identificado', { continued: true });
          } else {
            doc.font('Helvetica-Bold').fillColor('#0F172A').text(p.displayName, { continued: true });
          }
          doc.font('Helvetica').fillColor('#334155').text(`${roleStr}${notesStr}`, { continued: true });
          if (confirmedStr) {
            doc.font('Helvetica-Oblique').fillColor('#16A34A').text(confirmedStr);
          } else {
            doc.text('');
          }
          doc.moveDown(0.2);
        }
      } else {
        doc.fontSize(9).font('Helvetica-Oblique').fillColor('#64748B').text('Nenhum participante identificado.');
      }
      doc.moveDown(0.8);

      // Section C: TRANSCRIÇÃO CRONOLÓGICA
      doc.fontSize(12).font('Helvetica-Bold').fillColor('#1E293B').text('C. TRANSCRIÇÃO CRONOLÓGICA');
      doc.strokeColor('#CBD5E1').lineWidth(0.8).moveTo(doc.x, doc.y + 2).lineTo(doc.x + pageWidth, doc.y + 2).stroke();
      doc.moveDown(0.6);

      if (data.segments.length > 0) {
        for (const seg of data.segments) {
          // Check if near page bottom to avoid orphan header
          if (doc.y > doc.page.height - 90) {
            doc.addPage();
          }

          doc.fontSize(9.5);
          doc.font('Courier-Bold').fillColor('#4F46E5').text(`[${seg.timeRangeFormatted}] `, { continued: true });
          doc.font('Helvetica-Bold').fillColor('#0F172A').text(seg.speakerHeader);
          doc.moveDown(0.15);

          doc.font('Helvetica').fillColor('#1E293B').text(seg.text, {
            indent: 12,
            align: 'justify',
            lineGap: 1.5,
          });
          doc.moveDown(0.5);
        }
      } else {
        doc.fontSize(9).font('Helvetica-Oblique').fillColor('#64748B').text('Nenhuma transcrição disponível.');
      }
      doc.moveDown(0.8);

      // Section D: TRECHOS PARA REVISÃO (if any)
      if (data.reviewItems.length > 0) {
        if (doc.y > doc.page.height - 100) doc.addPage();

        doc.fontSize(12).font('Helvetica-Bold').fillColor('#B45309').text('D. TRECHOS PARA REVISÃO HUMANA');
        doc.strokeColor('#FDE68A').lineWidth(0.8).moveTo(doc.x, doc.y + 2).lineTo(doc.x + pageWidth, doc.y + 2).stroke();
        doc.moveDown(0.5);

        for (const r of data.reviewItems) {
          doc.fontSize(9);
          doc.font('Helvetica-Bold').fillColor('#B45309').text(`• [${r.timeRangeFormatted}] ${r.speakerName}: `, { continued: true });
          doc.font('Helvetica-Oblique').fillColor('#334155').text(`"${r.text}"`);
          doc.moveDown(0.2);
        }
        doc.moveDown(0.8);
      }

      // Section E: OBSERVAÇÃO LEGAL
      if (doc.y > doc.page.height - 90) doc.addPage();

      doc.fontSize(11).font('Helvetica-Bold').fillColor('#1E293B').text('E. OBSERVAÇÃO LEGAL OBRIGATÓRIA');
      doc.moveDown(0.3);

      const noticeBoxY = doc.y;
      const noticeText = data.mandatoryNotice;
      const textHeight = doc.heightOfString(noticeText, { width: pageWidth - 20 });

      doc.roundedRect(doc.page.margins.left, noticeBoxY, pageWidth, textHeight + 16, 4)
        .fillAndStroke('#EFF6FF', '#93C5FD');

      doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#1E3A8A').text(noticeText, doc.page.margins.left + 10, noticeBoxY + 8, {
        width: pageWidth - 20,
        align: 'justify',
      });
      doc.y = noticeBoxY + textHeight + 24;

      // Section F: METADADOS TÉCNICOS
      if (doc.y > doc.page.height - 90) doc.addPage();

      doc.fontSize(10).font('Helvetica-Bold').fillColor('#64748B').text('F. METADADOS TÉCNICOS');
      doc.strokeColor('#E2E8F0').lineWidth(0.5).moveTo(doc.x, doc.y + 2).lineTo(doc.x + pageWidth, doc.y + 2).stroke();
      doc.moveDown(0.4);

      doc.fontSize(8).font('Helvetica').fillColor('#64748B');
      doc.text(`ID da Sessão: ${data.technicalMetadata.id} | Tamanho: ${data.technicalMetadata.fileSizeFormatted} | MIME: ${data.technicalMetadata.mimeType}`);
      doc.text(`Storage URI: ${data.technicalMetadata.storageUri}`);
      doc.moveDown(0.5);

      // Pagination Footers
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        doc.fontSize(8).font('Helvetica').fillColor('#94A3B8');
        doc.text(
          `${data.title} — Página ${i + 1} de ${range.count}`,
          doc.page.margins.left,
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
