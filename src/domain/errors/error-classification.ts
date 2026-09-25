import {
  DomainError,
  ValidationError,
  NotFoundError,
  ForbiddenError,
  InvalidStateTransitionError,
} from './domain-errors';
import {
  NoAudioStreamError,
  InvalidMediaFileError,
  UnsupportedMediaFormatError,
  InvalidMediaDurationError,
} from './media-errors';
import { GeminiTranscriptionError } from '@/infrastructure/ai/gemini-transcription.error';

export type ErrorCategory = 'terminal' | 'transient';

export interface ClassifiedError {
  category: ErrorCategory;
  code: string;
  message: string;
  isRetryable: boolean;
  httpStatus: number; // Suggested HTTP response status for task workers
}

function extractStatusCode(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;

  const errObj = error as Record<string, unknown>;
  if (typeof errObj.status === 'number') return errObj.status;
  if (typeof errObj.statusCode === 'number') return errObj.statusCode;
  if (typeof errObj.httpCode === 'number') return errObj.httpCode;

  if (errObj.originalError) {
    return extractStatusCode(errObj.originalError);
  }

  return null;
}

/**
 * Classifica formalmente um erro ocorrido no pipeline de transcrição.
 *
 * Regra para Cloud Tasks HTTP Targets:
 * - ERRO DEFINITIVO (terminal): A tarefa nunca poderá ter sucesso em retentativas
 *   (mídia inexistente, payload inválido, sem áudio).
 *   O worker deve gravar o estado terminal no job e responder HTTP 2xx para dar ACK na Cloud Task.
 * - ERRO TRANSITÓRIO (retryable): Falhas temporárias (Gemini 429, Gemini 5xx, timeout, Firestore indisponível).
 *   O worker NÃO deve dar ACK com 2xx; deve responder com status não-2xx (500 ou 503)
 *   para que o Cloud Tasks execute sua política de backoff e retentativa.
 */
export function classifyError(error: unknown): ClassifiedError {
  // 1. Erros de validação e payload (Terminal)
  if (error instanceof ValidationError) {
    return {
      category: 'terminal',
      code: error.code,
      message: error.message,
      isRetryable: false,
      httpStatus: 200, // 200 para dar ACK na Cloud Task após registrar falha
    };
  }

  // 2. Erros de recurso inexistente (Terminal)
  if (error instanceof NotFoundError) {
    return {
      category: 'terminal',
      code: error.code,
      message: error.message,
      isRetryable: false,
      httpStatus: 200,
    };
  }

  // 3. Acesso negado / Ownership inválido (Terminal)
  if (error instanceof ForbiddenError) {
    return {
      category: 'terminal',
      code: error.code,
      message: error.message,
      isRetryable: false,
      httpStatus: 200,
    };
  }

  // 4. Transição de estado de domínio inválida (Terminal)
  if (error instanceof InvalidStateTransitionError) {
    return {
      category: 'terminal',
      code: error.code,
      message: error.message,
      isRetryable: false,
      httpStatus: 200,
    };
  }

  // 5. Erros não recuperáveis de mídia (Terminal)
  if (
    error instanceof NoAudioStreamError ||
    error instanceof InvalidMediaFileError ||
    error instanceof UnsupportedMediaFormatError ||
    error instanceof InvalidMediaDurationError
  ) {
    return {
      category: 'terminal',
      code: error.code,
      message: error.message,
      isRetryable: false,
      httpStatus: 200,
    };
  }

  // 6. Erros específicos do Gemini
  if (error instanceof GeminiTranscriptionError) {
    if (
      error.code === 'INVALID_MEDIA' ||
      error.code === 'INVALID_PARAMETER' ||
      error.code === 'UNAUTHORIZED'
    ) {
      return {
        category: 'terminal',
        code: error.code,
        message: error.message,
        isRetryable: false,
        httpStatus: 200,
      };
    }

    const statusCode = extractStatusCode(error) || extractStatusCode(error.originalError);
    if (
      statusCode === 429 ||
      error.code === 'QUOTA_EXCEEDED' ||
      error.message.includes('429') ||
      error.message.toLowerCase().includes('quota')
    ) {
      return {
        category: 'transient',
        code: 'GEMINI_429',
        message: error.message,
        isRetryable: true,
        httpStatus: 503,
      };
    }

    if (
      (statusCode && statusCode >= 500 && statusCode < 600) ||
      error.message.includes('500') ||
      error.message.includes('503')
    ) {
      return {
        category: 'transient',
        code: statusCode ? `GEMINI_${statusCode}` : 'GEMINI_500',
        message: error.message,
        isRetryable: true,
        httpStatus: 500,
      };
    }

    return {
      category: 'transient',
      code: error.code,
      message: error.message,
      isRetryable: true,
      httpStatus: 500,
    };
  }

  // 7. Erros por código de status HTTP embutido ou mensagem textual
  const extractedStatus = extractStatusCode(error);
  if (
    extractedStatus === 429 ||
    (error instanceof Error &&
      (error.message.includes('429') ||
        error.message.toLowerCase().includes('rate limit') ||
        error.message.toLowerCase().includes('quota') ||
        error.message.toLowerCase().includes('resource has been exhausted') ||
        error.message.toLowerCase().includes('resource_exhausted')))
  ) {
    return {
      category: 'transient',
      code: 'RATE_LIMIT_EXCEEDED',
      message: error instanceof Error ? error.message : String(error),
      isRetryable: true,
      httpStatus: 503,
    };
  }

  if (
    (extractedStatus && extractedStatus >= 500) ||
    (error instanceof Error &&
      (error.message.includes('500') ||
        error.message.includes('503') ||
        error.message.toLowerCase().includes('timeout') ||
        error.message.toLowerCase().includes('unavailable') ||
        error.message.toLowerCase().includes('econnreset') ||
        error.message.toLowerCase().includes('etimedout')))
  ) {
    return {
      category: 'transient',
      code: 'SERVICE_UNAVAILABLE',
      message: error instanceof Error ? error.message : String(error),
      isRetryable: true,
      httpStatus: 500,
    };
  }

  // 8. Falhas inesperadas de infraestrutura por padrão são tratadas como transitórias para permitir retry
  return {
    category: 'transient',
    code: error instanceof DomainError ? error.code : 'INTERNAL_TRANSIENT_ERROR',
    message: error instanceof Error ? error.message : String(error),
    isRetryable: true,
    httpStatus: 500,
  };
}

export function isTerminalError(error: unknown): boolean {
  return classifyError(error).category === 'terminal';
}

export function isTransientError(error: unknown): boolean {
  return classifyError(error).category === 'transient';
}
