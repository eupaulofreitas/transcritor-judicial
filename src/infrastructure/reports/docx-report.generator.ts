import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  Footer,
  PageNumber,
  ShadingType,
} from 'docx';
import { TranscriptionReportData } from '@/domain/report/transcription-report.dto';

const BORDER_LIGHT = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: 'CBD5E1',
};

const BORDER_NONE = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const CELL_MARGINS = {
  top: 100,
  bottom: 100,
  left: 150,
  right: 150,
};

export async function generateDocxReport(data: TranscriptionReportData): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];

  // Header Titles
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: data.title,
          font: 'Arial',
          size: 22, // 11pt
          bold: true,
          color: '4F46E5',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: data.subtitle,
          font: 'Arial',
          size: 32, // 16pt
          bold: true,
          color: '0F172A',
        }),
      ],
    })
  );

  // Section A Header
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 200, after: 120 },
      children: [
        new TextRun({
          text: 'A. DADOS DO ATO',
          font: 'Arial',
          size: 24, // 12pt
          bold: true,
          color: '1E293B',
        }),
      ],
    })
  );

  // Build Session Data Table rows
  const sessionRows: Array<[string, string]> = [
    ['Título da Sessão', data.session.title],
    ['Tipo de Sessão', data.session.typeLabel],
  ];

  if (data.session.caseReference) {
    sessionRows.push(['Processo / Referência', data.session.caseReference]);
  }
  if (data.session.context) {
    sessionRows.push(['Contexto da Gravação', data.session.context]);
  }
  if (data.session.eventDate) {
    sessionRows.push(['Data da Audiência / Evento', data.session.eventDate]);
  }

  sessionRows.push(
    ['Arquivo Original', data.session.originalFileName],
    ['Duração Real', data.session.durationFormatted],
    ['Idioma', data.session.languageCode],
    ['Data / Hora de Envio', data.session.createdAtFormatted]
  );

  if (data.session.completedAtFormatted) {
    sessionRows.push(['Data / Hora de Conclusão', data.session.completedAtFormatted]);
  }
  sessionRows.push(['Status da Transcrição', data.session.statusLabel]);

  const sessionTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: BORDER_LIGHT,
      bottom: BORDER_LIGHT,
      left: BORDER_NONE,
      right: BORDER_NONE,
      insideHorizontal: BORDER_LIGHT,
      insideVertical: BORDER_NONE,
    },
    rows: sessionRows.map(
      ([label, val]) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 32, type: WidthType.PERCENTAGE },
              margins: CELL_MARGINS,
              shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: label,
                      font: 'Arial',
                      size: 20, // 10pt
                      bold: true,
                      color: '475569',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 68, type: WidthType.PERCENTAGE },
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: val,
                      font: 'Arial',
                      size: 20, // 10pt
                      color: '0F172A',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
    ),
  });
  children.push(sessionTable);

  // Section B: Participantes
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 300, after: 120 },
      children: [
        new TextRun({
          text: 'B. PARTICIPANTES',
          font: 'Arial',
          size: 24, // 12pt
          bold: true,
          color: '1E293B',
        }),
      ],
    })
  );

  if (data.participants.length > 0) {
    const participantTableRows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            width: { size: 18, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: 'E2E8F0' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Falante Técnico', font: 'Arial', size: 19, bold: true, color: '1E293B' })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 32, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: 'E2E8F0' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Nome Identificado', font: 'Arial', size: 19, bold: true, color: '1E293B' })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: 'E2E8F0' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Função', font: 'Arial', size: 19, bold: true, color: '1E293B' })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: 'E2E8F0' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Observações', font: 'Arial', size: 19, bold: true, color: '1E293B' })],
              }),
            ],
          }),
        ],
      }),
      ...data.participants.map(
        (p) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 18, type: WidthType.PERCENTAGE },
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: p.technicalLabel, font: 'Courier New', size: 18, bold: true, color: '4F46E5' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: p.displayName,
                        font: 'Arial',
                        size: 20,
                        bold: p.displayName !== 'Não identificado',
                        color: p.displayName === 'Não identificado' ? '64748B' : '0F172A',
                        italics: p.displayName === 'Não identificado',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 25, type: WidthType.PERCENTAGE },
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: p.role || 'Não informada', font: 'Arial', size: 19, color: '334155' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 25, type: WidthType.PERCENTAGE },
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: p.notes || '—', font: 'Arial', size: 19, color: '64748B' })],
                  }),
                ],
              }),
            ],
          })
      ),
    ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: BORDER_LIGHT,
          bottom: BORDER_LIGHT,
          left: BORDER_NONE,
          right: BORDER_NONE,
          insideHorizontal: BORDER_LIGHT,
          insideVertical: BORDER_NONE,
        },
        rows: participantTableRows,
      })
    );
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: 'Nenhum participante identificado.', font: 'Arial', size: 20, color: '64748B' })],
      })
    );
  }

  // Section C: Transcrição Cronológica
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 340, after: 140 },
      children: [
        new TextRun({
          text: 'C. TRANSCRIÇÃO CRONOLÓGICA',
          font: 'Arial',
          size: 24, // 12pt
          bold: true,
          color: '1E293B',
        }),
      ],
    })
  );

  if (data.segments.length > 0) {
    for (const seg of data.segments) {
      // Header for segment: [HH:MM:SS – HH:MM:SS] Speaker Name — Role
      children.push(
        new Paragraph({
          spacing: { before: 140, after: 40 },
          children: [
            new TextRun({
              text: `[${seg.timeRangeFormatted}] `,
              font: 'Courier New',
              size: 19,
              bold: true,
              color: '4F46E5',
            }),
            new TextRun({
              text: seg.speakerHeader,
              font: 'Arial',
              size: 20,
              bold: true,
              color: '0F172A',
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 140 },
          indent: { left: 240 },
          children: [
            new TextRun({
              text: seg.text,
              font: 'Arial',
              size: 21, // 10.5pt
              color: '1E293B',
            }),
          ],
        })
      );
    }
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 140 },
        children: [new TextRun({ text: 'Nenhuma transcrição disponível.', font: 'Arial', size: 20, color: '64748B' })],
      })
    );
  }

  // Section D: Descrição Visual da Gravação
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 300, after: 120 },
      children: [
        new TextRun({
          text: 'D. DESCRIÇÃO VISUAL DA GRAVAÇÃO',
          font: 'Arial',
          size: 24,
          bold: true,
          color: '1E293B',
        }),
      ],
    })
  );

  if (data.visualEvents && data.visualEvents.length > 0) {
    for (const ve of data.visualEvents) {
      const pChildren: TextRun[] = [
        new TextRun({
          text: `[${ve.timeRangeFormatted}] `,
          font: 'Courier New',
          size: 19,
          bold: true,
          color: '4F46E5',
        }),
        new TextRun({
          text: ve.description,
          font: 'Arial',
          size: 21,
          color: '1E293B',
        }),
      ];

      if (ve.needsReview) {
        pChildren.push(
          new TextRun({
            text: ' [Requer Revisão]',
            font: 'Arial',
            size: 19,
            bold: true,
            color: 'B45309',
          })
        );
      }

      if (ve.visibleText) {
        pChildren.push(
          new TextRun({
            text: ` (Texto legível na tela: "${ve.visibleText}")`,
            font: 'Arial',
            size: 19,
            italics: true,
            color: '475569',
          })
        );
      }

      children.push(
        new Paragraph({
          spacing: { after: 120 },
          children: pChildren,
        })
      );
    }
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 140 },
        children: [
          new TextRun({
            text: 'Nenhuma descrição visual registrada ou solicitada para esta gravação.',
            font: 'Arial',
            size: 20,
            italics: true,
            color: '64748B',
          }),
        ],
      })
    );
  }

  // Section E: Trechos para Revisão
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 300, after: 120 },
      children: [
        new TextRun({
          text: 'E. TRECHOS PARA REVISÃO HUMANA',
          font: 'Arial',
          size: 24,
          bold: true,
          color: 'B45309', // Amber
        }),
      ],
    })
  );

  if (data.reviewItems.length > 0) {
    for (const item of data.reviewItems) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          bullet: { level: 0 },
          children: [
            new TextRun({
              text: `[${item.timeRangeFormatted}] ${item.speakerName}: `,
              font: 'Arial',
              size: 20,
              bold: true,
              color: 'B45309',
            }),
            new TextRun({
              text: `"${item.text}"`,
              font: 'Arial',
              size: 20,
              italics: true,
              color: '334155',
            }),
          ],
        })
      );
    }
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 140 },
        children: [
          new TextRun({
            text: 'Nenhum trecho marcado para revisão.',
            font: 'Arial',
            size: 20,
            italics: true,
            color: '64748B',
          }),
        ],
      })
    );
  }

  // Section F: Observação Obrigatória Legal
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 300, after: 100 },
      children: [
        new TextRun({
          text: 'F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA',
          font: 'Arial',
          size: 24,
          bold: true,
          color: '1E293B',
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 2, color: '3B82F6' },
        bottom: { style: BorderStyle.SINGLE, size: 2, color: '3B82F6' },
        left: { style: BorderStyle.SINGLE, size: 2, color: '3B82F6' },
        right: { style: BorderStyle.SINGLE, size: 2, color: '3B82F6' },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              margins: { top: 120, bottom: 120, left: 160, right: 160 },
              shading: { type: ShadingType.CLEAR, fill: 'EFF6FF' },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: data.mandatoryNotice,
                      font: 'Arial',
                      size: 20,
                      italics: true,
                      color: '1E3A8A',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  // Section G: Metadados Técnicos
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 300, after: 100 },
      children: [
        new TextRun({
          text: 'G. METADADOS TÉCNICOS',
          font: 'Arial',
          size: 22,
          bold: true,
          color: '64748B',
        }),
      ],
    })
  );

  const techRows: Array<[string, string]> = [
    ['Identificador Único (ID)', data.technicalMetadata.id],
    ['Tamanho do Arquivo', data.technicalMetadata.fileSizeFormatted],
    ['Tipo MIME', data.technicalMetadata.mimeType],
  ];

  if (data.technicalMetadata.sampleRateHertz) {
    techRows.push(['Taxa de Amostragem', `${data.technicalMetadata.sampleRateHertz} Hz`]);
  }
  if (data.technicalMetadata.channels) {
    techRows.push(['Canais de Áudio', String(data.technicalMetadata.channels)]);
  }

  const techTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: BORDER_LIGHT,
      bottom: BORDER_LIGHT,
      left: BORDER_NONE,
      right: BORDER_NONE,
      insideHorizontal: BORDER_LIGHT,
      insideVertical: BORDER_NONE,
    },
    rows: techRows.map(
      ([label, val]) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 35, type: WidthType.PERCENTAGE },
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [new TextRun({ text: label, font: 'Arial', size: 18, bold: true, color: '64748B' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 65, type: WidthType.PERCENTAGE },
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [new TextRun({ text: val, font: 'Courier New', size: 18, color: '475569' })],
                }),
              ],
            }),
          ],
        })
    ),
  });
  children.push(techTable);

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1440, // 1 inch / 25.4mm
              bottom: 1440,
              left: 1440,
              right: 1440,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${data.title} — `,
                    font: 'Arial',
                    size: 16,
                    color: '94A3B8',
                  }),
                  new TextRun({
                    text: 'Página ',
                    font: 'Arial',
                    size: 16,
                    color: '94A3B8',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: 'Arial',
                    size: 16,
                    color: '94A3B8',
                  }),
                  new TextRun({
                    text: ' de ',
                    font: 'Arial',
                    size: 16,
                    color: '94A3B8',
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: 'Arial',
                    size: 16,
                    color: '94A3B8',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return await Packer.toBuffer(doc);
}
