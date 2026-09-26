export type TranscriptionType =
  | 'hearing'
  | 'deposition'
  | 'meeting'
  | 'interview'
  | 'general';

export type TranscriptionStatus =
  | 'pending'
  | 'uploading'
  | 'uploaded'
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type TranscriptionProgressStage =
  | 'queued'
  | 'downloading'
  | 'preparing'
  | 'chunking'
  | 'transcribing'
  | 'consolidating'
  | 'saving'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type StandardSpeakerRole =
  | 'Magistrado(a)'
  | 'Advogado(a)'
  | 'Parte'
  | 'Testemunha'
  | 'Perito(a)'
  | 'Ministério Público'
  | 'Servidor(a)'
  | 'Intérprete'
  | 'Outro';

