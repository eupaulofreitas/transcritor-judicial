/**
 * Utility functions for safe upstream error diagnostics from Gemini APIs.
 * Ensures internal operational visibility without exposing API keys, authorization
 * headers, secret payloads, or binary content.
 */

export interface UpstreamErrorDiagnostics {
  operation: string;
  name: string;
  status?: number;
  code?: string;
  message: string;
  reason?: string;
  details?: unknown;
}

/**
 * Redacts any sensitive tokens, API keys, credentials, or header values
 * from raw error strings or URLs.
 */
export function sanitizeUpstreamString(text: string): string {
  if (!text || typeof text !== 'string') return '';

  let sanitized = text;

  // 1. Redact explicit GEMINI_API_KEY from environment if present and non-trivial
  const envKey = process.env.GEMINI_API_KEY;
  if (envKey && envKey.length > 5) {
    sanitized = sanitized.split(envKey).join('[REDACTED_API_KEY]');
    const strippedKey = envKey.replace(/^\uFEFF/, '').trim();
    if (strippedKey && strippedKey !== envKey && strippedKey.length > 5) {
      sanitized = sanitized.split(strippedKey).join('[REDACTED_API_KEY]');
    }
  }

  // 2. Redact standard Google API Key pattern: AIza[0-9A-Za-z-_]{28,40}
  sanitized = sanitized.replace(/AIza[0-9A-Za-z-_]{28,40}/g, '[REDACTED_API_KEY]');

  // 3. Redact query parameters containing key, apiKey, token, or secret
  sanitized = sanitized.replace(
    /([?&](?:key|api_key|apiKey|token|secret)=)[^&\s"'\\]+/gi,
    '$1[REDACTED]'
  );

  // 4. Redact sensitive headers like x-goog-api-key: ... or authorization: ...
  sanitized = sanitized.replace(
    /((?:x-goog-api-key|authorization|proxy-authorization):\s*)(?:Bearer\s+)?[^,\s"'\\]+/gi,
    '$1[REDACTED]'
  );

  // 5. Redact Bearer tokens anywhere in string
  sanitized = sanitized.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');

  return sanitized;
}

/**
 * Extracts structured diagnostics from an upstream Gemini API error.
 * Handles ApiError from @google/genai, standard Node Errors, and JSON error bodies.
 */
export function extractGeminiErrorDiagnostics(
  error: unknown,
  operation: string = 'gemini_files_upload'
): UpstreamErrorDiagnostics {
  let name = 'Error';
  let status: number | undefined;
  let code: string | undefined;
  let rawMessage = '';
  let reason: string | undefined;
  let details: unknown;

  if (error && typeof error === 'object') {
    const errObj = error as Record<string, unknown>;

    if (typeof errObj.name === 'string') {
      name = errObj.name;
    }

    if (typeof errObj.status === 'number') {
      status = errObj.status;
    } else if (typeof errObj.statusCode === 'number') {
      status = errObj.statusCode;
    } else if (typeof errObj.httpCode === 'number') {
      status = errObj.httpCode;
    }

    if (typeof errObj.code === 'string') {
      code = errObj.code;
    } else if (typeof errObj.code === 'number') {
      code = String(errObj.code);
    }

    if (typeof errObj.message === 'string') {
      rawMessage = errObj.message;
    } else {
      rawMessage = String(error);
    }

    // Check if message is a JSON string containing Google RPC error
    try {
      const parsed = JSON.parse(rawMessage);
      if (parsed && typeof parsed === 'object') {
        const rpcError = (parsed as Record<string, unknown>).error as Record<string, unknown> | undefined;
        if (rpcError && typeof rpcError === 'object') {
          if (!status && typeof rpcError.code === 'number') {
            status = rpcError.code;
          }
          if (typeof rpcError.status === 'string') {
            code = code || rpcError.status;
          }
          if (typeof rpcError.message === 'string') {
            rawMessage = rpcError.message;
          }

          if (Array.isArray(rpcError.details)) {
            const errorInfo = (rpcError.details as Record<string, unknown>[]).find(
              d => d && typeof d === 'object' && typeof d.reason === 'string'
            );
            if (errorInfo && typeof errorInfo.reason === 'string') {
              reason = errorInfo.reason;
            }
            // Sanitize details array: preserve only structural metadata, stripping keys
            details = (rpcError.details as Record<string, unknown>[]).map(d => {
              if (d && typeof d === 'object') {
                const safe: Record<string, unknown> = {};
                for (const [k, v] of Object.entries(d)) {
                  if (['@type', 'reason', 'domain', 'locale', 'service'].includes(k)) {
                    safe[k] = v;
                  } else if (k === 'metadata' && v && typeof v === 'object') {
                    const safeMeta: Record<string, unknown> = {};
                    for (const [mk, mv] of Object.entries(v as Record<string, unknown>)) {
                      if (!['key', 'token', 'secret', 'authorization', 'apikey'].includes(mk.toLowerCase())) {
                        safeMeta[mk] = sanitizeUpstreamString(String(mv));
                      }
                    }
                    safe.metadata = safeMeta;
                  }
                }
                return safe;
              }
              return String(d);
            });
          }
        }
      }
    } catch {
      // rawMessage was not JSON, leave as is
    }
  } else if (typeof error === 'string') {
    rawMessage = error;
  } else {
    rawMessage = String(error);
  }

  const sanitizedMessage = sanitizeUpstreamString(rawMessage);
  const sanitizedReason = reason ? sanitizeUpstreamString(reason) : undefined;

  return {
    operation,
    name,
    status,
    code,
    message: sanitizedMessage,
    reason: sanitizedReason,
    details,
  };
}
