import {
  TranscriptionType,
  TranscriptionStatus,
  SpeakerRole,
  StatementCategory,
  LegalEntityType,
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

export interface TranscriptSegment {
  id: string;
  speakerTag: string;
  speakerRole: SpeakerRole;
  speakerName: string | null;
  startTime: number;
  endTime: number;
  text: string;
  confidence: number;
  words: WordTimestamp[];
}

export interface LegalEntity {
  name: string;
  type: LegalEntityType;
  mentionCount: number;
}

export interface KeyStatement {
  speakerTag: string;
  speakerRole: SpeakerRole;
  quote: string;
  timestamp: number;
  category: StatementCategory;
  relevanceScore: number;
}

export interface LegalAnalysis {
  summary: string;
  keyTopics: Array<{
    topic: string;
    timeRanges: Array<{ start: number; end: number }>;
  }>;
  entities: LegalEntity[];
  statements: KeyStatement[];
}

export interface SpeakerMapping {
  speakerTag: string;
  assignedRole: SpeakerRole;
  assignedName: string | null;
}

export interface TranscriptionResult {
  fullText: string;
  segments: TranscriptSegment[];
  detectedSpeakers: SpeakerMapping[];
  analysis: LegalAnalysis | null;
}

export interface TranscriptionJobProps {
  id: string;
  caseId?: string | null;
  caseNumber?: string | null;
  title: string;
  type: TranscriptionType;
  status: TranscriptionStatus;
  audioMetadata?: AudioMetadata | null;
  diarizationConfig: DiarizationConfig;
  result?: TranscriptionResult | null;
  errorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class TranscriptionJob {
  public readonly id: string;
  public readonly caseId: string | null;
  public readonly caseNumber: string | null;
  public title: string;
  public type: TranscriptionType;
  private _status: TranscriptionStatus;
  public audioMetadata: AudioMetadata | null;
  public diarizationConfig: DiarizationConfig;
  public result: TranscriptionResult | null;
  public errorMessage: string | null;
  public readonly createdAt: Date;
  public updatedAt: Date;

  constructor(props: TranscriptionJobProps) {
    this.id = props.id;
    this.caseId = props.caseId ?? null;
    this.caseNumber = props.caseNumber ?? null;
    this.title = props.title;
    this.type = props.type;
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
      this.errorMessage = errorDetails ?? 'Erro desconhecido durante o processamento.';
    } else {
      this.errorMessage = null;
    }
    this.updatedAt = new Date();
  }

  public attachResult(result: TranscriptionResult): void {
    this.result = result;
    this.updateStatus('completed');
  }

  public updateSpeakerRole(speakerTag: string, role: SpeakerRole, name?: string | null): void {
    if (!this.result) {
      return;
    }

    const speaker = this.result.detectedSpeakers.find(s => s.speakerTag === speakerTag);
    if (speaker) {
      speaker.assignedRole = role;
      if (name !== undefined) {
        speaker.assignedName = name;
      }
    }

    for (const segment of this.result.segments) {
      if (segment.speakerTag === speakerTag) {
        segment.speakerRole = role;
        if (name !== undefined) {
          segment.speakerName = name;
        }
      }
    }

    this.updatedAt = new Date();
  }

  public toJSON(): TranscriptionJobProps {
    return {
      id: this.id,
      caseId: this.caseId,
      caseNumber: this.caseNumber,
      title: this.title,
      type: this.type,
      status: this._status,
      audioMetadata: this.audioMetadata,
      diarizationConfig: this.diarizationConfig,
      result: this.result,
      errorMessage: this.errorMessage,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
