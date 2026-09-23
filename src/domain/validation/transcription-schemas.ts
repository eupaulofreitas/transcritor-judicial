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
  diarizationConfig: DiarizationConfigSchema.optional().default({
    languageCode: 'pt-BR',
    enableSpeakerDiarization: true,
    minSpeakers: 1,
    maxSpeakers: 6,
  }),
});

export const UpdateSpeakerDisplayNameSchema = z.object({
  speakerId: z.string().min(1, 'O identificador do falante é obrigatório'),
  displayName: z.string().trim().min(1, 'O nome de exibição não pode ser vazio').max(100),
});

export type CreateTranscriptionJobInput = z.input<typeof CreateTranscriptionJobSchema>;
export type CreateTranscriptionJobOutput = z.output<typeof CreateTranscriptionJobSchema>;
export type UpdateSpeakerDisplayNameInput = z.input<typeof UpdateSpeakerDisplayNameSchema>;
export type UpdateSpeakerDisplayNameOutput = z.output<typeof UpdateSpeakerDisplayNameSchema>;
