import {
  TranscriptionType,
  TranscriptionStatus,
} from '../enums/transcription-enums';
import { InvalidStateTransitionError } from '../errors/domain-errors';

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
  displayName: string;
}

export interface TranscriptSegment {
  id: string;
  speakerId: string;
  technicalLabel: string;
  displayName: string;
  startTime: number;
  endTime: number;
  text: string;
  confidence: number;
  words?: WordTimestamp[];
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
  audioMetadata?: AudioMetadata | null;
  diarizationConfig: DiarizationConfig;
  result?: TranscriptionResult | null;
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
  private _status: TranscriptionStatus;
  public audioMetadata: AudioMetadata | null;
  public diarizationConfig: DiarizationConfig;
  public result: TranscriptionResult | null;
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
    this._status = props.status;
    this.audioMetadata = props.audioMetadata ?? null;
    this.diarizationConfig = props.diarizationConfig;
    this.result = props.result ?? null;
    this.errorMessage = props.errorMessage ?? null;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
  }

  get status(): TranscriptionStatus {
    return this._status;
  }

  public updateStatus(newStatus: TranscriptionStatus, errorDetails?: string): void {
    const validTransitions: Record<TranscriptionStatus, TranscriptionStatus[]> = {
      pending: ['uploading', 'failed'],
      uploading: ['uploaded', 'failed'],
      uploaded: ['processing', 'failed'],
      processing: ['completed', 'failed'],
      completed: [],
      failed: ['pending', 'uploading', 'processing'],
    };

    const allowed = validTransitions[this._status];
    if (!allowed.includes(newStatus)) {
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

  public attachResult(result: TranscriptionResult): void {
    this.result = result;
    this.updateStatus('completed');
  }

  public updateSpeakerDisplayName(speakerId: string, newDisplayName: string): void {
    if (!this.result) {
      return;
    }

    const trimmed = newDisplayName.trim();
    if (!trimmed) {
      return;
    }

    const speaker = this.result.speakers.find(s => s.speakerId === speakerId);
    if (speaker) {
      speaker.displayName = trimmed;
    }

    for (const segment of this.result.segments) {
      if (segment.speakerId === speakerId) {
        segment.displayName = trimmed;
      }
    }

    this.updatedAt = new Date();
  }

  public toJSON(): TranscriptionJobProps {
    return {
      id: this.id,
      userId: this.userId,
      title: this.title,
      type: this.type,
      status: this._status,
      caseReference: this.caseReference,
      audioMetadata: this.audioMetadata,
      diarizationConfig: this.diarizationConfig,
      result: this.result,
      errorMessage: this.errorMessage,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
