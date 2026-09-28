import { z } from 'zod';

export const TranscriptionTypeSchema = z.enum([
  'hearing',
  'deposition',
  'meeting',
  'interview',
  'general',
]);

export const DiarizationConfigSchema = z.object({
  languageCode: z.string().default('pt-BR'),
  enableSpeakerDiarization: z.boolean().default(true),
  minSpeakers: z.number().int().min(1).max(20).default(1),
  maxSpeakers: z.number().int().min(1).max(20).default(6),
});

export const CreateTranscriptionJobSchema = z.object({
  title: z.string().trim().min(3, 'O título deve ter no mínimo 3 caracteres').max(200),
  type: TranscriptionTypeSchema.default('general'),
  caseReference: z
    .string()
    .trim()
    .max(100, 'A referência identificadora pode ter no máximo 100 caracteres')
    .optional()
    .nullable(),
  context: z
    .string()
    .trim()
    .max(1000, 'O contexto pode ter no máximo 1000 caracteres')
    .optional()
    .nullable(),
  eventDate: z
    .string()
    .trim()
    .max(50, 'A data do evento pode ter no máximo 50 caracteres')
    .optional()
    .nullable(),
  diarizationConfig: DiarizationConfigSchema.optional().default({
    languageCode: 'pt-BR',
    enableSpeakerDiarization: true,
    minSpeakers: 1,
    maxSpeakers: 6,
  }),
});

export const UpdateSpeakerSchema = z.object({
  speakerId: z.string().min(1, 'O identificador do falante é obrigatório'),
  displayName: z
    .string()
    .trim()
    .max(100, 'O nome de exibição pode ter no máximo 100 caracteres')
    .optional()
    .nullable(),
  role: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const UpdateSpeakerDisplayNameSchema = UpdateSpeakerSchema;


export const RequestUploadUrlSchema = z.object({
  title: z.string().trim().min(3, 'O título deve ter no mínimo 3 caracteres').max(200),
  type: TranscriptionTypeSchema.default('general'),
  caseReference: z
    .string()
    .trim()
    .max(100, 'A referência identificadora pode ter no máximo 100 caracteres')
    .optional()
    .nullable(),
  context: z
    .string()
    .trim()
    .max(1000, 'O contexto pode ter no máximo 1000 caracteres')
    .optional()
    .nullable(),
  eventDate: z
    .string()
    .trim()
    .max(50, 'A data do evento pode ter no máximo 50 caracteres')
    .optional()
    .nullable(),
  originalFileName: z.string().trim().min(1, 'O nome do arquivo é obrigatório').max(255),
  mimeType: z.string().trim().min(1, 'O tipo MIME é obrigatório'),
  fileSizeBytes: z.number().int().positive('O tamanho do arquivo deve ser positivo'),
  diarizationConfig: DiarizationConfigSchema.optional().default({
    languageCode: 'pt-BR',
    enableSpeakerDiarization: true,
    minSpeakers: 1,
    maxSpeakers: 6,
  }),
  includeVisualDescription: z.boolean().optional().default(false),
});

export const ConfirmUploadSchema = z.object({
  transcriptionId: z.string().min(1, 'O identificador da transcrição é obrigatório'),
});

export const ProcessTranscriptionTaskSchema = z.object({
  transcriptionId: z.string().trim().min(1, 'O identificador da transcrição é obrigatório'),
  userId: z.string().trim().min(1, 'O identificador do usuário é obrigatório'),
  jobType: z.string().trim().min(1, 'O tipo de trabalho é obrigatório'),
  version: z.string().trim().optional().default('1.0'),
});

export type CreateTranscriptionJobInput = z.input<typeof CreateTranscriptionJobSchema>;
export type CreateTranscriptionJobOutput = z.output<typeof CreateTranscriptionJobSchema>;
export type UpdateSpeakerDisplayNameInput = z.input<typeof UpdateSpeakerDisplayNameSchema>;
export type UpdateSpeakerDisplayNameOutput = z.output<typeof UpdateSpeakerDisplayNameSchema>;
export type RequestUploadUrlInput = z.input<typeof RequestUploadUrlSchema>;
export type RequestUploadUrlOutput = z.output<typeof RequestUploadUrlSchema>;
export type ConfirmUploadInput = z.input<typeof ConfirmUploadSchema>;
export type ConfirmUploadOutput = z.output<typeof ConfirmUploadSchema>;
export type ProcessTranscriptionTaskInput = z.input<typeof ProcessTranscriptionTaskSchema>;
export type ProcessTranscriptionTaskOutput = z.output<typeof ProcessTranscriptionTaskSchema>;
