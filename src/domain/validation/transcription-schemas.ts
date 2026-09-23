import { z } from 'zod';

export function normalizeProcessNumber(value: string): string {
  return value.replace(/\D/g, '');
}

export function formatCnjProcessNumber(digits: string): string {
  const clean = normalizeProcessNumber(digits);
  if (clean.length !== 20) {
    return clean;
  }
  return `${clean.slice(0, 7)}-${clean.slice(7, 9)}.${clean.slice(9, 13)}.${clean.slice(13, 14)}.${clean.slice(14, 16)}.${clean.slice(16, 20)}`;
}

/**
 * Validates a Brazilian CNJ Process Number using Modulo 97 Base 10
 * Standard: Resolution CNJ nº 65/2008 / ISO 7064
 * Format: NNNNNNN-DD.AAAA.J.TR.OOOO (20 numeric digits)
 */
export function validateCnjProcessNumber(value: string): boolean {
  const digits = normalizeProcessNumber(value);
  if (digits.length !== 20) {
    return false;
  }

  // Reject sequence of identical characters
  if (/^(\d)\1{19}$/.test(digits)) {
    return false;
  }

  const nnnnnnn = digits.slice(0, 7);
  const dd = digits.slice(7, 9);
  const aaaa = digits.slice(9, 13);
  const j = digits.slice(13, 14);
  const tr = digits.slice(14, 16);
  const oooo = digits.slice(16, 20);

  // Rearrangement according to CNJ Res. 65/2008:
  // NNNNNNNAAAAJTROOOO00 mod 97 => remainder R
  // Check digits = 98 - (R mod 97)
  const rearranged = `${nnnnnnn}${aaaa}${j}${tr}${oooo}${dd}`;

  try {
    const numericVal = BigInt(rearranged);
    return numericVal % 97n === 1n;
  } catch {
    return false;
  }
}

export const TranscriptionTypeSchema = z.enum([
  'hearing',
  'deposition',
  'interrogation',
  'client_interview',
  'meeting',
  'other',
]);

export const SpeakerRoleSchema = z.enum([
  'judge',
  'prosecutor',
  'defense_lawyer',
  'plaintiff_lawyer',
  'witness',
  'defendant',
  'plaintiff',
  'expert',
  'clerk',
  'unknown',
]);

export const DiarizationConfigSchema = z.object({
  languageCode: z.string().default('pt-BR'),
  enableSpeakerDiarization: z.boolean().default(true),
  minSpeakers: z.number().int().min(1).max(20).default(1),
  maxSpeakers: z.number().int().min(1).max(20).default(6),
});

export const CreateTranscriptionJobSchema = z.object({
  title: z.string().trim().min(3, 'O título deve ter no mínimo 3 caracteres').max(200),
  type: TranscriptionTypeSchema.default('hearing'),
  caseId: z.string().uuid().optional().nullable(),
  caseNumber: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine(
      val => {
        if (!val) return true;
        const normalized = normalizeProcessNumber(val);
        // If it looks like a 20-digit CNJ number, validate checksum
        if (normalized.length === 20) {
          return validateCnjProcessNumber(val);
        }
        // Administrative or other numbers: at least 3 chars
        return normalized.length >= 3;
      },
      {
        message: 'Número do processo CNJ inválido ou formato inconsistente.',
      }
    ),
  diarizationConfig: DiarizationConfigSchema.optional().default({
    languageCode: 'pt-BR',
    enableSpeakerDiarization: true,
    minSpeakers: 1,
    maxSpeakers: 6,
  }),
});

export const UpdateSpeakerMappingSchema = z.object({
  speakerTag: z.string().min(1),
  assignedRole: SpeakerRoleSchema,
  assignedName: z.string().trim().max(100).optional().nullable(),
});

export type CreateTranscriptionJobInput = z.input<typeof CreateTranscriptionJobSchema>;
export type CreateTranscriptionJobOutput = z.output<typeof CreateTranscriptionJobSchema>;
export type UpdateSpeakerMappingInput = z.input<typeof UpdateSpeakerMappingSchema>;
export type UpdateSpeakerMappingOutput = z.output<typeof UpdateSpeakerMappingSchema>;
