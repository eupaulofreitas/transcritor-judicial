import { describe, it, expect } from 'vitest';
import {
  mergeTranscriptionChunks,
  ChunkTranscriptionItem,
} from '@/application/services/transcription-recomposer';
import {
  InvalidTranscriptionChunkOrderError,
  InvalidMergedTimelineError,
} from '@/domain/errors/media-errors';

describe('transcription-recomposer: mergeTranscriptionChunks', () => {
  // A. 1 chunk
  it('A: should successfully recompose a single chunk preserving text, segments, and speakers', () => {
    const input: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: {
          fullText: 'Excelentíssimo juiz, início da audiência.',
          segments: [
            {
              id: 'seg-1',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 0.5,
              endTime: 4.2,
              text: 'Excelentíssimo juiz, início da audiência.',
              confidence: 0.98,
              words: [
                { word: 'Excelentíssimo', startTime: 0.5, endTime: 1.5, confidence: 0.99 },
                { word: 'juiz,', startTime: 1.6, endTime: 2.0, confidence: 0.98 },
                { word: 'início', startTime: 2.1, endTime: 2.8, confidence: 0.97 },
                { word: 'da', startTime: 2.9, endTime: 3.1, confidence: 0.99 },
                { word: 'audiência.', startTime: 3.2, endTime: 4.2, confidence: 0.98 },
              ],
            },
          ],
          speakers: [
            { speakerId: 'spk:0', technicalLabel: 'spk:0', displayName: 'Falante 0' },
          ],
        },
      },
    ];

    const merged = mergeTranscriptionChunks(input);

    expect(merged.totalChunks).toBe(1);
    expect(merged.fullText).toBe('Excelentíssimo juiz, início da audiência.');
    expect(merged.segments).toHaveLength(1);
    expect(merged.segments[0].speakerId).toBe('chunk_000__spk:0');
    expect(merged.segments[0].technicalLabel).toBe('chunk_000__spk:0');
    expect(merged.segments[0].words).toHaveLength(5);
    expect(merged.speakers).toHaveLength(1);
    expect(merged.speakers[0].speakerId).toBe('chunk_000__spk:0');
  });

  // B. 3 chunks em ordem
  it('B: should successfully merge 3 chunks in order, combining fullText with newline and preserving timeline', () => {
    const input: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: {
          fullText: 'Primeiro bloco de fala.',
          segments: [
            {
              id: 's1',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 10.0,
              endTime: 15.0,
              text: 'Primeiro bloco de fala.',
              confidence: 0.95,
              words: [
                { word: 'Primeiro', startTime: 10.0, endTime: 11.0, confidence: 0.95 },
                { word: 'bloco.', startTime: 11.5, endTime: 15.0, confidence: 0.95 },
              ],
            },
          ],
          speakers: [{ speakerId: 'spk:0', technicalLabel: 'spk:0', displayName: 'Falante 0' }],
        },
      },
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: {
          fullText: 'Segundo bloco de fala após 25 minutos.',
          segments: [
            {
              id: 's2',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 1510.0,
              endTime: 1520.0,
              text: 'Segundo bloco de fala após 25 minutos.',
              confidence: 0.96,
              words: [
                { word: 'Segundo', startTime: 1510.0, endTime: 1512.0, confidence: 0.96 },
                { word: 'bloco.', startTime: 1513.0, endTime: 1520.0, confidence: 0.96 },
              ],
            },
          ],
          speakers: [{ speakerId: 'spk:0', technicalLabel: 'spk:0', displayName: 'Falante 0' }],
        },
      },
      {
        chunkIndex: 2,
        startOffsetSeconds: 3000,
        result: {
          fullText: 'Terceiro bloco final da audiência.',
          segments: [
            {
              id: 's3',
              speakerId: 'spk:1',
              technicalLabel: 'spk:1',
              displayName: 'Falante 1',
              startTime: 3010.0,
              endTime: 3018.0,
              text: 'Terceiro bloco final da audiência.',
              confidence: 0.94,
              words: [
                { word: 'Terceiro', startTime: 3010.0, endTime: 3012.0, confidence: 0.94 },
                { word: 'bloco.', startTime: 3013.0, endTime: 3018.0, confidence: 0.94 },
              ],
            },
          ],
          speakers: [{ speakerId: 'spk:1', technicalLabel: 'spk:1', displayName: 'Falante 1' }],
        },
      },
    ];

    const merged = mergeTranscriptionChunks(input);

    expect(merged.totalChunks).toBe(3);
    expect(merged.fullText).toBe(
      'Primeiro bloco de fala.\nSegundo bloco de fala após 25 minutos.\nTerceiro bloco final da audiência.'
    );
    expect(merged.segments).toHaveLength(3);
    expect(merged.segments[0].startTime).toBe(10.0);
    expect(merged.segments[1].startTime).toBe(1510.0);
    expect(merged.segments[2].startTime).toBe(3010.0);

    // Speakers must be namespaced per chunk and not merged
    expect(merged.speakers).toHaveLength(3);
    const speakerIds = merged.speakers.map(s => s.speakerId);
    expect(speakerIds).toContain('chunk_000__spk:0');
    expect(speakerIds).toContain('chunk_001__spk:0');
    expect(speakerIds).toContain('chunk_002__spk:1');
  });

  // C. Chunks fornecidos fora de ordem devem ser rejeitados
  it('C: should reject chunks provided out of sequential order or with skipped indexes', () => {
    const outOfOrder: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: { fullText: 'Bloco 1', segments: [], speakers: [] },
      },
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: { fullText: 'Bloco 0', segments: [], speakers: [] },
      },
    ];

    expect(() => mergeTranscriptionChunks(outOfOrder)).toThrow(
      InvalidTranscriptionChunkOrderError
    );

    const skippedIndex: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: { fullText: 'Bloco 0', segments: [], speakers: [] },
      },
      {
        chunkIndex: 2, // Pulou o 1
        startOffsetSeconds: 3000,
        result: { fullText: 'Bloco 2', segments: [], speakers: [] },
      },
    ];

    expect(() => mergeTranscriptionChunks(skippedIndex)).toThrow(
      InvalidTranscriptionChunkOrderError
    );
  });

  // D & E. Timestamps globais e words monotônicos
  it('D & E: should preserve global timestamps and ensure monotonic progression across words', () => {
    const input: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: {
          fullText: 'Fase um.',
          segments: [
            {
              id: 's1',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 100.0,
              endTime: 105.0,
              text: 'Fase um.',
              confidence: 0.9,
              words: [
                { word: 'Fase', startTime: 100.0, endTime: 102.0, confidence: 0.9 },
                { word: 'um.', startTime: 102.5, endTime: 105.0, confidence: 0.9 },
              ],
            },
          ],
          speakers: [],
        },
      },
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: {
          fullText: 'Fase dois.',
          segments: [
            {
              id: 's2',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 1600.0,
              endTime: 1605.0,
              text: 'Fase dois.',
              confidence: 0.9,
              words: [
                { word: 'Fase', startTime: 1600.0, endTime: 1602.0, confidence: 0.9 },
                { word: 'dois.', startTime: 1602.5, endTime: 1605.0, confidence: 0.9 },
              ],
            },
          ],
          speakers: [],
        },
      },
    ];

    const merged = mergeTranscriptionChunks(input);
    const allWords = merged.segments.flatMap(s => s.words || []);
    expect(allWords).toHaveLength(4);

    for (let i = 1; i < allWords.length; i++) {
      expect(allWords[i].startTime).toBeGreaterThanOrEqual(allWords[i - 1].startTime);
    }
  });

  // F & G. Speaker IDs namespaced por chunk e NÃO fundir falantes
  it('F & G: should namespace speaker IDs deterministically per chunk and NEVER merge spk:0 across chunks', () => {
    const input: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: {
          fullText: 'Pergunta do juiz.',
          segments: [
            {
              id: 's0',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 1.0,
              endTime: 5.0,
              text: 'Pergunta do juiz.',
              confidence: 0.95,
            },
          ],
          speakers: [{ speakerId: 'spk:0', technicalLabel: 'spk:0', displayName: 'Falante 0' }],
        },
      },
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: {
          fullText: 'Resposta da testemunha.',
          segments: [
            {
              id: 's1',
              speakerId: 'spk:0', // Mesmo local ID que o chunk anterior
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 1502.0,
              endTime: 1508.0,
              text: 'Resposta da testemunha.',
              confidence: 0.95,
            },
          ],
          speakers: [{ speakerId: 'spk:0', technicalLabel: 'spk:0', displayName: 'Falante 0' }],
        },
      },
    ];

    const merged = mergeTranscriptionChunks(input);

    expect(merged.segments[0].speakerId).toBe('chunk_000__spk:0');
    expect(merged.segments[1].speakerId).toBe('chunk_001__spk:0');
    expect(merged.segments[0].speakerId).not.toBe(merged.segments[1].speakerId);

    // Two distinct speaker identities registered
    expect(merged.speakers).toHaveLength(2);
    expect(merged.speakers[0].speakerId).toBe('chunk_000__spk:0');
    expect(merged.speakers[1].speakerId).toBe('chunk_001__spk:0');
  });

  // H & I. fullText separado por newline sem texto inventado
  it('H & I: should separate chunk fullTexts with newline and not invent or alter text', () => {
    const input: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: {
          fullText: 'Texto exato do primeiro bloco.',
          segments: [],
          speakers: [],
        },
      },
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: {
          fullText: 'Texto exato do segundo bloco.',
          segments: [],
          speakers: [],
        },
      },
    ];

    const merged = mergeTranscriptionChunks(input);
    expect(merged.fullText).toBe('Texto exato do primeiro bloco.\nTexto exato do segundo bloco.');
  });

  // J. Chunk vazio / input vazio
  it('J: should handle empty array or chunks with empty text gracefully', () => {
    expect(mergeTranscriptionChunks([])).toEqual({
      fullText: '',
      segments: [],
      speakers: [],
      summary: null,
      totalChunks: 0,
    });

    const emptyTextChunk: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: { fullText: '   ', segments: [], speakers: [] },
      },
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: { fullText: 'Conteúdo real.', segments: [], speakers: [] },
      },
    ];

    const merged = mergeTranscriptionChunks(emptyTextChunk);
    expect(merged.fullText).toBe('Conteúdo real.');
    expect(merged.totalChunks).toBe(2);
  });

  // K. Timeline regressiva: erro explícito
  it('K: should throw InvalidMergedTimelineError if word timestamps go backwards in time across chunks', () => {
    const regressiveInput: ChunkTranscriptionItem[] = [
      {
        chunkIndex: 0,
        startOffsetSeconds: 0,
        result: {
          fullText: 'Bloco um.',
          segments: [
            {
              id: 's1',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 100.0,
              endTime: 120.0,
              text: 'Bloco um.',
              confidence: 0.9,
              words: [{ word: 'um.', startTime: 110.0, endTime: 120.0, confidence: 0.9 }],
            },
          ],
          speakers: [],
        },
      },
      {
        chunkIndex: 1,
        startOffsetSeconds: 1500,
        result: {
          fullText: 'Bloco dois não ajustado para offset global.',
          segments: [
            {
              id: 's2',
              speakerId: 'spk:0',
              technicalLabel: 'spk:0',
              displayName: 'Falante 0',
              startTime: 5.0, // Regressivo em relação a 120s!
              endTime: 10.0,
              text: 'Bloco dois.',
              confidence: 0.9,
              words: [{ word: 'dois.', startTime: 5.0, endTime: 10.0, confidence: 0.9 }],
            },
          ],
          speakers: [],
        },
      },
    ];

    expect(() => mergeTranscriptionChunks(regressiveInput)).toThrow(
      InvalidMergedTimelineError
    );
  });
});
