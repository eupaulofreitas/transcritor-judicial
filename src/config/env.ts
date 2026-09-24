import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.string().default('3000'),
  NEXT_PUBLIC_APP_NAME: z.string().default('Legal Transcriber Google'),

  // Firebase Web Client (Public, non-secrets)
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().optional(),

  // Google Cloud & Firebase Admin (Server-side)
  GOOGLE_CLOUD_PROJECT: z.string().optional(),
  GCP_PROJECT_ID: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  GCS_AUDIO_BUCKET: z.string().optional(),
  CLOUD_TASKS_QUEUE: z.string().default('transcription-tasks'),
  CLOUD_TASKS_LOCATION: z.string().default('southamerica-east1'),
  WORKER_URL: z.string().optional(),
  WORKER_AUDIENCE: z.string().optional(),
  WORKER_SERVICE_ACCOUNT_EMAIL: z.string().optional(),

  // Storage and Upload limit override
  MAX_UPLOAD_SIZE_MB: z.string().optional(),
  VERTEX_AI_LOCATION: z.string().default('southamerica-east1'),
});

export type EnvConfig = z.infer<typeof EnvSchema>;

export function getEnvConfig(): EnvConfig {
  const result = EnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    GOOGLE_CLOUD_PROJECT: process.env.GOOGLE_CLOUD_PROJECT,
    GCP_PROJECT_ID: process.env.GCP_PROJECT_ID,
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    GCS_AUDIO_BUCKET: process.env.GCS_AUDIO_BUCKET,
    CLOUD_TASKS_QUEUE: process.env.CLOUD_TASKS_QUEUE,
    CLOUD_TASKS_LOCATION: process.env.CLOUD_TASKS_LOCATION,
    WORKER_URL: process.env.WORKER_URL,
    WORKER_AUDIENCE: process.env.WORKER_AUDIENCE,
    WORKER_SERVICE_ACCOUNT_EMAIL: process.env.WORKER_SERVICE_ACCOUNT_EMAIL,
    MAX_UPLOAD_SIZE_MB: process.env.MAX_UPLOAD_SIZE_MB,
    VERTEX_AI_LOCATION: process.env.VERTEX_AI_LOCATION,
  });

  if (!result.success) {
    console.error('Invalid environment configuration:', result.error.format());
    throw new Error('Falha na validação das variáveis de ambiente.');
  }

  return result.data;
}

export const env = getEnvConfig();
