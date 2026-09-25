import { runTranscriptionJob } from './job-runner';
import { logStructured } from '@/infrastructure/logging/logger';

export async function main(): Promise<number> {
  const result = await runTranscriptionJob(process.argv.slice(2), process.env);

  logStructured({
    severity: result.exitCode === 0 ? 'INFO' : 'ERROR',
    message: `Cloud Run Job finalizado com exitCode=${result.exitCode} (status: ${result.status})`,
    exitCode: result.exitCode,
    status: result.status,
  });

  return result.exitCode;
}

/* istanbul ignore next */
if (require.main === module) {
  main()
    .then(exitCode => {
      process.exit(exitCode);
    })
    .catch(err => {
      console.error('Falha fatal e inesperada no entrypoint do Cloud Run Job:', err);
      process.exit(1);
    });
}
