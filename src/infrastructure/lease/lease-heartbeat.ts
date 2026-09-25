import { TranscriptionLeasePort } from '@/application/ports/transcription-lease.port';
import { logStructured } from '@/infrastructure/logging/logger';

export interface LeaseHeartbeatOptions {
  intervalMs?: number;
  extensionSeconds?: number;
}

export class LeaseHeartbeat {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    private readonly leasePort: TranscriptionLeasePort,
    private readonly transcriptionId: string,
    private readonly ownerId: string,
    private readonly options?: LeaseHeartbeatOptions
  ) {}

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    const intervalMs = this.options?.intervalMs ?? 120_000; // a cada 2 minutos por padrão
    const extensionSeconds = this.options?.extensionSeconds ?? 900; // renova por 15 minutos

    this.timer = setInterval(async () => {
      try {
        const renewed = await this.leasePort.renewLease(
          this.transcriptionId,
          this.ownerId,
          extensionSeconds
        );

        if (!renewed) {
          logStructured({
            severity: 'WARNING',
            message: 'Heartbeat não conseguiu renovar o lease (owner divergente ou job finalizado)',
            transcriptionId: this.transcriptionId,
          });
        }
      } catch (err: unknown) {
        logStructured({
          severity: 'WARNING',
          message: 'Falha durante execução periódica do heartbeat de lease',
          transcriptionId: this.transcriptionId,
          error: {
            name: err instanceof Error ? err.name : 'HeartbeatError',
            message: err instanceof Error ? err.message : String(err),
          },
        });
      }
    }, intervalMs);

    if (this.timer.unref) {
      this.timer.unref();
    }
  }

  public stop(): void {
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
