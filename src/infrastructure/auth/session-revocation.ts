import { getAdminAuth } from '@/infrastructure/firebase/firebase-admin';

/**
 * Revogação Global de Sessões (Incident Response / Ações Administrativas de Segurança).
 *
 * Invalida todos os refresh tokens e session cookies emitidos para o UID
 * antes do timestamp atual (atualiza tokensValidAfterTime no Firebase Auth).
 *
 * ATENÇÃO: NÃO deve ser executada no logout comum ("Sair") do usuário,
 * pois encerra todas as sessões do usuário em múltiplos dispositivos simultâneos.
 *
 * Reservada exclusivamente para:
 * - Comprometimento de conta ou suspeita de credencial vazada;
 * - Dispositivo furtado/perdido;
 * - Troca ou redefinição de senha / ações de segurança de conta;
 * - Futura ação explícita na UI: "Encerrar todas as outras sessões ativas";
 * - Resposta administrativa autorizada.
 */
export async function revokeAllUserSessions(uid: string): Promise<void> {
  if (!uid || typeof uid !== 'string') {
    throw new Error('UID inválido para revogação global de sessões.');
  }
  const auth = getAdminAuth();
  await auth.revokeRefreshTokens(uid.trim());
}
