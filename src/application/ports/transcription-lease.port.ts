export interface ProcessingLease {
  ownerId: string;
  acquiredAt: Date;
  expiresAt: Date;
}

export type AcquireLeaseFailureReason = 'already_completed' | 'already_leased' | 'not_found';

export interface AcquireLeaseResult {
  acquired: boolean;
  reason?: AcquireLeaseFailureReason;
  lease?: ProcessingLease;
}

export interface TranscriptionLeasePort {
  /**
   * Tenta adquirir atomicamente o lease de processamento para a transcrição informada.
   * Se já estiver concluída ou com lease ativo mantido por outro owner, a aquisição falha com o respectivo motivo.
   */
  acquireLease(
    transcriptionId: string,
    ownerId: string,
    ttlSeconds?: number
  ): Promise<AcquireLeaseResult>;

  /**
   * Estende a validade do lease ativo, desde que pertença ao mesmo ownerId.
   */
  renewLease(
    transcriptionId: string,
    ownerId: string,
    extensionSeconds?: number
  ): Promise<boolean>;

  /**
   * Libera o lease ativo da transcrição, garantindo que somente o ownerId titular possa removê-lo.
   */
  releaseLease(
    transcriptionId: string,
    ownerId: string
  ): Promise<boolean>;

  /**
   * Consulta o lease atual registrado para a transcrição.
   */
  getLease(transcriptionId: string): Promise<ProcessingLease | null>;
}
