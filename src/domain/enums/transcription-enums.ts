export type TranscriptionType =
  | 'hearing'
  | 'deposition'
  | 'interrogation'
  | 'client_interview'
  | 'meeting'
  | 'other';

export type TranscriptionStatus =
  | 'pending'
  | 'uploading'
  | 'uploaded'
  | 'processing'
  | 'completed'
  | 'failed';

export type SpeakerRole =
  | 'judge'
  | 'prosecutor'
  | 'defense_lawyer'
  | 'plaintiff_lawyer'
  | 'witness'
  | 'defendant'
  | 'plaintiff'
  | 'expert'
  | 'clerk'
  | 'unknown';

export type StatementCategory =
  | 'confession'
  | 'contradiction'
  | 'allegation'
  | 'procedural_objection'
  | 'relevant_fact';

export type LegalEntityType =
  | 'person'
  | 'organization'
  | 'law'
  | 'process_number'
  | 'date'
  | 'location'
  | 'amount';
