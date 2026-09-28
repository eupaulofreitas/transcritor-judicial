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
import { TranscriptionExecutionPort } from '@/application/ports/transcription-execution.port';
import { CloudRunJobsTranscriptionExecutionAdapter } from '@/infrastructure/execution/cloud-run-jobs-execution.adapter';
import { InMemoryTranscriptionExecutionAdapter } from '@/infrastructure/execution/in-memory-transcription-execution.adapter';
import { TranscriptionLeasePort } from '@/application/ports/transcription-lease.port';
import { FirestoreTranscriptionLeaseAdapter } from '@/infrastructure/lease/firestore-transcription-lease.adapter';
import { InMemoryTranscriptionLeaseAdapter } from '@/infrastructure/lease/in-memory-transcription-lease.adapter';
import { VisualDescriptionPort } from '@/application/ports/visual-description.port';
import { GeminiVisualDescriptionAdapter } from '@/infrastructure/ai/gemini-visual-description.adapter';

let transcriptionRepository: TranscriptionRepositoryPort | null = null;
let audioStorage: AudioStoragePort | null = null;
let jobQueue: JobQueuePort | null = null;
let mediaPreparation: MediaPreparationPort | null = null;
let mediaChunking: MediaChunkingPort | null = null;
let speechToText: SpeechToTextPort | null = null;
let transcriptionExecution: TranscriptionExecutionPort | null = null;
let transcriptionLease: TranscriptionLeasePort | null = null;
let visualDescription: VisualDescriptionPort | null = null;

export const defaultInMemoryVisualDescription: VisualDescriptionPort = {
  describeVideo: async () => [],
};

export const defaultInMemoryAudioStorage = new InMemoryAudioStorageAdapter();
export const defaultInMemoryExecution = new InMemoryTranscriptionExecutionAdapter();
export const defaultInMemoryLease = new InMemoryTranscriptionLeaseAdapter(defaultTranscriptionRepository);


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

export function getTranscriptionExecution(): TranscriptionExecutionPort {
  if (transcriptionExecution) {
    return transcriptionExecution;
  }

  const jobName = process.env.CLOUD_RUN_JOB_NAME || process.env.TRANSCRIPTION_JOB_NAME;
  const projectId =
    process.env.GCP_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID;
  const location =
    process.env.CLOUD_RUN_LOCATION ||
    process.env.GCP_REGION ||
    'southamerica-east1';

  if (
    jobName &&
    projectId &&
    (process.env.NODE_ENV === 'production' || process.env.USE_REAL_GCP === 'true')
  ) {
    try {
      transcriptionExecution = new CloudRunJobsTranscriptionExecutionAdapter({
        projectId,
        location,
        jobName,
      });
      return transcriptionExecution;
    } catch (err) {
      console.warn(
        'Falha ao instanciar CloudRunJobsTranscriptionExecutionAdapter, usando fallback in-memory:',
        err
      );
    }
  }

  transcriptionExecution = defaultInMemoryExecution;
  return transcriptionExecution;
}

export function setTranscriptionExecutionForTesting(
  adapter: TranscriptionExecutionPort | null
): void {
  transcriptionExecution = adapter;
}

export function getTranscriptionLease(): TranscriptionLeasePort {
  if (transcriptionLease) {
    return transcriptionLease;
  }

  const hasGcpProject = Boolean(
    process.env.GCP_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );

  if (
    hasGcpProject &&
    (process.env.NODE_ENV === 'production' || process.env.USE_REAL_GCP === 'true')
  ) {
    try {
      transcriptionLease = new FirestoreTranscriptionLeaseAdapter();
      return transcriptionLease;
    } catch (err) {
      console.warn(
        'Falha ao instanciar FirestoreTranscriptionLeaseAdapter, usando fallback in-memory:',
        err
      );
    }
  }

  transcriptionLease = defaultInMemoryLease;
  return transcriptionLease;
}

export function setTranscriptionLeaseForTesting(
  adapter: TranscriptionLeasePort | null
): void {
  transcriptionLease = adapter;
}

export function getVisualDescription(): VisualDescriptionPort {
  if (visualDescription) {
    return visualDescription;
  }

  const hasApiKey = Boolean(process.env.GEMINI_API_KEY);
  if (hasApiKey || process.env.NODE_ENV === 'production' || process.env.USE_REAL_GCP === 'true') {
    try {
      visualDescription = new GeminiVisualDescriptionAdapter();
      return visualDescription;
    } catch (err) {
      console.warn('Falha ao instanciar GeminiVisualDescriptionAdapter, usando fallback:', err);
    }
  }

  visualDescription = defaultInMemoryVisualDescription;
  return visualDescription;
}

export function setVisualDescriptionForTesting(adapter: VisualDescriptionPort | null): void {
  visualDescription = adapter;
}
