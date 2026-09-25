import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { FFmpegMediaChunkingAdapter } from '@/infrastructure/media/ffmpeg-media-chunking.adapter';
import { PreparedMedia } from '@/application/ports/media-preparation.port';
import {
  DEFAULT_CHUNK_DURATION_SECONDS,
} from '@/config/media-chunking';
import {
  ChunkingFailedError,
  ChunkProbeFailedError,
  InvalidChunkTimelineError,
  MediaNotFoundError,
} from '@/domain/errors/media-errors';

describe('FFmpegMediaChunkingAdapter', () => {
  let fixturesDir: string;
  let customTempDir: string;
  let adapter: FFmpegMediaChunkingAdapter;
  let ffmpegBinPath: string;
  let ffprobeBinPath: string;
  let short6sWavPath: string;
  let short1sWavPath: string;
  let multiToneWavPath: string;

  beforeAll(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ffmpegBinPath = require('@ffmpeg-installer/ffmpeg').path;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ffprobeBinPath = require('@ffprobe-installer/ffprobe').path;

    fixturesDir = path.join(os.tmpdir(), `media-chunk-fixtures-${Date.now()}`);
    customTempDir = path.join(os.tmpdir(), `media-chunk-temp-${Date.now()}`);
    fs.mkdirSync(fixturesDir, { recursive: true });
    fs.mkdirSync(customTempDir, { recursive: true });

    short6sWavPath = path.join(fixturesDir, 'tone_6s.wav');
    short1sWavPath = path.join(fixturesDir, 'tone_1s.wav');
    multiToneWavPath = path.join(fixturesDir, 'multitone_6s.wav');

    // 1. Synthetic 6.0s 48kHz mono WAV audio
    execFileSync(
      ffmpegBinPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:sample_rate=48000:duration=6.0',
        '-c:a',
        'pcm_s16le',
        short6sWavPath,
      ],
      { stdio: 'ignore' }
    );

    // 2. Synthetic 1.0s WAV audio
    execFileSync(
      ffmpegBinPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=1.0',
        short1sWavPath,
      ],
      { stdio: 'ignore' }
    );

    // 3. Multi-tone audio with audibly distinct boundary frequencies:
    // 0-2s: 440 Hz (A4), 2-4s: 880 Hz (A5), 4-6s: 1760 Hz (A6) at 48kHz mono PCM
    execFileSync(
      ffmpegBinPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=2.0',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=880:sample_rate=48000:duration=2.0',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1760:sample_rate=48000:duration=2.0',
        '-filter_complex',
        '[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]',
        '-map',
        '[out]',
        '-c:a',
        'pcm_s16le',
        multiToneWavPath,
      ],
      { stdio: 'ignore' }
    );

    adapter = new FFmpegMediaChunkingAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });
  });

  afterAll(() => {
    try {
      fs.rmSync(fixturesDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }
    try {
      fs.rmSync(customTempDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }
  });

  // A. Mídia 10 min (<= 1500s): 1 chunk virtual, sem arquivo derivado
  it('A: media <= 1500s (e.g. 600s / 10 min) returns a single virtual chunk pointing to original', async () => {
    const preparedMedia: PreparedMedia = {
      filePath: short1sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 600, // 10 minutes simulated
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({ preparedMedia });

    expect(chunkSet.sourceDurationSeconds).toBe(600);
    expect(chunkSet.chunkDurationSeconds).toBe(DEFAULT_CHUNK_DURATION_SECONDS);
    expect(chunkSet.chunks).toHaveLength(1);

    const chunk0 = chunkSet.chunks[0];
    expect(chunk0.chunkIndex).toBe(0);
    expect(chunk0.filePath).toBe(short1sWavPath);
    expect(chunk0.startOffsetSeconds).toBe(0);
    expect(chunk0.durationSeconds).toBe(600);
    expect(chunk0.endOffsetSeconds).toBe(600);
    expect(chunk0.isFinalChunk).toBe(true);

    // Calling cleanup must not delete the input file
    await chunkSet.cleanup();
    expect(fs.existsSync(short1sWavPath)).toBe(true);
  });

  // B. Mídia exatamente 25 min (1500s): 1 chunk
  it('B: media exactly 1500s (25 min) returns exactly 1 single chunk without transcoding', async () => {
    const preparedMedia: PreparedMedia = {
      filePath: short1sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 1500,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({ preparedMedia });

    expect(chunkSet.chunks).toHaveLength(1);
    expect(chunkSet.chunks[0].chunkIndex).toBe(0);
    expect(chunkSet.chunks[0].durationSeconds).toBe(1500);
    expect(chunkSet.chunks[0].isFinalChunk).toBe(true);

    await chunkSet.cleanup();
    expect(fs.existsSync(short1sWavPath)).toBe(true);
  });

  // C. Mídia 25 min + 1s (1501s): 2 chunks
  it('C: media 1501s (25m01s) calculates 2 chunks: [0, 1500) and [1500, 1501)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const intervals = (adapter as any).calculateChunkIntervals(1501, 1500);

    expect(intervals).toHaveLength(2);
    expect(intervals[0]).toEqual({ chunkIndex: 0, start: 0, duration: 1500, isFinal: false });
    expect(intervals[1]).toEqual({ chunkIndex: 1, start: 1500, duration: 1, isFinal: true });
  });

  // D. Mídia 50 min (3000s): 2 chunks
  it('D: media 3000s (50 min) calculates 2 exact chunks of 1500s each', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const intervals = (adapter as any).calculateChunkIntervals(3000, 1500);

    expect(intervals).toHaveLength(2);
    expect(intervals[0]).toEqual({ chunkIndex: 0, start: 0, duration: 1500, isFinal: false });
    expect(intervals[1]).toEqual({ chunkIndex: 1, start: 1500, duration: 1500, isFinal: true });
  });

  // E. Mídia 61min40s (3700s): 3 chunks (1500, 1500, 700)
  it('E: media 3700s calculates 3 chunks with the last chunk having exactly 700s', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const intervals = (adapter as any).calculateChunkIntervals(3700, 1500);

    expect(intervals).toHaveLength(3);
    expect(intervals[0]).toEqual({ chunkIndex: 0, start: 0, duration: 1500, isFinal: false });
    expect(intervals[1]).toEqual({ chunkIndex: 1, start: 1500, duration: 1500, isFinal: false });
    expect(intervals[2]).toEqual({ chunkIndex: 2, start: 3000, duration: 700, isFinal: true });
  });

  // F. Duração decimal: 3000.37s
  it('F: media with decimal duration (3000.37s) preserves decimal precision on the final chunk', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const intervals = (adapter as any).calculateChunkIntervals(3000.37, 1500);

    expect(intervals).toHaveLength(3);
    expect(intervals[0].duration).toBe(1500);
    expect(intervals[1].duration).toBe(1500);
    expect(intervals[2].start).toBe(3000);
    expect(intervals[2].duration).toBeCloseTo(0.37, 3);
    expect(intervals[2].isFinal).toBe(true);
  });

  // G, H, I, J. Validação global da timeline (ordem, sem gaps, sem overlaps)
  it('G-J: validateGlobalTimeline validates continuity, no gap, no overlap, and monotonic ordering', () => {
    const validChunks = [
      {
        chunkIndex: 0,
        filePath: 'c0.flac',
        mimeType: 'audio/flac',
        startOffsetSeconds: 0,
        durationSeconds: 1500,
        endOffsetSeconds: 1500,
        isFinalChunk: false,
      },
      {
        chunkIndex: 1,
        filePath: 'c1.flac',
        mimeType: 'audio/flac',
        startOffsetSeconds: 1500,
        durationSeconds: 1500,
        endOffsetSeconds: 3000,
        isFinalChunk: false,
      },
      {
        chunkIndex: 2,
        filePath: 'c2.flac',
        mimeType: 'audio/flac',
        startOffsetSeconds: 3000,
        durationSeconds: 700,
        endOffsetSeconds: 3700,
        isFinalChunk: true,
      },
    ];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => (adapter as any).validateGlobalTimeline(validChunks, 3700)).not.toThrow();

    // Gap detection
    const withGap = [
      { ...validChunks[0] },
      { ...validChunks[1], startOffsetSeconds: 1510 }, // 10s gap
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => (adapter as any).validateGlobalTimeline(withGap, 3000)).toThrow(
      InvalidChunkTimelineError
    );

    // Overlap detection
    const withOverlap = [
      { ...validChunks[0] },
      { ...validChunks[1], startOffsetSeconds: 1490 }, // 10s overlap
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => (adapter as any).validateGlobalTimeline(withOverlap, 3000)).toThrow(
      InvalidChunkTimelineError
    );
  });

  // K. Cleanup idempotente
  it('K: cleanup of generated chunk set removes all derived files and is idempotent', async () => {
    // Generate real chunks using local integration settings: 6s audio, chunk duration = 2s
    const preparedMedia: PreparedMedia = {
      filePath: short6sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({
      preparedMedia,
      chunkDurationSeconds: 2.0,
    });

    expect(chunkSet.chunks).toHaveLength(3);
    for (const chunk of chunkSet.chunks) {
      expect(fs.existsSync(chunk.filePath)).toBe(true);
    }

    // Call cleanup first time
    await chunkSet.cleanup();
    for (const chunk of chunkSet.chunks) {
      expect(fs.existsSync(chunk.filePath)).toBe(false);
    }

    // Call cleanup second time: must not throw (idempotent)
    await expect(chunkSet.cleanup()).resolves.toBeUndefined();

    // Original 6s file remains intact
    expect(fs.existsSync(short6sWavPath)).toBe(true);
  });

  // L & M. Falha no chunk: chunks anteriores são removidos e lança erro tipado
  it('L & M: when ffmpeg fails on chunk 2, previous chunk 1 is removed and ChunkingFailedError is thrown', async () => {
    const failAdapter = new FFmpegMediaChunkingAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    const preparedMedia: PreparedMedia = {
      filePath: short6sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    let callCount = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const origExecute = (failAdapter as any).executeProcess.bind(failAdapter);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (failAdapter as any).executeProcess = vi.fn().mockImplementation((cmd, args) => {
      callCount++;
      // Call 1: FFmpeg chunk 0 (succeeds)
      // Call 2: FFprobe chunk 0 (succeeds)
      // Call 3: FFmpeg chunk 1 (simulate failure)
      if (callCount === 3) {
        return Promise.reject(new Error('Simulated FFmpeg process crash on chunk 1'));
      }
      return origExecute(cmd, args);
    });

    await expect(
      failAdapter.chunk({
        preparedMedia,
        chunkDurationSeconds: 2.0,
      })
    ).rejects.toThrow(ChunkingFailedError);

    // Verify temp directory has no leftover chunk files
    const remainingFiles = fs.readdirSync(customTempDir).filter(f => f.startsWith('chunk_'));
    expect(remainingFiles).toHaveLength(0);
  });

  // N. Probe pós-chunk inválido: derivados são removidos e lança ChunkProbeFailedError
  it('N: when post-chunk probe reports invalid stream, all chunks are cleaned up and ChunkProbeFailedError is thrown', async () => {
    const failProbeAdapter = new FFmpegMediaChunkingAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    const preparedMedia: PreparedMedia = {
      filePath: short6sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    let callCount = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const origExecute = (failProbeAdapter as any).executeProcess.bind(failProbeAdapter);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (failProbeAdapter as any).executeProcess = vi.fn().mockImplementation((cmd, args) => {
      callCount++;
      // Call 2 is FFprobe for chunk 0
      if (callCount === 2) {
        // Return probe with no audio streams
        return Promise.resolve({
          stdout: JSON.stringify({ streams: [], format: { duration: '2.0' } }),
          stderr: '',
        });
      }
      return origExecute(cmd, args);
    });

    await expect(
      failProbeAdapter.chunk({
        preparedMedia,
        chunkDurationSeconds: 2.0,
      })
    ).rejects.toThrow(ChunkProbeFailedError);

    // All chunks cleaned up on failure
    const remainingFiles = fs.readdirSync(customTempDir).filter(f => f.startsWith('chunk_'));
    expect(remainingFiles).toHaveLength(0);
  });

  // O. Proteção contra command injection
  it('O: handles filenames with shell metacharacters safely via discrete arguments array', async () => {
    const maliciousName = "test; echo 'injection'; & calc.wav";
    const maliciousPath = path.join(fixturesDir, maliciousName);
    fs.copyFileSync(short6sWavPath, maliciousPath);

    try {
      const preparedMedia: PreparedMedia = {
        filePath: maliciousPath,
        mimeType: 'audio/wav',
        durationSeconds: 6.0,
        sourceType: 'audio',
        isDerived: false,
        channels: 1,
        sampleRate: 16000,
        cleanup: async () => {},
      };

      const chunkSet = await adapter.chunk({
        preparedMedia,
        chunkDurationSeconds: 2.0,
      });

      expect(chunkSet.chunks).toHaveLength(3);
      await chunkSet.cleanup();
    } finally {
      if (fs.existsSync(maliciousPath)) {
        fs.unlinkSync(maliciousPath);
      }
    }
  });

  // Section 28: Teste de integração local funcional completo
  it('Section 28: Local functional integration test: slices 6s audio into 3 chunks of 2s each', async () => {
    const preparedMedia: PreparedMedia = {
      filePath: short6sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({
      preparedMedia,
      chunkDurationSeconds: 2.0,
    });

    expect(chunkSet.sourceDurationSeconds).toBe(6.0);
    expect(chunkSet.chunkDurationSeconds).toBe(2.0);
    expect(chunkSet.chunks).toHaveLength(3);

    // Chunk 0: 0.0s to 2.0s
    expect(chunkSet.chunks[0].chunkIndex).toBe(0);
    expect(chunkSet.chunks[0].startOffsetSeconds).toBe(0.0);
    expect(chunkSet.chunks[0].durationSeconds).toBe(2.0);
    expect(chunkSet.chunks[0].endOffsetSeconds).toBe(2.0);
    expect(chunkSet.chunks[0].isFinalChunk).toBe(false);
    expect(chunkSet.chunks[0].mimeType).toBe('audio/flac');
    expect(fs.existsSync(chunkSet.chunks[0].filePath)).toBe(true);

    // Chunk 1: 2.0s to 4.0s
    expect(chunkSet.chunks[1].chunkIndex).toBe(1);
    expect(chunkSet.chunks[1].startOffsetSeconds).toBe(2.0);
    expect(chunkSet.chunks[1].durationSeconds).toBe(2.0);
    expect(chunkSet.chunks[1].endOffsetSeconds).toBe(4.0);
    expect(chunkSet.chunks[1].isFinalChunk).toBe(false);
    expect(fs.existsSync(chunkSet.chunks[1].filePath)).toBe(true);

    // Chunk 2: 4.0s to 6.0s (final)
    expect(chunkSet.chunks[2].chunkIndex).toBe(2);
    expect(chunkSet.chunks[2].startOffsetSeconds).toBe(4.0);
    expect(chunkSet.chunks[2].durationSeconds).toBe(2.0);
    expect(chunkSet.chunks[2].endOffsetSeconds).toBe(6.0);
    expect(chunkSet.chunks[2].isFinalChunk).toBe(true);
    expect(fs.existsSync(chunkSet.chunks[2].filePath)).toBe(true);

    // Cleanup derived chunks
    await chunkSet.cleanup();
    for (const chunk of chunkSet.chunks) {
      expect(fs.existsSync(chunk.filePath)).toBe(false);
    }
    // Original remains
    expect(fs.existsSync(short6sWavPath)).toBe(true);
  });

  // Non-existent file
  it('should throw MediaNotFoundError when prepared file does not exist', async () => {
    const missing: PreparedMedia = {
      filePath: path.join(fixturesDir, 'non-existent.flac'),
      mimeType: 'audio/flac',
      durationSeconds: 10,
      sourceType: 'audio',
      isDerived: true,
      channels: 1,
      sampleRate: 16000,
      cleanup: async () => {},
    };

    await expect(adapter.chunk({ preparedMedia: missing })).rejects.toThrow(MediaNotFoundError);
  });

  // Section 6: Teste de Integridade de Amostras (PCM bit-for-bit identity)
  it('Section 6: Decoded PCM samples from chunks recombined match original PCM bit-for-bit (Buffer.compare === 0)', async () => {
    const preparedMedia: PreparedMedia = {
      filePath: short6sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 48000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({
      preparedMedia,
      chunkDurationSeconds: 2.0,
    });

    expect(chunkSet.chunks).toHaveLength(3);

    // Decode original WAV to raw 16-bit mono PCM
    const origPcm = execFileSync(ffmpegBinPath, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostats',
      '-i',
      short6sWavPath,
      '-f',
      's16le',
      '-c:a',
      'pcm_s16le',
      'pipe:1',
    ]);

    // Decode each chunk FLAC to raw 16-bit mono PCM
    const chunkPcms = chunkSet.chunks.map(chunk =>
      execFileSync(ffmpegBinPath, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-i',
        chunk.filePath,
        '-f',
        's16le',
        '-c:a',
        'pcm_s16le',
        'pipe:1',
      ])
    );

    const recombinedPcm = Buffer.concat(chunkPcms);

    // Sample count verification (6.0s * 48000 samples/s * 2 bytes/sample = 576000 bytes)
    const expectedSampleCount = 6.0 * 48000;
    expect(origPcm.length).toBe(expectedSampleCount * 2);
    expect(recombinedPcm.length).toBe(origPcm.length);

    // Byte-for-byte identity check
    const cmp = Buffer.compare(origPcm, recombinedPcm);
    expect(cmp).toBe(0);

    // Cryptographic hash identity
    const origHash = crypto.createHash('sha256').update(origPcm).digest('hex');
    const recombinedHash = crypto.createHash('sha256').update(recombinedPcm).digest('hex');
    expect(recombinedHash).toBe(origHash);

    await chunkSet.cleanup();
  });

  // Section 8: Teste com Fronteira Audível (transição tonal na fronteira exata de 2.0s e 4.0s)
  it('Section 8: Audible tone boundaries (440Hz -> 880Hz -> 1760Hz) are preserved identically without sample loss or duplication', async () => {
    const preparedMedia: PreparedMedia = {
      filePath: multiToneWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 48000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({
      preparedMedia,
      chunkDurationSeconds: 2.0,
    });

    expect(chunkSet.chunks).toHaveLength(3);

    // Decode original multitone to raw PCM
    const origPcm = execFileSync(ffmpegBinPath, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostats',
      '-i',
      multiToneWavPath,
      '-f',
      's16le',
      '-c:a',
      'pcm_s16le',
      'pipe:1',
    ]);

    // Decode each chunk to raw PCM
    const chunkPcms = chunkSet.chunks.map(chunk =>
      execFileSync(ffmpegBinPath, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-i',
        chunk.filePath,
        '-f',
        's16le',
        '-c:a',
        'pcm_s16le',
        'pipe:1',
      ])
    );

    const recombinedPcm = Buffer.concat(chunkPcms);

    // Verify lengths match exactly
    expect(recombinedPcm.length).toBe(origPcm.length);

    // Verify bit-for-bit equality across boundaries
    expect(Buffer.compare(origPcm, recombinedPcm)).toBe(0);

    const origHash = crypto.createHash('sha256').update(origPcm).digest('hex');
    const recombinedHash = crypto.createHash('sha256').update(recombinedPcm).digest('hex');
    expect(recombinedHash).toBe(origHash);

    await chunkSet.cleanup();
  });

  // Verification of input seeking arguments order (-ss and -accurate_seek before -i)
  it('should pass -ss and -accurate_seek as input options before -i for efficient seeking', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const spy = vi.spyOn(adapter as any, 'executeProcess');

    const preparedMedia: PreparedMedia = {
      filePath: short6sWavPath,
      mimeType: 'audio/wav',
      durationSeconds: 6.0,
      sourceType: 'audio',
      isDerived: false,
      channels: 1,
      sampleRate: 48000,
      cleanup: async () => {},
    };

    const chunkSet = await adapter.chunk({
      preparedMedia,
      chunkDurationSeconds: 2.0,
    });

    // Calls: FFmpeg c0, FFprobe c0, FFmpeg c1, FFprobe c1, FFmpeg c2, FFprobe c2
    const ffmpegChunk1Call = spy.mock.calls.find(call => {
      const args = call[1] as string[];
      return args.includes('-ss') && args[args.indexOf('-ss') + 1] === '2.000';
    });

    expect(ffmpegChunk1Call).toBeDefined();
    const args = ffmpegChunk1Call![1] as string[];

    const ssIndex = args.indexOf('-ss');
    const accurateSeekIndex = args.indexOf('-accurate_seek');
    const iIndex = args.indexOf('-i');

    // Both -ss and -accurate_seek must appear BEFORE -i (input option)
    expect(ssIndex).toBeGreaterThan(-1);
    expect(accurateSeekIndex).toBeGreaterThan(-1);
    expect(iIndex).toBeGreaterThan(-1);
    expect(ssIndex).toBeLessThan(iIndex);
    expect(accurateSeekIndex).toBeLessThan(iIndex);

    await chunkSet.cleanup();
  });
});
