import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  NEXT_PUBLIC_APP_NAME: z.string().default('Legal Transcriber Google'),
  // Google Cloud / Firebase / Gemini placeholder contracts (optional in foundation phase)
  GOOGLE_CLOUD_PROJECT: z.string().optional(),
  GCS_AUDIO_BUCKET: z.string().optional(),
  VERTEX_AI_LOCATION: z.string().default('us-central1'),
});

export type EnvConfig = z.infer<typeof EnvSchema>;

export function getEnvConfig(): EnvConfig {
  const result = EnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    GOOGLE_CLOUD_PROJECT: process.env.GOOGLE_CLOUD_PROJECT,
    GCS_AUDIO_BUCKET: process.env.GCS_AUDIO_BUCKET,
    VERTEX_AI_LOCATION: process.env.VERTEX_AI_LOCATION,
  });

  if (!result.success) {
    console.error('Invalid environment configuration:', result.error.format());
    throw new Error('Falha na validação das variáveis de ambiente.');
  }

  return result.data;
}

export const env = getEnvConfig();
