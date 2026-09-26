import { describe, it, expect, vi, beforeEach } from 'vitest';
import { revokeAllUserSessions } from '@/infrastructure/auth/session-revocation';

const mockRevokeRefreshTokens = vi.fn(async () => {});

vi.mock('@/infrastructure/firebase/firebase-admin', () => ({
  getAdminAuth: () => ({
    revokeRefreshTokens: mockRevokeRefreshTokens,
  }),
}));

describe('Global Session Revocation (revokeAllUserSessions)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deve chamar adminAuth.revokeRefreshTokens com o UID fornecido', async () => {
    await revokeAllUserSessions('target-user-456');
    expect(mockRevokeRefreshTokens).toHaveBeenCalledWith('target-user-456');
  });

  it('deve lançar erro se UID for vazio ou inválido', async () => {
    await expect(revokeAllUserSessions('')).rejects.toThrow('UID inválido');
    // @ts-expect-error testing invalid type
    await expect(revokeAllUserSessions(null)).rejects.toThrow('UID inválido');
    expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();
  });
});
