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

// Nexo Jurídico Canonical Palette Accents for Legal Reports (on White Background)
const HEX_PRIMARY = '1B514D'; // Deep forest teal (Nexo primary)
const HEX_ACCENT = '2D7069'; // Secondary teal
const HEX_GOLD = '8B7248'; // Muted gold / amber for review / highlights
const HEX_TEXT = '1A292C'; // Ink text
const HEX_MUTED = '667673'; // Slate muted text
const HEX_BORDER = 'DCE2DB'; // Clean border
const HEX_TABLE_HEAD = 'EFF3F1'; // Very subtle table header tint
const HEX_CALLOUT_BG = 'F5F6F4'; // Subtle legal notice background
const HEX_SHADING_LIGHT = 'F9FAF9'; // Subtle row background

const BORDER_LIGHT = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: HEX_BORDER,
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

  // ── CABEÇALHO DISCRETO & OFICIAL ──────────────────────────────────────────
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'TRANSCRITOR JUDICIAL',
          font: 'Arial',
          size: 20, // 10pt
          bold: true,
          color: HEX_PRIMARY,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      heading: HeadingLevel.HEADING_1,
      spacing: { after: data.session.caseReference ? 80 : 160 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'Relatório de Transcrição',
          font: 'Arial',
          size: 28, // 14pt
          bold: true,
          color: HEX_TEXT,
        }),
      ],
    })
  );

  if (data.session.caseReference) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
        keepNext: true,
        children: [
          new TextRun({
            text: `Processo: ${data.session.caseReference}`,
            font: 'Arial',
            size: 20, // 10pt
            bold: true,
            color: HEX_PRIMARY,
          }),
        ],
      })
    );
  }

  // Thin primary accent divider line table
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 2, color: HEX_PRIMARY },
        bottom: BORDER_NONE,
        left: BORDER_NONE,
        right: BORDER_NONE,
        insideHorizontal: BORDER_NONE,
        insideVertical: BORDER_NONE,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 100, type: WidthType.PERCENTAGE },
              children: [new Paragraph({ spacing: { after: 40 } })],
            }),
          ],
        }),
      ],
    })
  );

  // ── A. DADOS DO ATO ───────────────────────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 180, after: 100 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'A. DADOS DO ATO',
          font: 'Arial',
          size: 23, // 11.5pt
          bold: true,
          color: HEX_PRIMARY,
        }),
      ],
    })
  );

  // Canonical ordering of session fields
  const sessionRows: Array<[string, string]> = [];
  if (data.session.caseReference) {
    sessionRows.push(['Processo / Referência', data.session.caseReference]);
  }
  sessionRows.push(
    ['Título da Sessão', data.session.title],
    ['Tipo do Ato', data.session.typeLabel]
  );
  if (data.session.eventDate) {
    sessionRows.push(['Data da Audiência / Evento', data.session.eventDate]);
  }
  sessionRows.push(
    ['Duração Real', data.session.durationFormatted],
    ['Idioma', data.session.languageCode],
    ['Arquivo Original', data.session.originalFileName],
    ['Data / Hora de Envio', data.session.createdAtFormatted],
    ['Data / Hora de Conclusão', data.session.completedAtFormatted || 'Não registrado'],
    ['Status da Transcrição', data.session.statusLabel]
  );
  if (data.session.context) {
    sessionRows.push(['Contexto da Gravação', data.session.context]);
  }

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
              shading: { type: ShadingType.CLEAR, fill: HEX_SHADING_LIGHT },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: label,
                      font: 'Arial',
                      size: 19, // 9.5pt
                      color: HEX_MUTED,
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
                      size: 19, // 9.5pt
                      bold: label === 'Processo / Referência' || label === 'Status da Transcrição',
                      color: label === 'Processo / Referência' ? HEX_PRIMARY : HEX_TEXT,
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

  // ── B. PARTICIPANTES ──────────────────────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 260, after: 100 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'B. PARTICIPANTES',
          font: 'Arial',
          size: 23,
          bold: true,
          color: HEX_PRIMARY,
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
            shading: { type: ShadingType.CLEAR, fill: HEX_TABLE_HEAD },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Falante', font: 'Arial', size: 18, bold: true, color: HEX_TEXT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 32, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: HEX_TABLE_HEAD },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Nome Identificado', font: 'Arial', size: 18, bold: true, color: HEX_TEXT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: HEX_TABLE_HEAD },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Função', font: 'Arial', size: 18, bold: true, color: HEX_TEXT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            margins: CELL_MARGINS,
            shading: { type: ShadingType.CLEAR, fill: HEX_TABLE_HEAD },
            children: [
              new Paragraph({
                children: [new TextRun({ text: 'Observações', font: 'Arial', size: 18, bold: true, color: HEX_TEXT })],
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
                    children: [
                      new TextRun({
                        text: p.technicalLabel,
                        font: 'Courier New',
                        size: 18,
                        bold: true,
                        color: HEX_ACCENT,
                      }),
                    ],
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
                        size: 19,
                        bold: p.displayName !== 'Não identificado',
                        color: p.displayName === 'Não identificado' ? HEX_MUTED : HEX_TEXT,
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
                    children: [
                      new TextRun({
                        text: p.role || '—',
                        font: 'Arial',
                        size: 19,
                        color: HEX_TEXT,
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
                    children: [
                      new TextRun({
                        text: p.notes || '—',
                        font: 'Arial',
                        size: 19,
                        color: HEX_MUTED,
                      }),
                    ],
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
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: 'Nenhum participante identificado.',
            font: 'Arial',
            size: 19,
            italics: true,
            color: HEX_MUTED,
          }),
        ],
      })
    );
  }

  // ── C. TRANSCRIÇÃO CRONOLÓGICA ───────────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 280, after: 120 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'C. TRANSCRIÇÃO CRONOLÓGICA',
          font: 'Arial',
          size: 23,
          bold: true,
          color: HEX_PRIMARY,
        }),
      ],
    })
  );

  if (data.segments.length > 0) {
    for (const seg of data.segments) {
      // Header for segment: [HH:MM:SS – HH:MM:SS] Speaker Name — Role
      // keepWithNext prevents orphan speaker headers at page bottom
      const headerRuns: TextRun[] = [
        new TextRun({
          text: `[${seg.timeRangeFormatted}] `,
          font: 'Courier New',
          size: 18,
          bold: true,
          color: HEX_PRIMARY,
        }),
        new TextRun({
          text: seg.speakerName,
          font: 'Arial',
          size: 19,
          bold: true,
          color: HEX_TEXT,
        }),
      ];

      if (seg.role) {
        headerRuns.push(
          new TextRun({
            text: ` — ${seg.role}`,
            font: 'Arial',
            size: 19,
            color: HEX_MUTED,
          })
        );
      }

      children.push(
        new Paragraph({
          spacing: { before: 120, after: 30 },
          keepNext: true,
          children: headerRuns,
        }),
        new Paragraph({
          spacing: { after: 120, line: 280 }, // Line-height ~1.4 for readability
          indent: { left: 240 },
          children: [
            new TextRun({
              text: seg.text,
              font: 'Arial',
              size: 20, // 10pt
              color: HEX_TEXT,
            }),
          ],
        })
      );
    }
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: 'Nenhuma transcrição disponível.',
            font: 'Arial',
            size: 19,
            italics: true,
            color: HEX_MUTED,
          }),
        ],
      })
    );
  }

  // ── D. DESCRIÇÃO VISUAL DA GRAVAÇÃO ──────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 260, after: 100 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'D. DESCRIÇÃO VISUAL DA GRAVAÇÃO',
          font: 'Arial',
          size: 23,
          bold: true,
          color: HEX_PRIMARY,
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
          size: 18,
          bold: true,
          color: HEX_PRIMARY,
        }),
        new TextRun({
          text: ve.description,
          font: 'Arial',
          size: 20,
          color: HEX_TEXT,
        }),
      ];

      if (ve.needsReview) {
        pChildren.push(
          new TextRun({
            text: ' [Requer Revisão]',
            font: 'Arial',
            size: 18,
            bold: true,
            color: HEX_GOLD,
          })
        );
      }

      children.push(
        new Paragraph({
          spacing: { before: 60, after: ve.visibleText ? 20 : 80 },
          keepNext: Boolean(ve.visibleText),
          children: pChildren,
        })
      );

      if (ve.visibleText) {
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            indent: { left: 240 },
            children: [
              new TextRun({
                text: `Texto legível na tela: "${ve.visibleText}"`,
                font: 'Arial',
                size: 18,
                italics: true,
                color: HEX_ACCENT,
              }),
            ],
          })
        );
      }
    }
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: 'Nenhuma descrição visual registrada ou solicitada para esta gravação.',
            font: 'Arial',
            size: 19,
            italics: true,
            color: HEX_MUTED,
          }),
        ],
      })
    );
  }

  // ── E. TRECHOS PARA REVISÃO HUMANA ───────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 260, after: 100 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'E. TRECHOS PARA REVISÃO HUMANA',
          font: 'Arial',
          size: 23,
          bold: true,
          color: HEX_GOLD,
        }),
      ],
    })
  );

  if (data.reviewItems.length > 0) {
    for (const item of data.reviewItems) {
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          bullet: { level: 0 },
          children: [
            new TextRun({
              text: `[${item.timeRangeFormatted}] ${item.speakerName}: `,
              font: 'Arial',
              size: 19,
              bold: true,
              color: HEX_GOLD,
            }),
            new TextRun({
              text: `"${item.text}"`,
              font: 'Arial',
              size: 19,
              italics: true,
              color: HEX_TEXT,
            }),
          ],
        })
      );
    }
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: 'Nenhum trecho marcado para revisão.',
            font: 'Arial',
            size: 19,
            italics: true,
            color: HEX_MUTED,
          }),
        ],
      })
    );
  }

  // ── F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA ───────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240, after: 80 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'F. OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA',
          font: 'Arial',
          size: 21,
          bold: true,
          color: HEX_TEXT,
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: BORDER_LIGHT,
        bottom: BORDER_LIGHT,
        left: { style: BorderStyle.SINGLE, size: 3, color: HEX_PRIMARY },
        right: BORDER_LIGHT,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              margins: { top: 100, bottom: 100, left: 160, right: 160 },
              shading: { type: ShadingType.CLEAR, fill: HEX_CALLOUT_BG },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: data.mandatoryNotice,
                      font: 'Arial',
                      size: 18, // 9pt
                      italics: true,
                      color: HEX_MUTED,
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

  // ── G. METADADOS TÉCNICOS ────────────────────────────────────────────────
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240, after: 80 },
      keepNext: true,
      children: [
        new TextRun({
          text: 'G. METADADOS TÉCNICOS',
          font: 'Arial',
          size: 20,
          bold: true,
          color: HEX_MUTED,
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
                  children: [new TextRun({ text: label, font: 'Arial', size: 17, color: HEX_MUTED })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 65, type: WidthType.PERCENTAGE },
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [new TextRun({ text: val, font: 'Courier New', size: 17, color: HEX_TEXT })],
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
                    color: HEX_MUTED,
                  }),
                  new TextRun({
                    text: 'Página ',
                    font: 'Arial',
                    size: 16,
                    color: HEX_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: 'Arial',
                    size: 16,
                    color: HEX_MUTED,
                  }),
                  new TextRun({
                    text: ' de ',
                    font: 'Arial',
                    size: 16,
                    color: HEX_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: 'Arial',
                    size: 16,
                    color: HEX_MUTED,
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
