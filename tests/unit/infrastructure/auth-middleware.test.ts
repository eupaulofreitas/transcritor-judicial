import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import { UnauthorizedError } from '@/domain/errors/domain-errors';

describe('Auth Middleware (authenticateRequest)', () => {
  it('should throw UnauthorizedError when Authorization header is completely missing', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions');
    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  });

  it('should throw UnauthorizedError when header does not start with "Bearer "', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Basic dXNlcjpwYXNz',
      },
    });
    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  });

  it('should throw UnauthorizedError when bearer token is empty whitespace', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Bearer    ',
      },
    });
    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  });

  it('should extract authenticated user when valid test mock token is provided in test environment', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Bearer mock-token-for-user-alpha-99',
      },
    });

    const user = await authenticateRequest(request);
    expect(user.uid).toBe('user-alpha-99');
    expect(user.email).toBe('user-alpha-99@example.com');
  });

  it('should reject invalid or expired non-mock tokens without throwing unhandled internal errors', async () => {
    const request = new NextRequest('http://localhost:3000/api/transcriptions', {
      headers: {
        Authorization: 'Bearer totally-invalid-token-xyz',
      },
    });

    await expect(authenticateRequest(request)).rejects.toThrow(UnauthorizedError);
  }, 15000);
});
