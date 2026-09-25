import http from 'http';
import {
  getTranscriptionRepository,
  getAudioStorage,
  getMediaPreparation,
  getMediaChunking,
  getSpeechToText,
} from '../infrastructure/adapters';
import { ProcessTranscriptionTaskUseCase } from '../application/use-cases/process-transcription-task.use-case';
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

        try {
          const repository = getTranscriptionRepository();
          const audioStorage = getAudioStorage();
          const mediaPreparation = getMediaPreparation();
          const mediaChunking = getMediaChunking();
          const speechToText = getSpeechToText();

          const useCase = new ProcessTranscriptionTaskUseCase(
            repository,
            audioStorage,
            mediaPreparation,
            mediaChunking,
            speechToText
          );

          const result = await useCase.execute(body as unknown as Parameters<typeof useCase.execute>[0]);
          const latencyMs = Date.now() - startTime;

          logStructured({
            severity: 'INFO',
            message: result.idempotent
              ? 'Task de transcrição recebida (idempotente - já em processamento ou concluída)'
              : result.terminal
              ? 'Task de transcrição finalizada com erro terminal (status: failed)'
              : 'Task de transcrição processada com sucesso (status: completed)',
            transcriptionId: result.transcriptionId,
            status: result.status,
            idempotent: result.idempotent,
            latencyMs,
          });

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (error: unknown) {
          const latencyMs = Date.now() - startTime;
          const classification = classifyError(error);

          if (classification.category === 'terminal') {
            logStructured({
              severity: 'WARNING',
              message: `Task de transcrição finalizada com erro terminal: ${classification.message}`,
              error: { code: classification.code, message: classification.message },
              latencyMs,
            });

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                success: false,
                status: 'failed',
                terminal: true,
                error: { code: classification.code, message: classification.message },
              })
            );
            return;
          }

          logStructured({
            severity: 'ERROR',
            message: `Erro transitório no processamento da task (aguardando retry): ${classification.message}`,
            error: { code: classification.code, message: classification.message },
            latencyMs,
          });

          res.writeHead(classification.httpStatus || 500, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              error: classification.message,
              code: classification.code,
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
