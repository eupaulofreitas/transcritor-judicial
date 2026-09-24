import http from 'http';
import {
  getTranscriptionRepository,
  getAudioStorage,
} from '../infrastructure/adapters';
import { ProcessTranscriptionTaskUseCase } from '../application/use-cases/process-transcription-task.use-case';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  InvalidStateTransitionError,
} from '../domain/errors/domain-errors';
import { logStructured } from '../infrastructure/logging/logger';

const PORT = parseInt(process.env.PORT || '8080', 10);

export function createWorkerServer() {
  return http.createServer(async (req, res) => {
    const startTime = Date.now();

    // Health check endpoint for Cloud Run
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: 'transcription-worker' }));
      return;
    }

    if (req.method === 'POST' && req.url === '/tasks/transcribe') {
      const chunks: Buffer[] = [];

      req.on('data', chunk => chunks.push(chunk));
      req.on('end', async () => {
        let body: unknown;
        try {
          const raw = Buffer.concat(chunks).toString('utf-8');
          body = JSON.parse(raw);
        } catch {
          const latencyMs = Date.now() - startTime;
          logStructured({
            severity: 'WARNING',
            message: 'Payload JSON inválido ou malformado recebido no worker',
            latencyMs,
          });
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: 'Corpo da requisição deve ser um JSON válido.',
              code: 'INVALID_JSON',
            })
          );
          return;
        }

        try {
          const repository = getTranscriptionRepository();
          const audioStorage = getAudioStorage();
          const useCase = new ProcessTranscriptionTaskUseCase(repository, audioStorage);

          const result = await useCase.execute(body as unknown as Parameters<typeof useCase.execute>[0]);
          const latencyMs = Date.now() - startTime;

          logStructured({
            severity: 'INFO',
            message: result.idempotent
              ? 'Task de transcrição recebida (idempotente - já em processamento)'
              : 'Task de transcrição acionada com sucesso (status: processing)',
            transcriptionId: result.transcriptionId,
            status: result.status,
            idempotent: result.idempotent,
            latencyMs,
          });

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (error: unknown) {
          const latencyMs = Date.now() - startTime;

          if (error instanceof ValidationError) {
            logStructured({
              severity: 'WARNING',
              message: `Validação falhou para a task: ${error.message}`,
              error: { name: error.name, code: error.code, message: error.message },
              latencyMs,
            });
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error: error.message,
                code: error.code,
                details: error.details,
              })
            );
            return;
          }

          if (error instanceof NotFoundError) {
            logStructured({
              severity: 'WARNING',
              message: `Recurso não encontrado na task: ${error.entityName} (${error.entityId})`,
              error: { name: error.name, code: error.code, message: error.message },
              latencyMs,
            });
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error: error.message,
                code: error.code,
                entityName: error.entityName,
                entityId: error.entityId,
              })
            );
            return;
          }

          if (error instanceof ForbiddenError) {
            logStructured({
              severity: 'WARNING',
              message: `Acesso negado na task: ${error.message}`,
              error: { name: error.name, code: error.code, message: error.message },
              latencyMs,
            });
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: error.message, code: error.code }));
            return;
          }

          if (error instanceof InvalidStateTransitionError) {
            logStructured({
              severity: 'WARNING',
              message: `Transição de estado inválida na task: ${error.message}`,
              error: { name: error.name, code: error.code, message: error.message },
              latencyMs,
            });
            res.writeHead(409, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error: error.message,
                code: error.code,
                fromStatus: error.fromStatus,
                toStatus: error.toStatus,
              })
            );
            return;
          }

          logStructured({
            severity: 'ERROR',
            message: 'Erro interno não tratado ao processar task de transcrição',
            error: {
              name: error instanceof Error ? error.name : 'UnknownError',
              message: error instanceof Error ? error.message : String(error),
            },
            latencyMs,
          });

          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: 'Erro interno ao processar tarefa de transcrição.',
              code: 'INTERNAL_SERVER_ERROR',
            })
          );
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint não encontrado', code: 'NOT_FOUND' }));
  });
}

if (process.env.NODE_ENV !== 'test' && require.main === module) {
  const server = createWorkerServer();
  server.listen(PORT, '0.0.0.0', () => {
    logStructured({
      severity: 'INFO',
      message: `Worker HTTP Server rodando na porta ${PORT}`,
      port: PORT,
    });
  });
}
