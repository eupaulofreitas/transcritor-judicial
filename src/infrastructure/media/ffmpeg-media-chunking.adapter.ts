import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import {
  MediaChunkingPort,
  ChunkMediaParams,
  MediaChunkSet,
  MediaChunk,
} from '@/application/ports/media-chunking.port';
import {
  DEFAULT_CHUNK_DURATION_SECONDS,
  TIMELINE_EPSILON_SECONDS,
} from '@/config/media-chunking';
import {
  InvalidChunkDurationError,
  ChunkingFailedError,
  ChunkProbeFailedError,
  InvalidChunkTimelineError,
  MediaNotFoundError,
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

export interface FFmpegChunkingAdapterOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  tempDir?: string;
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

export class FFmpegMediaChunkingAdapter implements MediaChunkingPort {
  private readonly ffmpegPath: string;
  private readonly ffprobePath: string;
  private readonly tempDir: string;

  constructor(options: FFmpegChunkingAdapterOptions = {}) {
    this.ffmpegPath = resolveFfmpegPath(options.ffmpegPath);
    this.ffprobePath = resolveFfprobePath(options.ffprobePath);
    this.tempDir =
      options.tempDir || path.join(os.tmpdir(), 'transcritor-media-chunks');
  }

  public async chunk(params: ChunkMediaParams): Promise<MediaChunkSet> {
    const { preparedMedia } = params;

    if (!preparedMedia?.filePath || !fs.existsSync(preparedMedia.filePath)) {
      throw new MediaNotFoundError(preparedMedia?.filePath);
    }

    const sourceDuration = preparedMedia.durationSeconds;
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
      throw new InvalidChunkDurationError(
        `Duração da mídia de origem inválida (${sourceDuration}s).`
      );
    }

    const chunkDuration =
      params.chunkDurationSeconds ?? DEFAULT_CHUNK_DURATION_SECONDS;
    if (!Number.isFinite(chunkDuration) || chunkDuration <= 0) {
      throw new InvalidChunkDurationError(
        `Duração alvo de chunk inválida (${chunkDuration}s).`
      );
    }

    // Caso A: Duração da mídia é menor ou igual ao tamanho do chunk.
    // Retorna 1 chunk virtual apontando para a mídia original sem transcodificação.
    if (sourceDuration <= chunkDuration + TIMELINE_EPSILON_SECONDS) {
      const singleChunk: MediaChunk = {
        chunkIndex: 0,
        filePath: preparedMedia.filePath,
        mimeType: preparedMedia.mimeType,
        startOffsetSeconds: 0,
        durationSeconds: sourceDuration,
        endOffsetSeconds: sourceDuration,
        isFinalChunk: true,
      };

      return {
        sourceDurationSeconds: sourceDuration,
        chunkDurationSeconds: chunkDuration,
        chunks: [singleChunk],
        cleanup: async () => {
          // No-op: o arquivo de entrada nunca deve ser apagado pelo chunking
        },
      };
    }

    // Caso B: Duração excede o tamanho alvo do chunk.
    // Gera múltiplos chunks em arquivos temporários FLAC lossless.
    await fs.promises.mkdir(this.tempDir, { recursive: true });
    const batchId = crypto.randomUUID();

    const chunkDefinitions = this.calculateChunkIntervals(
      sourceDuration,
      chunkDuration
    );

    const createdChunks: MediaChunk[] = [];
    const filesToCleanupOnFailure: string[] = [];

    try {
      for (const def of chunkDefinitions) {
        const chunkFileName = `chunk_${batchId}_${def.chunkIndex}.flac`;
        const chunkOutputPath = path.join(this.tempDir, chunkFileName);
        filesToCleanupOnFailure.push(chunkOutputPath);

        // FFmpeg slicing arguments:
        // -hide_banner, -loglevel error, -nostats: silenciam stdout/stderr prevenindo estouro de buffer
        // -y: overwrite
        // -ss <start>: input seeking antes do -i para seek rápido e eficiente em mídias longas (sem decodificar cumulativamente do início)
        // -accurate_seek: garante decodificação e descarte exato de amostras a partir do seek point prévio
        // -i: input file
        // -t <duration>: duração exata do trecho
        // -vn: descarta qualquer stream de vídeo
        // -c:a flac: codificação sem perdas (lossless) preservando taxa de amostragem e canais originais
        const ffmpegArgs = [
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostats',
          '-y',
          '-ss',
          def.start.toFixed(3),
          '-accurate_seek',
          '-i',
          preparedMedia.filePath,
          '-t',
          def.duration.toFixed(3),
          '-vn',
          '-c:a',
          'flac',
          chunkOutputPath,
        ];

        try {
          await this.executeProcess(this.ffmpegPath, ffmpegArgs);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          throw new ChunkingFailedError(
            `Erro ao extrair chunk ${def.chunkIndex} via ffmpeg: ${msg}`
          );
        }

        // Validação técnica pós-geração do chunk via FFprobe
        await this.validateGeneratedChunk(chunkOutputPath, def);

        createdChunks.push({
          chunkIndex: def.chunkIndex,
          filePath: chunkOutputPath,
          mimeType: 'audio/flac',
          startOffsetSeconds: def.start,
          durationSeconds: def.duration,
          endOffsetSeconds: def.start + def.duration,
          isFinalChunk: def.isFinal,
        });
      }

      // Validação global de integridade da timeline
      this.validateGlobalTimeline(createdChunks, sourceDuration);
    } catch (err) {
      // Em caso de falha em qualquer etapa, limpa imediatamente todos os chunks já gerados
      await Promise.all(
        filesToCleanupOnFailure.map(filePath => this.safeUnlink(filePath))
      );
      throw err;
    }

    let cleanedUp = false;
    const cleanup = async () => {
      if (cleanedUp) return;
      cleanedUp = true;
      await Promise.all(
        createdChunks.map(chunk => this.safeUnlink(chunk.filePath))
      );
    };

    return {
      sourceDurationSeconds: sourceDuration,
      chunkDurationSeconds: chunkDuration,
      chunks: createdChunks,
      cleanup,
    };
  }

  private calculateChunkIntervals(
    sourceDuration: number,
    chunkDuration: number
  ): Array<{
    chunkIndex: number;
    start: number;
    duration: number;
    isFinal: boolean;
  }> {
    const definitions: Array<{
      chunkIndex: number;
      start: number;
      duration: number;
      isFinal: boolean;
    }> = [];

    let currentStart = 0;
    let index = 0;

    while (currentStart < sourceDuration - TIMELINE_EPSILON_SECONDS) {
      const remaining = sourceDuration - currentStart;
      const duration = Math.min(chunkDuration, remaining);
      const isFinal =
        currentStart + duration >= sourceDuration - TIMELINE_EPSILON_SECONDS;

      definitions.push({
        chunkIndex: index,
        start: currentStart,
        duration,
        isFinal,
      });

      currentStart += duration;
      index++;
    }

    return definitions;
  }

  private async validateGeneratedChunk(
    chunkPath: string,
    expected: { chunkIndex: number; start: number; duration: number }
  ): Promise<void> {
    if (!fs.existsSync(chunkPath)) {
      throw new ChunkProbeFailedError(
        `Arquivo de chunk ${expected.chunkIndex} não foi criado no disco.`
      );
    }

    const stat = await fs.promises.stat(chunkPath);
    if (stat.size === 0) {
      throw new ChunkProbeFailedError(
        `Arquivo de chunk ${expected.chunkIndex} possui tamanho de 0 bytes.`
      );
    }

    const probeArgs = [
      '-v',
      'error',
      '-show_entries',
      'format=duration,format_name:stream=codec_name,codec_type,channels,sample_rate,duration',
      '-of',
      'json',
      chunkPath,
    ];

    let probeStdout: string;
    try {
      const result = await this.executeProcess(this.ffprobePath, probeArgs);
      probeStdout = result.stdout;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ChunkProbeFailedError(
        `Falha ao executar ffprobe no chunk ${expected.chunkIndex}: ${msg}`
      );
    }

    let parsed: FfprobeOutput;
    try {
      parsed = JSON.parse(probeStdout);
    } catch {
      throw new ChunkProbeFailedError(
        `JSON malformado retornado pelo ffprobe no chunk ${expected.chunkIndex}.`
      );
    }

    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const audioStreams = streams.filter(s => s.codec_type === 'audio');
    const videoStreams = streams.filter(s => s.codec_type === 'video');

    if (audioStreams.length === 0) {
      throw new ChunkProbeFailedError(
        `Chunk ${expected.chunkIndex} não contém fluxo de áudio.`
      );
    }

    if (videoStreams.length > 0) {
      throw new ChunkProbeFailedError(
        `Chunk ${expected.chunkIndex} contém stream de vídeo indevido.`
      );
    }

    const rawDuration = parsed.format?.duration || audioStreams[0]?.duration;
    const probeDuration = parseFloat(rawDuration || '0');
    if (!Number.isFinite(probeDuration) || probeDuration <= 0) {
      throw new ChunkProbeFailedError(
        `Duração inválida identificada no chunk ${expected.chunkIndex} (${probeDuration}s).`
      );
    }

    // A duração medida pelo ffprobe deve convergir com a duração solicitada dentro de margem razoável de frame FLAC (~100ms)
    const allowedTolerance = Math.max(TIMELINE_EPSILON_SECONDS, 0.1);
    const durationDelta = Math.abs(probeDuration - expected.duration);
    if (durationDelta > allowedTolerance) {
      throw new ChunkProbeFailedError(
        `Duração do chunk ${expected.chunkIndex} (${probeDuration.toFixed(3)}s) difere da esperada (${expected.duration.toFixed(3)}s, delta=${durationDelta.toFixed(3)}s > tolerância=${allowedTolerance}s).`
      );
    }

    const channels = audioStreams[0]?.channels ? Number(audioStreams[0].channels) : 0;
    const sampleRate = audioStreams[0]?.sample_rate ? Number(audioStreams[0].sample_rate) : 0;

    if (channels <= 0 || sampleRate <= 0) {
      throw new ChunkProbeFailedError(
        `Parâmetros de áudio inválidos no chunk ${expected.chunkIndex} (canais=${channels}, sampleRate=${sampleRate}).`
      );
    }
  }

  private validateGlobalTimeline(
    chunks: MediaChunk[],
    sourceDuration: number
  ): void {
    if (chunks.length === 0) {
      throw new InvalidChunkTimelineError('Nenhum chunk foi gerado.');
    }

    // A. Primeiro chunk deve iniciar exatamente em 0
    if (chunks[0].startOffsetSeconds !== 0) {
      throw new InvalidChunkTimelineError(
        `Primeiro chunk não inicia em zero (início: ${chunks[0].startOffsetSeconds}s).`
      );
    }

    let runningOffset = 0;

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];

      // E. Chunks ordenados consecutivamente
      if (c.chunkIndex !== i) {
        throw new InvalidChunkTimelineError(
          `Chunk no índice ${i} possui chunkIndex inconsistente (${c.chunkIndex}).`
        );
      }

      if (c.durationSeconds <= 0) {
        throw new InvalidChunkTimelineError(
          `Chunk ${i} possui duração menor ou igual a zero (${c.durationSeconds}s).`
        );
      }

      // B, C, D. Cada chunk deve iniciar exatamente onde o anterior terminou (sem gaps e sem overlaps)
      const offsetDelta = Math.abs(c.startOffsetSeconds - runningOffset);
      if (offsetDelta > TIMELINE_EPSILON_SECONDS) {
        if (c.startOffsetSeconds < runningOffset) {
          throw new InvalidChunkTimelineError(
            `Sobreposição detectada no chunk ${i} (início=${c.startOffsetSeconds}s, anteriorTerminou=${runningOffset}s).`
          );
        } else {
          throw new InvalidChunkTimelineError(
            `Lacuna detectada antes do chunk ${i} (início=${c.startOffsetSeconds}s, anteriorTerminou=${runningOffset}s).`
          );
        }
      }

      runningOffset = c.endOffsetSeconds;

      // Invariante de isFinalChunk
      if (i === chunks.length - 1) {
        if (!c.isFinalChunk) {
          throw new InvalidChunkTimelineError(
            `Último chunk (${i}) não está marcado com isFinalChunk=true.`
          );
        }
      } else {
        if (c.isFinalChunk) {
          throw new InvalidChunkTimelineError(
            `Chunk intermediário (${i}) está marcado indevidamente com isFinalChunk=true.`
          );
        }
      }
    }

    // F. Final do último chunk deve coincidir com a duração total da mídia
    const lastChunk = chunks[chunks.length - 1];
    const finalDelta = Math.abs(lastChunk.endOffsetSeconds - sourceDuration);
    if (finalDelta > TIMELINE_EPSILON_SECONDS) {
      throw new InvalidChunkTimelineError(
        `Fim da timeline (${lastChunk.endOffsetSeconds}s) diverge da duração da mídia original (${sourceDuration}s, delta=${finalDelta}s).`
      );
    }

    // G. Soma das durações deve coincidir com a duração da mídia de origem
    const totalDuration = chunks.reduce((acc, c) => acc + c.durationSeconds, 0);
    const sumDelta = Math.abs(totalDuration - sourceDuration);
    if (sumDelta > TIMELINE_EPSILON_SECONDS) {
      throw new InvalidChunkTimelineError(
        `Soma das durações dos chunks (${totalDuration}s) diverge da duração total da mídia (${sourceDuration}s, delta=${sumDelta}s).`
      );
    }
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
    } catch {
      // Ignora falhas de cleanup pontuais
    }
  }

  private executeProcess(
    command: string,
    args: string[]
  ): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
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
