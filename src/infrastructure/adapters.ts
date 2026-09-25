import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';
import { AudioStoragePort } from '@/application/ports/audio-storage.port';
import { JobQueuePort } from '@/application/ports/job-queue.port';
import { defaultTranscriptionRepository } from '@/infrastructure/repositories/in-memory-transcription.repository';
import { FirestoreTranscriptionRepository } from '@/infrastructure/repositories/firestore-transcription.repository';
import { GCSAudioStorageAdapter } from '@/infrastructure/storage/gcs-audio-storage.adapter';
import { InMemoryAudioStorageAdapter } from '@/infrastructure/storage/in-memory-audio-storage.adapter';
import { CloudTasksJobQueueAdapter } from '@/infrastructure/queue/cloud-tasks-job-queue.adapter';
import { defaultJobQueue } from '@/infrastructure/queue/in-memory-job-queue.adapter';

import { MediaPreparationPort } from '@/application/ports/media-preparation.port';
import { FFmpegMediaPreparationAdapter } from '@/infrastructure/media/ffmpeg-media-preparation.adapter';
import { MediaChunkingPort } from '@/application/ports/media-chunking.port';
import { FFmpegMediaChunkingAdapter } from '@/infrastructure/media/ffmpeg-media-chunking.adapter';
import { SpeechToTextPort } from '@/application/ports/speech-to-text.port';
import { GeminiSpeechToTextAdapter } from '@/infrastructure/ai/gemini-speech-to-text.adapter';

let transcriptionRepository: TranscriptionRepositoryPort | null = null;
let audioStorage: AudioStoragePort | null = null;
let jobQueue: JobQueuePort | null = null;
let mediaPreparation: MediaPreparationPort | null = null;
let mediaChunking: MediaChunkingPort | null = null;
let speechToText: SpeechToTextPort | null = null;


export const defaultInMemoryAudioStorage = new InMemoryAudioStorageAdapter();

export function getTranscriptionRepository(): TranscriptionRepositoryPort {
  if (transcriptionRepository) {
    return transcriptionRepository;
  }

  const hasGcpProject = Boolean(
    process.env.GCP_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );

  // In production or when GCP credentials/project are explicitly configured
  if (hasGcpProject && (process.env.NODE_ENV === 'production' || process.env.USE_REAL_GCP === 'true')) {
    try {
      transcriptionRepository = new FirestoreTranscriptionRepository();
      return transcriptionRepository;
    } catch (err) {
      console.warn('Falha ao instanciar FirestoreTranscriptionRepository, usando fallback in-memory:', err);
    }
  }

  transcriptionRepository = defaultTranscriptionRepository;
  return transcriptionRepository;
}

export function getAudioStorage(): AudioStoragePort {
  if (audioStorage) {
    return audioStorage;
  }

  if (process.env.GCS_AUDIO_BUCKET && (process.env.NODE_ENV === 'production' || process.env.USE_REAL_GCP === 'true')) {
    try {
      audioStorage = new GCSAudioStorageAdapter();
      return audioStorage;
    } catch (err) {
      console.warn('Falha ao instanciar GCSAudioStorageAdapter, usando fallback in-memory:', err);
    }
  }

  audioStorage = defaultInMemoryAudioStorage;
  return audioStorage;
}

export function getJobQueue(): JobQueuePort {
  if (jobQueue) {
    return jobQueue;
  }

  if (process.env.WORKER_URL && (process.env.NODE_ENV === 'production' || process.env.USE_REAL_GCP === 'true')) {
    try {
      jobQueue = new CloudTasksJobQueueAdapter();
      return jobQueue;
    } catch (err) {
      console.warn('Falha ao instanciar CloudTasksJobQueueAdapter, usando fallback in-memory:', err);
    }
  }

  jobQueue = defaultJobQueue;
  return jobQueue;
}

export function getMediaPreparation(): MediaPreparationPort {
  if (mediaPreparation) {
    return mediaPreparation;
  }
  mediaPreparation = new FFmpegMediaPreparationAdapter();
  return mediaPreparation;
}

export function getMediaChunking(): MediaChunkingPort {
  if (mediaChunking) {
    return mediaChunking;
  }
  mediaChunking = new FFmpegMediaChunkingAdapter();
  return mediaChunking;
}

export function getSpeechToText(): SpeechToTextPort {
  if (speechToText) {
    return speechToText;
  }
  speechToText = new GeminiSpeechToTextAdapter();
  return speechToText;
}

export function setTranscriptionRepositoryForTesting(adapter: TranscriptionRepositoryPort | null): void {
  transcriptionRepository = adapter;
}

export function setAudioStorageForTesting(adapter: AudioStoragePort | null): void {
  audioStorage = adapter;
}

export function setMediaPreparationForTesting(adapter: MediaPreparationPort | null): void {
  mediaPreparation = adapter;
}

export function setMediaChunkingForTesting(adapter: MediaChunkingPort | null): void {
  mediaChunking = adapter;
}

export function setSpeechToTextForTesting(adapter: SpeechToTextPort | null): void {
  speechToText = adapter;
}



