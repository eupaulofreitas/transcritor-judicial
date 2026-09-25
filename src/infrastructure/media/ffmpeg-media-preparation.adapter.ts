import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import {
  MediaPreparationPort,
  PrepareMediaParams,
  PreparedMedia,
  MediaProbeResult,
} from '@/application/ports/media-preparation.port';
import {
  MediaNotFoundError,
  InvalidMediaFileError,
  NoAudioStreamError,
  MediaRequiresChunkingError,
  FfprobeProcessError,
  FfmpegProcessError,
  InvalidMediaDurationError,
} from '@/domain/errors/media-errors';

interface FfprobeStream {
  codec_name?: string;
  codec_type?: string;
  channels?: number;
  sample_rate?: string;
  duration?: string;
}

interface FfprobeFormat {
  format_name?: string;
  duration?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

export interface FFmpegAdapterOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  tempDir?: string;
}

/**
 * Canonical audio MIME types officially documented and supported by Gemini Transcribe.
 * Reference: https://ai.google.dev/gemini-api/docs/transcribe
 * Reference: https://ai.google.dev/gemini-api/docs/models/gemini-3.5-transcribe
 */
export const CANONICAL_GEMINI_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/mp3',
  'audio/aiff',
  'audio/aac',
  'audio/ogg',
  'audio/flac',
  'audio/mpeg',
  'audio/m4a',
  'audio/l16',
  'audio/opus',
  'audio/alaw',
  'audio/mulaw',
  'audio/webm',
]);

/**
 * Safe, unambiguous MIME aliases mapped to their canonical Gemini audio MIME type.
 * Ambiguous MIME types like 'audio/mp4' are intentionally omitted here.
 */
export const SAFE_MIME_ALIASES: Readonly<Record<string, string>> = {
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-pn-wav': 'audio/wav',
  'audio/x-m4a': 'audio/m4a',
  'audio/x-flac': 'audio/flac',
  'audio/x-aiff': 'audio/aiff',
};

export type MimeClassification =
  | { kind: 'canonical'; mimeType: string }
  | { kind: 'alias'; canonicalMime: string }
  | { kind: 'requires_preparation'; reason: string };

/**
 * Classifies a declared MIME type into canonical Gemini audio MIME,
 * normalizable safe alias, or media that requires preparation (e.g. FLAC extraction/transcoding).
 */
export function classifyMimeType(declaredMime?: string): MimeClassification {
  if (!declaredMime) {
    return { kind: 'requires_preparation', reason: 'MIME não declarado' };
  }
  const cleanMime = declaredMime.toLowerCase().split(';')[0].trim();

  // Explicit check for ambiguous audio/mp4 container
  if (cleanMime === 'audio/mp4') {
    return {
      kind: 'requires_preparation',
      reason: 'audio/mp4 é ambíguo e não documentado diretamente no Gemini; exige preparação para FLAC',
    };
  }

  if (CANONICAL_GEMINI_AUDIO_MIMES.has(cleanMime)) {
    return { kind: 'canonical', mimeType: cleanMime };
  }

  const aliasTarget = SAFE_MIME_ALIASES[cleanMime];
  if (aliasTarget) {
    return { kind: 'alias', canonicalMime: aliasTarget };
  }

  return {
    kind: 'requires_preparation',
    reason: `MIME "${cleanMime}" não é canônico nem alias direto suportado`,
  };
}


let defaultFfmpegPath: string | null = null;
let defaultFfprobePath: string | null = null;

function resolveFfmpegPath(overridePath?: string): string {
  if (overridePath) return overridePath;
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (defaultFfmpegPath) return defaultFfmpegPath;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const installer = require('@ffmpeg-installer/ffmpeg');
    if (installer?.path) {
      defaultFfmpegPath = installer.path;
      return installer.path;
    }
  } catch {
    // fallback to system binary
  }

  return 'ffmpeg';
}

function resolveFfprobePath(overridePath?: string): string {
  if (overridePath) return overridePath;
  if (process.env.FFPROBE_PATH) return process.env.FFPROBE_PATH;
  if (defaultFfprobePath) return defaultFfprobePath;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const installer = require('@ffprobe-installer/ffprobe');
    if (installer?.path) {
      defaultFfprobePath = installer.path;
      return installer.path;
    }
  } catch {
    // fallback to system binary
  }

  return 'ffprobe';
}

export class FFmpegMediaPreparationAdapter implements MediaPreparationPort {
  private readonly ffmpegPath: string;
  private readonly ffprobePath: string;
  private readonly tempDir: string;

  constructor(options: FFmpegAdapterOptions = {}) {
    this.ffmpegPath = resolveFfmpegPath(options.ffmpegPath);
    this.ffprobePath = resolveFfprobePath(options.ffprobePath);
    this.tempDir =
      options.tempDir || path.join(os.tmpdir(), 'transcritor-media-temp');
  }

  public async probe(filePath: string): Promise<MediaProbeResult> {
    this.validatePhysicalFile(filePath);

    const probeArgs = [
      '-v',
      'error',
      '-show_entries',
      'format=duration,format_name:stream=codec_name,codec_type,channels,sample_rate,duration',
      '-of',
      'json',
      filePath,
    ];

    let probeStdout: string;
    try {
      const result = await this.executeProcess(this.ffprobePath, probeArgs);
      probeStdout = result.stdout;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new FfprobeProcessError(msg);
    }

    let parsed: FfprobeOutput;
    try {
      parsed = JSON.parse(probeStdout);
    } catch {
      throw new FfprobeProcessError(
        'Resposta inválida do ffprobe (JSON malformado).'
      );
    }

    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const audioStreams = streams.filter(s => s.codec_type === 'audio');
    const videoStreams = streams.filter(s => s.codec_type === 'video');

    const hasAudio = audioStreams.length > 0;
    const hasVideo = videoStreams.length > 0;

    if (!hasAudio) {
      throw new NoAudioStreamError(
        'Nenhum fluxo de áudio identificado no arquivo de mídia.'
      );
    }

    const rawDuration = parsed.format?.duration || audioStreams[0]?.duration;
    const durationSeconds = parseFloat(rawDuration || '0');
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new InvalidMediaDurationError(
        'Duração da mídia é inválida ou menor/igual a zero.'
      );
    }

    const channels = audioStreams[0]?.channels
      ? Number(audioStreams[0].channels)
      : 1;
    const sampleRate = audioStreams[0]?.sample_rate
      ? Number(audioStreams[0].sample_rate)
      : 16000;
    const audioCodec = audioStreams[0]?.codec_name;
    const formatName = parsed.format?.format_name;

    return {
      durationSeconds,
      hasAudio,
      hasVideo,
      audioCodec,
      channels,
      sampleRate,
      formatName,
    };
  }

  public async prepare(params: PrepareMediaParams): Promise<PreparedMedia> {
    const probeResult = await this.probe(params.filePath);

    const diarization = params.diarizationRequested ?? true;
    const wordTimestamps = params.wordTimestampsRequested ?? true;
    const maxAllowedSeconds = params.maxAllowedDurationSeconds ?? 1800;

    // Strict 30-minute boundary check for verbatim diarization / word timestamps
    if (
      (diarization || wordTimestamps) &&
      probeResult.durationSeconds > maxAllowedSeconds
    ) {
      throw new MediaRequiresChunkingError(
        probeResult.durationSeconds,
        maxAllowedSeconds
      );
    }

    // 1. Technical probe MUST supersede untrusted client metadata.
    // If ffprobe identified ANY video stream, source is ALWAYS classified as video
    // and audio must be extracted into lossless FLAC, even if client declared an audio MIME.
    if (probeResult.hasVideo) {
      const prepared = await this.extractAudioToFlac({
        inputPath: params.filePath,
        probeResult,
        sourceType: 'video',
      });
      this.assertCanonicalGeminiMime(prepared.mimeType);
      return prepared;
    }

    // 2. Pure audio stream confirmed (hasAudio=true, hasVideo=false).
    // Determine whether media can pass directly without transcoding or requires FLAC preparation.
    const plan = this.resolveAudioPreparationPlan(params.mimeType, probeResult);

    if (plan.action === 'passthrough') {
      const prepared: PreparedMedia = {
        filePath: params.filePath,
        mimeType: plan.canonicalMime,
        durationSeconds: probeResult.durationSeconds,
        sourceType: 'audio',
        isDerived: false,
        channels: probeResult.channels,
        sampleRate: probeResult.sampleRate,
        cleanup: async () => {
          // No-op: original input file must NEVER be deleted
        },
      };
      this.assertCanonicalGeminiMime(prepared.mimeType);
      return prepared;
    }

    // 3. Audio requires preparation (transcoding to lossless FLAC).
    // Ambiguous containers (audio/mp4), non-canonical formats or codec mismatches are safely converted.
    const prepared = await this.extractAudioToFlac({
      inputPath: params.filePath,
      probeResult,
      sourceType: 'audio',
    });
    this.assertCanonicalGeminiMime(prepared.mimeType);
    return prepared;
  }

  private resolveAudioPreparationPlan(
    declaredMime: string | undefined,
    probeResult: MediaProbeResult
  ):
    | { action: 'passthrough'; canonicalMime: string }
    | { action: 'transcode_flac'; reason: string } {
    const classification = classifyMimeType(declaredMime);

    // If client supplied a video MIME (e.g. video/mp4) or empty, but FFprobe verified
    // there is NO video stream and YES audio stream, inspect technical stream directly.
    const isDeclaredVideoMime = declaredMime?.toLowerCase().trim().startsWith('video/');

    if (isDeclaredVideoMime || !declaredMime) {
      return this.inferPassthroughOrFlacFromProbe(probeResult);
    }

    // Explicit ambiguous check (such as audio/mp4)
    if (classification.kind === 'requires_preparation') {
      return {
        action: 'transcode_flac',
        reason: classification.reason,
      };
    }

    if (classification.kind === 'alias') {
      const targetMime = classification.canonicalMime;
      // Normalization of alias is ONLY valid if technically compatible with target format
      if (this.isTechnicallyCompatible(targetMime, probeResult)) {
        return { action: 'passthrough', canonicalMime: targetMime };
      }
      return {
        action: 'transcode_flac',
        reason: `Alias "${declaredMime}" não é tecnicamente compatível com ${targetMime}`,
      };
    }

    if (classification.kind === 'canonical') {
      const canonicalMime = classification.mimeType;
      if (this.isTechnicallyCompatible(canonicalMime, probeResult)) {
        return { action: 'passthrough', canonicalMime };
      }
      return {
        action: 'transcode_flac',
        reason: `MIME canônico "${canonicalMime}" diverge dos parâmetros técnicos da mídia`,
      };
    }

    return { action: 'transcode_flac', reason: 'Fallback seguro para FLAC' };
  }

  private isTechnicallyCompatible(
    targetMime: string,
    probe: MediaProbeResult
  ): boolean {
    const codec = probe.audioCodec?.toLowerCase() || '';
    const format = probe.formatName?.toLowerCase() || '';

    switch (targetMime) {
      case 'audio/wav':
        return codec.startsWith('pcm_') || format.includes('wav');
      case 'audio/mpeg':
      case 'audio/mp3':
        return codec === 'mp3' || format.includes('mp3');
      case 'audio/flac':
        return codec === 'flac' || format.includes('flac');
      case 'audio/ogg':
        return (
          ['opus', 'vorbis', 'flac'].includes(codec) ||
          format.includes('ogg')
        );
      case 'audio/webm':
        return (
          ['opus', 'vorbis'].includes(codec) &&
          (format.includes('webm') || format.includes('matroska'))
        );
      case 'audio/m4a':
      case 'audio/aac': {
        const isContainer =
          format.includes('m4a') ||
          format.includes('mp4') ||
          format.includes('mov');
        const isCodec = ['aac', 'alac'].includes(codec);
        return Boolean(isContainer && isCodec);
      }
      case 'audio/opus':
        return codec === 'opus';
      case 'audio/alaw':
        return codec === 'pcm_alaw' || codec === 'alaw';
      case 'audio/mulaw':
        return codec === 'pcm_mulaw' || codec === 'mulaw';
      case 'audio/aiff':
        return format.includes('aiff') || codec.includes('pcm_');
      case 'audio/l16':
        return codec === 'pcm_s16be' || codec === 'pcm_s16le';
      default:
        return false;
    }
  }

  private inferPassthroughOrFlacFromProbe(
    probe: MediaProbeResult
  ):
    | { action: 'passthrough'; canonicalMime: string }
    | { action: 'transcode_flac'; reason: string } {
    const codec = probe.audioCodec?.toLowerCase() || '';
    const format = probe.formatName?.toLowerCase() || '';

    if (codec.startsWith('pcm_') || format.includes('wav')) {
      return { action: 'passthrough', canonicalMime: 'audio/wav' };
    }
    if (codec === 'mp3' || format.includes('mp3')) {
      return { action: 'passthrough', canonicalMime: 'audio/mpeg' };
    }
    if (codec === 'flac' || format.includes('flac')) {
      return { action: 'passthrough', canonicalMime: 'audio/flac' };
    }
    if (format.includes('ogg') && ['opus', 'vorbis', 'flac'].includes(codec)) {
      return { action: 'passthrough', canonicalMime: 'audio/ogg' };
    }
    return {
      action: 'transcode_flac',
      reason: 'Container ou codec técnico não é canônico direto inequívoco; transcodificando para FLAC',
    };
  }

  private assertCanonicalGeminiMime(mimeType: string): void {
    if (!CANONICAL_GEMINI_AUDIO_MIMES.has(mimeType)) {
      throw new FfmpegProcessError(
        `MIME preparado "${mimeType}" não é um MIME canônico suportado pelo Gemini.`
      );
    }
  }

  private async extractAudioToFlac(options: {
    inputPath: string;
    probeResult: MediaProbeResult;
    sourceType: 'audio' | 'video';
  }): Promise<PreparedMedia> {
    const { inputPath, probeResult, sourceType } = options;

    await fs.promises.mkdir(this.tempDir, { recursive: true });
    const tempFileName = `prep_${crypto.randomUUID()}.flac`;
    const outputPath = path.join(this.tempDir, tempFileName);

    // FFmpeg arguments:
    // -hide_banner: suppress copyright, build options and library versions
    // -loglevel error: suppress progress/informational logs (prevents maxBuffer accumulation on 1-3h media)
    // -nostats: suppress periodic progress statistics on stderr
    // -y: overwrite output
    // -i: input file
    // -vn: drop any video stream
    // -c:a flac: encode audio to FLAC lossless
    // (no audio filters, no normalization, preserve sample rate & channels)
    const ffmpegArgs = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostats',
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-c:a',
      'flac',
      outputPath,
    ];

    try {
      await this.executeProcess(this.ffmpegPath, ffmpegArgs);
    } catch (err: unknown) {
      // Clean up partial output if any
      await this.safeUnlink(outputPath);
      const msg = err instanceof Error ? err.message : String(err);
      throw new FfmpegProcessError(msg);
    }

    // Verify derived file exists and is not empty
    try {
      const stat = await fs.promises.stat(outputPath);
      if (stat.size === 0) {
        await this.safeUnlink(outputPath);
        throw new FfmpegProcessError('Arquivo FLAC extraído possui 0 bytes.');
      }
    } catch (err) {
      if (err instanceof FfmpegProcessError) throw err;
      await this.safeUnlink(outputPath);
      throw new FfmpegProcessError('Arquivo FLAC derivado não foi gerado.');
    }

    let cleanedUp = false;
    const cleanup = async () => {
      if (cleanedUp) return;
      cleanedUp = true;
      await this.safeUnlink(outputPath);
    };

    return {
      filePath: outputPath,
      mimeType: 'audio/flac',
      durationSeconds: probeResult.durationSeconds,
      sourceType,
      isDerived: true,
      channels: probeResult.channels,
      sampleRate: probeResult.sampleRate,
      cleanup,
    };
  }

  private validatePhysicalFile(filePath: string): void {
    if (!filePath || typeof filePath !== 'string') {
      throw new MediaNotFoundError(filePath);
    }
    if (!fs.existsSync(filePath)) {
      throw new MediaNotFoundError(filePath);
    }
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        throw new InvalidMediaFileError(`O caminho "${filePath}" não é um arquivo.`);
      }
      if (stat.size === 0) {
        throw new InvalidMediaFileError('Arquivo de mídia vazio (0 bytes).');
      }
    } catch (err) {
      if (
        err instanceof MediaNotFoundError ||
        err instanceof InvalidMediaFileError
      ) {
        throw err;
      }
      throw new InvalidMediaFileError(
        `Falha ao verificar arquivo de mídia: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
    } catch {
      // Ignore cleanup error
    }
  }

  private inferMimeFromCodec(codec?: string): string | undefined {
    switch (codec) {
      case 'flac':
        return 'audio/flac';
      case 'pcm_s16le':
      case 'pcm_s24le':
      case 'pcm_s32le':
      case 'pcm_u8':
        return 'audio/wav';
      case 'mp3':
        return 'audio/mpeg';
      case 'aac':
        return 'audio/aac';
      case 'opus':
      case 'vorbis':
        return 'audio/ogg';
      default:
        return undefined;
    }
  }

  private executeProcess(
    command: string,
    args: string[]
  ): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      // Use child_process.execFile with arguments array to prevent command injection
      execFile(
        command,
        args,
        { maxBuffer: 15 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          if (error) {
            const enrichedError = Object.assign(error, { stdout, stderr });
            reject(enrichedError);
          } else {
            resolve({ stdout, stderr });
          }
        }
      );
    });
  }
}
