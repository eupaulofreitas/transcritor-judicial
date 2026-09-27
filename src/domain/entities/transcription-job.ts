import {
  TranscriptionType,
  TranscriptionStatus,
  TranscriptionProgressStage,
} from '../enums/transcription-enums';
import { InvalidStateTransitionError } from '../errors/domain-errors';
import { isGenericSpeakerName } from '../formatting/time-format';

export interface AudioMetadata {
  fileName: string;
  durationSeconds: number;
  mimeType: string;
  fileSizeBytes: number;
  storageUri: string;
  channels: number;
  sampleRateHertz: number;
}

export interface DiarizationConfig {
  languageCode: string;
  enableSpeakerDiarization: boolean;
  minSpeakers: number;
  maxSpeakers: number;
}

export interface WordTimestamp {
  word: string;
  startTime: number;
  endTime: number;
  confidence: number;
}

export interface Speaker {
  speakerId: string;
  technicalLabel: string;
  displayName?: string;
  role?: string;
  notes?: string;
  manuallyConfirmed?: boolean;
  updatedAt?: Date;
  updatedBy?: string;
}

export interface TranscriptSegment {
  id: string;
  speakerId: string;
  technicalLabel: string;
  displayName?: string;
  role?: string;
  startTime: number;
  endTime: number;
  text: string;
  confidence: number;
  words?: WordTimestamp[];
  needsReview?: boolean;
}

export interface TranscriptionProgress {
  stage: TranscriptionProgressStage;
  percent: number;
  currentChunk?: number;
  totalChunks?: number;
  processedDurationSeconds?: number;
  totalDurationSeconds?: number;
  estimatedRemainingSeconds?: number | null;
  startedAt: Date;
  updatedAt: Date;
  message?: string;
}

export interface TranscriptionResult {
  fullText: string;
  segments: TranscriptSegment[];
  speakers: Speaker[];
  summary?: string | null;
}

export interface TranscriptionJobProps {
  id: string;
  userId: string;
  title: string;
  type: TranscriptionType;
  status: TranscriptionStatus;
  caseReference?: string | null;
  context?: string | null;
  eventDate?: string | null;
  audioMetadata?: AudioMetadata | null;
  diarizationConfig: DiarizationConfig;
  result?: TranscriptionResult | null;
  progress?: TranscriptionProgress | null;
  cancellationRequested?: boolean;
  deletionRequested?: boolean;
  errorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class TranscriptionJob {
  public readonly id: string;
  public readonly userId: string;
  public title: string;
  public type: TranscriptionType;
  public caseReference: string | null;
  public context: string | null;
  public eventDate: string | null;
  private _status: TranscriptionStatus;
  public audioMetadata: AudioMetadata | null;
  public diarizationConfig: DiarizationConfig;
  public result: TranscriptionResult | null;
  public progress: TranscriptionProgress | null;
  public cancellationRequested: boolean;
  public deletionRequested: boolean;
  public errorMessage: string | null;
  public readonly createdAt: Date;
  public updatedAt: Date;

  constructor(props: TranscriptionJobProps) {
    if (!props.userId || !props.userId.trim()) {
      throw new Error('O identificador de usuário (userId) é obrigatório.');
    }
    this.id = props.id;
    this.userId = props.userId;
    this.title = props.title;
    this.type = props.type;
    this.caseReference = props.caseReference ?? null;
    this.context = props.context ?? null;
    this.eventDate = props.eventDate ?? null;
    this._status = props.status;
    this.audioMetadata = props.audioMetadata ?? null;
    this.diarizationConfig = props.diarizationConfig;
    this.result = props.result ?? null;
    this.progress = props.progress ?? null;
    this.cancellationRequested = props.cancellationRequested ?? false;
    this.deletionRequested = props.deletionRequested ?? false;
    this.errorMessage = props.errorMessage ?? null;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
  }

  get status(): TranscriptionStatus {
    return this._status;
  }

  public updateStatus(newStatus: TranscriptionStatus, errorDetails?: string): void {
    const validTransitions: Record<TranscriptionStatus, TranscriptionStatus[]> = {
      pending: ['uploading', 'failed', 'cancelled'],
      uploading: ['uploaded', 'failed', 'cancelled'],
      uploaded: ['queued', 'processing', 'failed', 'cancelled'],
      queued: ['processing', 'failed', 'cancelled'],
      processing: ['completed', 'failed', 'cancelled'],
      completed: [],
      failed: ['pending', 'uploading', 'processing', 'queued'],
      cancelled: [],
    };

    const allowed = validTransitions[this._status];
    if (!allowed || !allowed.includes(newStatus)) {
      throw new InvalidStateTransitionError(this._status, newStatus);
    }

    this._status = newStatus;
    if (newStatus === 'failed') {
      this.errorMessage = errorDetails ?? 'Erro durante o processamento do áudio.';
    } else {
      this.errorMessage = null;
    }
    this.updatedAt = new Date();
  }

  public updateProgress(progress: TranscriptionProgress): void {
    this.progress = progress;
    this.updatedAt = new Date();
  }

  public requestCancellation(deletionRequested = false): void {
    this.cancellationRequested = true;
    if (deletionRequested) {
      this.deletionRequested = true;
    }
    if (
      this._status === 'pending' ||
      this._status === 'uploading' ||
      this._status === 'uploaded' ||
      this._status === 'queued'
    ) {
      this._status = 'cancelled';
    }
    this.updatedAt = new Date();
  }

  public attachResult(result: TranscriptionResult): void {
    this.result = result;
    this.updateStatus('completed');
  }

  public updateSpeaker(params: {
    speakerId: string;
    displayName?: string | null;
    role?: string | null;
    notes?: string | null;
    updatedBy?: string;
  }): void {
    if (!this.result) {
      return;
    }

    const speaker = this.result.speakers.find((s) => s.speakerId === params.speakerId);
    if (speaker) {
      if (params.displayName !== undefined) {
        const trimmed = params.displayName ? params.displayName.trim() : '';
        if (!trimmed || isGenericSpeakerName(trimmed, speaker.technicalLabel, speaker.speakerId)) {
          delete speaker.displayName;
        } else {
          speaker.displayName = trimmed;
        }
      }

      if (params.role !== undefined) {
        const trimmedRole = params.role ? params.role.trim() : '';
        speaker.role = trimmedRole || undefined;
      }

      if (params.notes !== undefined) {
        const trimmedNotes = params.notes ? params.notes.trim() : '';
        speaker.notes = trimmedNotes || undefined;
      }

      speaker.manuallyConfirmed = true;
      speaker.updatedAt = new Date();
      if (params.updatedBy) speaker.updatedBy = params.updatedBy;
    }

    for (const segment of this.result.segments) {
      if (segment.speakerId === params.speakerId) {
        if (params.displayName !== undefined) {
          const trimmed = params.displayName ? params.displayName.trim() : '';
          if (!trimmed || isGenericSpeakerName(trimmed, segment.technicalLabel, segment.speakerId)) {
            delete segment.displayName;
          } else {
            segment.displayName = trimmed;
          }
        }
        if (params.role !== undefined) {
          const trimmedRole = params.role ? params.role.trim() : '';
          segment.role = trimmedRole || undefined;
        }
      }
    }

    this.updatedAt = new Date();
  }

  public updateSpeakerDisplayName(speakerId: string, newDisplayName?: string | null): void {
    this.updateSpeaker({ speakerId, displayName: newDisplayName });
  }

  public toJSON(): TranscriptionJobProps {
    return {
      id: this.id,
      userId: this.userId,
      title: this.title,
      type: this.type,
      status: this._status,
      caseReference: this.caseReference,
      context: this.context,
      eventDate: this.eventDate,
      audioMetadata: this.audioMetadata,
      diarizationConfig: this.diarizationConfig,
      result: this.result,
      progress: this.progress,
      cancellationRequested: this.cancellationRequested,
      deletionRequested: this.deletionRequested,
      errorMessage: this.errorMessage,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}

