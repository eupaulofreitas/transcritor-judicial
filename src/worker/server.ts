import http from 'http';
import {
  getTranscriptionRepository,
  getTranscriptionExecution,
  getTranscriptionLease,
} from '../infrastructure/adapters';
import { ProcessTranscriptionTaskSchema } from '../domain/validation/transcription-schemas';
import { classifyError } from '../domain/errors/error-classification';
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
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              status: 'failed',
              terminal: true,
              error: {
                code: 'INVALID_JSON',
                message: 'Corpo da requisição deve ser um JSON válido.',
              },
            })
          );
          return;
        }

        const parseResult = ProcessTranscriptionTaskSchema.safeParse(body);
        if (!parseResult.success) {
          const details: Record<string, string[]> = {};
          for (const issue of parseResult.error.issues) {
            const path = issue.path.join('.');
            details[path] = details[path] || [];
            details[path].push(issue.message);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              status: 'failed',
              terminal: true,
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Payload da tarefa inválido.',
                details,
              },
            })
          );
          return;
        }

        const { transcriptionId, userId } = parseResult.data;

        try {
          const repository = getTranscriptionRepository();
          const execution = getTranscriptionExecution();
          const leasePort = getTranscriptionLease();

          const job = await repository.findById(transcriptionId);
          if (!job) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                success: false,
                transcriptionId,
                status: 'failed',
                terminal: true,
                error: { code: 'NOT_FOUND', message: `Job ${transcriptionId} não encontrado.` },
              })
            );
            return;
          }

          if (job.userId !== userId) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                success: false,
                transcriptionId,
                status: 'failed',
                terminal: true,
                error: { code: 'FORBIDDEN', message: 'Acesso negado: userId não corresponde ao proprietário.' },
              })
            );
            return;
          }

          if (job.status === 'completed') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                success: true,
                transcriptionId,
                status: 'completed',
                idempotent: true,
                message: 'Tarefa já concluída anteriormente.',
              })
            );
            return;
          }

          if (job.status === 'processing') {
            const activeLease = await leasePort.getLease(transcriptionId);
            if (activeLease && activeLease.expiresAt.getTime() > Date.now()) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(
                JSON.stringify({
                  success: true,
                  transcriptionId,
                  status: 'processing',
                  idempotent: true,
                  message: 'Tarefa já em processamento ativo (duplicata descartada).',
                })
              );
              return;
            }
          }

          const started = await execution.start({ transcriptionId, userId });
          const latencyMs = Date.now() - startTime;

          logStructured({
            severity: 'INFO',
            message: 'Cloud Run Job disparado com sucesso pelo worker server',
            transcriptionId,
            executionName: started.executionName,
            latencyMs,
          });

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: true,
              transcriptionId,
              status: 'dispatched',
              idempotent: false,
              executionName: started.executionName,
              message: 'Processamento assíncrono disparado com sucesso no Cloud Run Job.',
            })
          );
        } catch (error: unknown) {
          const latencyMs = Date.now() - startTime;
          const classification = classifyError(error);

          if (classification.category === 'terminal') {
            logStructured({
              severity: 'WARNING',
              message: `Falha terminal no dispatcher: ${classification.message}`,
              error: { code: classification.code, message: classification.message },
              latencyMs,
            });

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                success: false,
                transcriptionId,
                status: 'failed',
                terminal: true,
                error: { code: classification.code, message: classification.message },
              })
            );
            return;
          }

          logStructured({
            severity: 'ERROR',
            message: `Erro transitório ao disparar Cloud Run Job: ${classification.message}`,
            error: { code: classification.code, message: classification.message },
            latencyMs,
          });

          const statusCode =
            classification.code === 'RATE_LIMIT' || classification.code === 'QUOTA_EXCEEDED'
              ? 503
              : 500;

          res.writeHead(statusCode, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              transcriptionId,
              error: classification.message,
              retryable: true,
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

/* istanbul ignore next */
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
