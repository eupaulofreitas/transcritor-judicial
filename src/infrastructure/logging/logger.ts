export interface StructuredLogPayload {
  severity: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  message: string;
  transcriptionId?: string;
  userId?: string;
  jobType?: string;
  status?: string;
  idempotent?: boolean;
  latencyMs?: number;
  error?: {
    name?: string;
    message?: string;
    code?: string;
    stack?: string;
  };
  [key: string]: unknown;
}

const SENSITIVE_KEYS = new Set([
  'authorization',
  'token',
  'secret',
  'password',
  'key',
  'private_key',
  'credential',
  'credentials',
  'apiKey',
]);

function sanitizeLogObject(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      result[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      result[k] = sanitizeLogObject(v as Record<string, unknown>);
    } else {
      result[k] = v;
    }
  }
  return result;
}

export function logStructured(payload: StructuredLogPayload): void {
  const sanitized = sanitizeLogObject(payload);
  const entry = {
    timestamp: new Date().toISOString(),
    ...sanitized,
  };

  const output = JSON.stringify(entry);

  if (payload.severity === 'ERROR' || payload.severity === 'CRITICAL') {
    console.error(output);
  } else if (payload.severity === 'WARNING') {
    console.warn(output);
  } else {
    console.log(output);
  }
}
