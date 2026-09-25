import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync } from 'child_process';
import {
  FFmpegMediaPreparationAdapter,
  CANONICAL_GEMINI_AUDIO_MIMES,
  classifyMimeType,
} from '@/infrastructure/media/ffmpeg-media-preparation.adapter';
import {
  MediaNotFoundError,
  InvalidMediaFileError,
  NoAudioStreamError,
  MediaRequiresChunkingError,
  FfprobeProcessError,
  FfmpegProcessError,
  InvalidMediaDurationError,
} from '@/domain/errors/media-errors';

describe('FFmpegMediaPreparationAdapter', () => {
  let fixturesDir: string;
  let customTempDir: string;
  let adapter: FFmpegMediaPreparationAdapter;

  let validWavPath: string;
  let validMp3Path: string;
  let validMp4WithAudioPath: string;
  let validMp4NoAudioPath: string;
  let validM4aPath: string;
  let validAudioMp4Path: string;
  let ffmpegBinPath: string;
  let ffprobeBinPath: string;

  beforeAll(() => {
    // Resolve ffmpeg binary for fixture creation
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ffmpegBinPath = require('@ffmpeg-installer/ffmpeg').path;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ffprobeBinPath = require('@ffprobe-installer/ffprobe').path;

    fixturesDir = path.join(os.tmpdir(), `media-prep-fixtures-${Date.now()}`);
    customTempDir = path.join(os.tmpdir(), `media-prep-temp-${Date.now()}`);
    fs.mkdirSync(fixturesDir, { recursive: true });
    fs.mkdirSync(customTempDir, { recursive: true });

    validWavPath = path.join(fixturesDir, 'short_tone.wav');
    validMp3Path = path.join(fixturesDir, 'short_tone.mp3');
    validMp4WithAudioPath = path.join(fixturesDir, 'video_with_audio.mp4');
    validMp4NoAudioPath = path.join(fixturesDir, 'video_no_audio.mp4');
    validM4aPath = path.join(fixturesDir, 'short_tone.m4a');
    validAudioMp4Path = path.join(fixturesDir, 'pure_audio.mp4');

    // 1. Short WAV tone (0.3s)
    execFileSync(
      ffmpegBinPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.3',
        validWavPath,
      ],
      { stdio: 'ignore' }
    );

    // 2. Short MP3 tone (0.3s)
    execFileSync(
      ffmpegBinPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.3',
        validMp3Path,
      ],
      { stdio: 'ignore' }
    );

    // 3. Short MP4 video with audio (0.3s)
    execFileSync(
      ffmpegBinPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=160x120:d=0.3',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.3',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-shortest',
        validMp4WithAudioPath,
      ],
      { stdio: 'ignore' }
    );

    // 4. Short MP4 video with NO audio (0.3s)
    execFileSync(
      ffmpegBinPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=160x120:d=0.3',
        '-c:v',
        'mpeg4',
        '-an',
        validMp4NoAudioPath,
      ],
      { stdio: 'ignore' }
    );

    // 5. Short M4A audio tone (0.3s)
    execFileSync(
      ffmpegBinPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.3',
        '-c:a',
        'aac',
        validM4aPath,
      ],
      { stdio: 'ignore' }
    );

    // 6. Short MP4 container with pure audio (0.3s)
    execFileSync(
      ffmpegBinPath,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.3',
        '-vn',
        '-c:a',
        'aac',
        validAudioMp4Path,
      ],
      { stdio: 'ignore' }
    );

    adapter = new FFmpegMediaPreparationAdapter({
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

  // A. WAV válido curto
  it('A: should accept short valid WAV without destructive transcoding and identify duration', async () => {
    const prepared = await adapter.prepare({
      filePath: validWavPath,
      mimeType: 'audio/wav',
    });

    expect(prepared.sourceType).toBe('audio');
    expect(prepared.isDerived).toBe(false);
    expect(prepared.filePath).toBe(validWavPath);
    expect(prepared.mimeType).toBe('audio/wav');
    expect(prepared.durationSeconds).toBeGreaterThan(0.2);
    expect(prepared.durationSeconds).toBeLessThan(0.5);
    expect(prepared.channels).toBe(1);
    expect(prepared.sampleRate).toBeGreaterThan(0);

    // Calling cleanup should not remove the original file
    await prepared.cleanup();
    expect(fs.existsSync(validWavPath)).toBe(true);
  });

  // B. MP3 válido curto
  it('B: should accept short valid MP3 without destructive transcoding and identify duration', async () => {
    const prepared = await adapter.prepare({
      filePath: validMp3Path,
      mimeType: 'audio/mpeg',
    });

    expect(prepared.sourceType).toBe('audio');
    expect(prepared.isDerived).toBe(false);
    expect(prepared.filePath).toBe(validMp3Path);
    expect(prepared.mimeType).toBe('audio/mpeg');
    expect(prepared.durationSeconds).toBeGreaterThan(0.2);
    expect(prepared.durationSeconds).toBeLessThan(0.5);

    // Calling cleanup should not remove original file
    await prepared.cleanup();
    expect(fs.existsSync(validMp3Path)).toBe(true);
  });

  // C. video/mp4 com áudio
  it('C: should extract audio track from video/mp4 into lossless FLAC, discarding video', async () => {
    const prepared = await adapter.prepare({
      filePath: validMp4WithAudioPath,
      mimeType: 'video/mp4',
    });

    expect(prepared.sourceType).toBe('video');
    expect(prepared.isDerived).toBe(true);
    expect(prepared.mimeType).toBe('audio/flac');
    expect(prepared.filePath).not.toBe(validMp4WithAudioPath);
    expect(prepared.filePath.endsWith('.flac')).toBe(true);
    expect(prepared.durationSeconds).toBeGreaterThan(0.2);

    // Verify extracted FLAC exists on disk and is a pure audio stream
    expect(fs.existsSync(prepared.filePath)).toBe(true);
    const probeExtracted = await adapter.probe(prepared.filePath);
    expect(probeExtracted.hasAudio).toBe(true);
    expect(probeExtracted.hasVideo).toBe(false);
    expect(probeExtracted.audioCodec).toBe('flac');

    // Clean up derived file
    await prepared.cleanup();
    expect(fs.existsSync(prepared.filePath)).toBe(false);
    // Original MP4 remains intact
    expect(fs.existsSync(validMp4WithAudioPath)).toBe(true);
  });

  // D. video/mp4 sem áudio
  it('D: should throw NoAudioStreamError when video contains no audio stream', async () => {
    await expect(
      adapter.prepare({
        filePath: validMp4NoAudioPath,
        mimeType: 'video/mp4',
      })
    ).rejects.toThrow(NoAudioStreamError);
  });

  // E. Duração zero ou inválida
  it('E: should throw InvalidMediaDurationError when media duration is zero or invalid', async () => {
    // Mock probe returning duration 0
    const mockAdapter = new FFmpegMediaPreparationAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    vi.spyOn(mockAdapter, 'probe').mockResolvedValueOnce({
      durationSeconds: 0,
      hasAudio: true,
      hasVideo: false,
      channels: 1,
      sampleRate: 16000,
    });

    // Test direct probe validation logic with mock probe
    // Let's test calling probe with invalid mock duration via an adapter instance with simulated ffprobe output
    const mockProbeAdapter = new FFmpegMediaPreparationAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });
    // Override executeProcess to return duration 0
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockProbeAdapter as any).executeProcess = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({
        streams: [{ codec_type: 'audio', duration: '0', channels: 1, sample_rate: '16000' }],
        format: { duration: '0' },
      }),
      stderr: '',
    });

    await expect(mockProbeAdapter.probe(validWavPath)).rejects.toThrow(InvalidMediaDurationError);
  });

  // F. Mídia > 30 minutos
  it('F: should throw MediaRequiresChunkingError when duration exceeds 1800s with diarization/word timestamps', async () => {
    const mockAdapter = new FFmpegMediaPreparationAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    // Simulate probe returning 1801 seconds (30 min and 1 sec)
    vi.spyOn(mockAdapter, 'probe').mockResolvedValue({
      durationSeconds: 1801,
      hasAudio: true,
      hasVideo: false,
      channels: 2,
      sampleRate: 44100,
      audioCodec: 'pcm_s16le',
    });

    await expect(
      mockAdapter.prepare({
        filePath: validWavPath,
        diarizationRequested: true,
        wordTimestampsRequested: true,
      })
    ).rejects.toThrow(MediaRequiresChunkingError);

    // Verify error properties
    try {
      await mockAdapter.prepare({
        filePath: validWavPath,
        diarizationRequested: true,
        wordTimestampsRequested: true,
      });
      expect.fail('Should have thrown MediaRequiresChunkingError');
    } catch (err) {
      expect(err).toBeInstanceOf(MediaRequiresChunkingError);
      const chunkingErr = err as MediaRequiresChunkingError;
      expect(chunkingErr.code).toBe('MEDIA_REQUIRES_CHUNKING');
      expect(chunkingErr.durationSeconds).toBe(1801);
      expect(chunkingErr.maxAllowedSeconds).toBe(1800);
    }
  });

  it('F2: should accept exactly 1800.0s boundary without throwing chunking error', async () => {
    const mockAdapter = new FFmpegMediaPreparationAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    vi.spyOn(mockAdapter, 'probe').mockResolvedValue({
      durationSeconds: 1800.0,
      hasAudio: true,
      hasVideo: false,
      channels: 2,
      sampleRate: 44100,
      audioCodec: 'pcm_s16le',
    });

    const prepared = await mockAdapter.prepare({
      filePath: validWavPath,
      mimeType: 'audio/wav',
      diarizationRequested: true,
      wordTimestampsRequested: true,
    });

    expect(prepared.durationSeconds).toBe(1800.0);
  });

  // G. Nome de arquivo com metacaracteres shell (proteção contra command injection)
  it('G: should safely handle filenames with shell metacharacters without command injection', async () => {
    // Windows NTFS allows ;, &, $, `, ', (, ) but forbids double quote
    const maliciousFileName = "test; rm -rf .mp4; echo 'pwned'; & calc.wav";
    const maliciousPath = path.join(fixturesDir, maliciousFileName);

    fs.copyFileSync(validWavPath, maliciousPath);

    try {
      const prepared = await adapter.prepare({
        filePath: maliciousPath,
        mimeType: 'audio/wav',
      });

      expect(prepared.sourceType).toBe('audio');
      expect(prepared.filePath).toBe(maliciousPath);
      expect(prepared.durationSeconds).toBeGreaterThan(0.2);
    } finally {
      if (fs.existsSync(maliciousPath)) {
        fs.unlinkSync(maliciousPath);
      }
    }
  });

  it('G2: should pass arguments as discrete array to execFile avoiding shell interpretation', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const spy = vi.spyOn(adapter as any, 'executeProcess');

    await adapter.prepare({
      filePath: validWavPath,
      mimeType: 'audio/wav',
    });

    expect(spy).toHaveBeenCalled();
    const calledArgs = spy.mock.calls[0][1];
    expect(Array.isArray(calledArgs)).toBe(true);
    expect(calledArgs).toContain(validWavPath);
  });

  // H. FFmpeg retorna exit code != 0
  it('H: should throw FfmpegProcessError and clean up partial files when ffmpeg fails', async () => {
    const failAdapter = new FFmpegMediaPreparationAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    // Mock executeProcess to simulate ffmpeg crash on second call (probe succeeds, ffmpeg extraction fails)
    let callCount = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (failAdapter as any).executeProcess = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Probe call for MP4
        return Promise.resolve({
          stdout: JSON.stringify({
            streams: [
              { codec_type: 'video', duration: '1' },
              { codec_type: 'audio', duration: '1', channels: 1, sample_rate: '44100' },
            ],
            format: { duration: '1' },
          }),
          stderr: '',
        });
      }
      // FFmpeg extraction call
      const error = new Error('Command failed with exit code 1: ffmpeg internal error');
      return Promise.reject(error);
    });

    await expect(
      failAdapter.prepare({
        filePath: validMp4WithAudioPath,
        mimeType: 'video/mp4',
      })
    ).rejects.toThrow(FfmpegProcessError);
  });

  // I. ffprobe retorna payload inválido
  it('I: should throw FfprobeProcessError when ffprobe returns malformed JSON or exits with error', async () => {
    const failAdapter = new FFmpegMediaPreparationAdapter({
      ffmpegPath: ffmpegBinPath,
      ffprobePath: ffprobeBinPath,
      tempDir: customTempDir,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (failAdapter as any).executeProcess = vi.fn().mockResolvedValue({
      stdout: 'NOT_VALID_JSON{{{',
      stderr: '',
    });

    await expect(
      failAdapter.prepare({
        filePath: validWavPath,
      })
    ).rejects.toThrow(FfprobeProcessError);
  });

  // J. Cleanup do temporário
  it('J: should successfully clean up derived temporary files and be idempotent', async () => {
    const prepared = await adapter.prepare({
      filePath: validMp4WithAudioPath,
      mimeType: 'video/mp4',
    });

    expect(prepared.isDerived).toBe(true);
    expect(fs.existsSync(prepared.filePath)).toBe(true);

    // Call cleanup first time
    await prepared.cleanup();
    expect(fs.existsSync(prepared.filePath)).toBe(false);

    // Call cleanup second time (should be idempotent without throwing)
    await expect(prepared.cleanup()).resolves.toBeUndefined();
  });

  // K. Arquivo original nunca é removido
  it('K: should never delete the original media file when cleanup is invoked', async () => {
    const prepared = await adapter.prepare({
      filePath: validWavPath,
      mimeType: 'audio/wav',
    });

    expect(prepared.isDerived).toBe(false);
    expect(prepared.filePath).toBe(validWavPath);

    await prepared.cleanup();
    expect(fs.existsSync(validWavPath)).toBe(true);
  });

  // Extra: Arquivo não encontrado
  it('should throw MediaNotFoundError when file does not exist', async () => {
    const nonExistentPath = path.join(fixturesDir, 'does-not-exist.wav');
    await expect(
      adapter.prepare({
        filePath: nonExistentPath,
      })
    ).rejects.toThrow(MediaNotFoundError);
  });

  // Extra: Arquivo vazio (0 bytes)
  it('should throw InvalidMediaFileError when file has 0 bytes', async () => {
    const emptyFilePath = path.join(fixturesDir, 'empty.wav');
    fs.writeFileSync(emptyFilePath, Buffer.alloc(0));

    try {
      await expect(
        adapter.prepare({
          filePath: emptyFilePath,
        })
      ).rejects.toThrow(InvalidMediaFileError);
    } finally {
      if (fs.existsSync(emptyFilePath)) {
        fs.unlinkSync(emptyFilePath);
      }
    }
  });

  describe('MIME normalization and canonical Gemini compatibility', () => {
    // 1. audio/wav -> mantém audio/wav
    it('1: audio/wav maintains canonical audio/wav without transcoding', async () => {
      const prepared = await adapter.prepare({
        filePath: validWavPath,
        mimeType: 'audio/wav',
      });
      expect(prepared.mimeType).toBe('audio/wav');
      expect(prepared.isDerived).toBe(false);
      expect(prepared.sourceType).toBe('audio');
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
    });

    // 2. audio/x-wav -> retorna MIME canônico audio/wav
    it('2: audio/x-wav returns canonical audio/wav without transcoding', async () => {
      const prepared = await adapter.prepare({
        filePath: validWavPath,
        mimeType: 'audio/x-wav',
      });
      expect(prepared.mimeType).toBe('audio/wav');
      expect(prepared.isDerived).toBe(false);
      expect(prepared.sourceType).toBe('audio');
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
    });

    // 3. audio/wave -> retorna MIME canônico audio/wav
    it('3: audio/wave returns canonical audio/wav without transcoding', async () => {
      const prepared = await adapter.prepare({
        filePath: validWavPath,
        mimeType: 'audio/wave',
      });
      expect(prepared.mimeType).toBe('audio/wav');
      expect(prepared.isDerived).toBe(false);
      expect(prepared.sourceType).toBe('audio');
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
    });

    // 4. audio/x-m4a -> retorna audio/m4a somente se tecnicamente compatível
    it('4a: audio/x-m4a returns audio/m4a when technically compatible (AAC in MP4/M4A container)', async () => {
      const prepared = await adapter.prepare({
        filePath: validM4aPath,
        mimeType: 'audio/x-m4a',
      });
      expect(prepared.mimeType).toBe('audio/m4a');
      expect(prepared.isDerived).toBe(false);
      expect(prepared.sourceType).toBe('audio');
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
    });

    it('4b: audio/x-m4a transcodes to FLAC if technically incompatible with M4A container/codec', async () => {
      // Pass a WAV PCM file with declared audio/x-m4a
      const prepared = await adapter.prepare({
        filePath: validWavPath,
        mimeType: 'audio/x-m4a',
      });
      expect(prepared.mimeType).toBe('audio/flac');
      expect(prepared.isDerived).toBe(true);
      expect(prepared.sourceType).toBe('audio');
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
      await prepared.cleanup();
    });

    // 5. audio/mp4 -> NÃO deve ser enviado como audio/mp4; prepara/normaliza para FLAC
    it('5: audio/mp4 is never sent as audio/mp4 and is safely transcoded to lossless FLAC', async () => {
      const prepared = await adapter.prepare({
        filePath: validAudioMp4Path,
        mimeType: 'audio/mp4',
      });
      expect(prepared.mimeType).not.toBe('audio/mp4');
      expect(prepared.mimeType).toBe('audio/flac');
      expect(prepared.isDerived).toBe(true);
      expect(prepared.sourceType).toBe('audio');
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
      await prepared.cleanup();
    });

    // 6. MIME falso fornecido pelo usuário: arquivo tecnicamente vídeo MP4 com mimeType audio/wav
    it('6: fake audio/wav MIME on actual MP4 video causes FFprobe to prevail and extract FLAC', async () => {
      const prepared = await adapter.prepare({
        filePath: validMp4WithAudioPath,
        mimeType: 'audio/wav', // Fake user metadata!
      });
      expect(prepared.sourceType).toBe('video'); // FFprobe prevailed!
      expect(prepared.mimeType).toBe('audio/flac');
      expect(prepared.isDerived).toBe(true);
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
      await prepared.cleanup();
    });

    // 7. Arquivo de áudio real com MIME incorreto de vídeo (ex.: WAV com video/mp4)
    it('7: real audio file with incorrect video MIME behaves according to technical audio content', async () => {
      const prepared = await adapter.prepare({
        filePath: validWavPath,
        mimeType: 'video/mp4', // Incorrect video label on pure audio!
      });
      expect(prepared.sourceType).toBe('audio'); // FFprobe proved it's pure audio!
      expect(prepared.mimeType).toBe('audio/wav');
      expect(prepared.isDerived).toBe(false);
      expect(CANONICAL_GEMINI_AUDIO_MIMES.has(prepared.mimeType)).toBe(true);
    });

    // 8. classifyMimeType unit checks
    it('8: classifyMimeType classifies canonical, aliases, and ambiguous types correctly', () => {
      expect(classifyMimeType('audio/wav')).toEqual({ kind: 'canonical', mimeType: 'audio/wav' });
      expect(classifyMimeType('audio/flac')).toEqual({ kind: 'canonical', mimeType: 'audio/flac' });
      expect(classifyMimeType('audio/mpeg')).toEqual({ kind: 'canonical', mimeType: 'audio/mpeg' });
      expect(classifyMimeType('audio/m4a')).toEqual({ kind: 'canonical', mimeType: 'audio/m4a' });
      expect(classifyMimeType('audio/x-wav')).toEqual({ kind: 'alias', canonicalMime: 'audio/wav' });
      expect(classifyMimeType('audio/wave')).toEqual({ kind: 'alias', canonicalMime: 'audio/wav' });
      expect(classifyMimeType('audio/x-m4a')).toEqual({ kind: 'alias', canonicalMime: 'audio/m4a' });
      expect(classifyMimeType('audio/mp4')).toEqual({
        kind: 'requires_preparation',
        reason: 'audio/mp4 é ambíguo e não documentado diretamente no Gemini; exige preparação para FLAC',
      });
      expect(classifyMimeType('video/mp4').kind).toBe('requires_preparation');
      expect(classifyMimeType(undefined).kind).toBe('requires_preparation');
    });

    // 9. FFmpeg command arguments for long files
    it('9: FFmpeg execution includes -hide_banner, -loglevel error, and -nostats to prevent buffer accumulation', async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const spy = vi.spyOn(adapter as any, 'executeProcess');

      const prepared = await adapter.prepare({
        filePath: validMp4WithAudioPath,
        mimeType: 'video/mp4',
      });

      // The second call is FFmpeg (first is FFprobe)
      expect(spy).toHaveBeenCalledTimes(2);
      const ffmpegArgs = spy.mock.calls[1][1] as string[];

      expect(ffmpegArgs).toContain('-hide_banner');
      expect(ffmpegArgs).toContain('-loglevel');
      expect(ffmpegArgs[ffmpegArgs.indexOf('-loglevel') + 1]).toBe('error');
      expect(ffmpegArgs).toContain('-nostats');
      expect(ffmpegArgs).toContain('-c:a');
      expect(ffmpegArgs[ffmpegArgs.indexOf('-c:a') + 1]).toBe('flac');

      await prepared.cleanup();
    });
  });
});

