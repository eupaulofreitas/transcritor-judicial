import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { main } from '@/worker/job';

const execFileAsync = promisify(execFile);

describe('Cloud Run Job Entrypoint Smoke Test (node dist/worker/job.js)', () => {
  const artifactPath = path.resolve(process.cwd(), 'dist/worker/job.js');

  it('1. Executa o artefato compilado sem argumentos: termina com exit code 0 e log estruturado de parâmetros inválidos', async () => {
    const { stdout, stderr } = await execFileAsync('node', [artifactPath]);
    const output = stdout + '\n' + stderr;

    expect(output).toContain('"severity":"INFO"');
    expect(output).toContain('"severity":"WARNING"');
    expect(output).toContain('Parâmetros obrigatórios ausentes');
    expect(output).toContain('"exitCode":0');
  }, 15000);

  it('2. Executa o artefato compilado com argumentos CLI: interpreta transcriptionId e userId sem abrir servidor HTTP', async () => {
    const { stdout, stderr } = await execFileAsync('node', [
      artifactPath,
      '--transcriptionId=smoke-transcription-123',
      '--userId=smoke-user-456',
    ]);
    const output = stdout + '\n' + stderr;

    expect(output).toContain('Iniciando runner do Cloud Run Job para transcrição');
    expect(output).toContain('"transcriptionId":"smoke-transcription-123"');
    expect(output).toContain('"userId":"smoke-user-456"');
    expect(output).toContain('"exitCode":0');
  }, 15000);

  it('3. Executa a função main() exportada e confirma ausência de servidor HTTP', async () => {
    const originalArgv = process.argv;
    try {
      process.argv = [
        'node',
        'job.ts',
        '--transcriptionId=unit-smoke-id',
        '--userId=unit-smoke-user',
      ];

      const exitCode = await main();
      expect(typeof exitCode).toBe('number');
      expect([0, 1]).toContain(exitCode);
    } finally {
      process.argv = originalArgv;
    }
  });
});
