import { UnprocessableEntityException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthController } from 'src/features/auth/auth.controller';
import type { AuthService } from 'src/features/auth/auth.service';

describe('AuthController.refresh (HTTP)', () => {
  const tokens = { accessToken: 'new-access', refreshToken: 'new-refresh' };
  const authService = { refreshTokens: jest.fn() };
  const env: Record<string, string> = {
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
  };
  const config = { get: jest.fn((key: string) => env[key]) };
  const controller = new AuthController(
    authService as unknown as AuthService,
    config as unknown as ConfigService,
  );
  const request = (cookie?: string) => ({ headers: cookie ? { cookie } : {} }) as Request;
  const response = () => ({ cookie: jest.fn() }) as unknown as Response & { cookie: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    authService.refreshTokens.mockResolvedValue(tokens);
  });

  it('reads the refresh token from the httpOnly cookie and rotates the cookie', async () => {
    const res = response();
    const body = await controller.refresh(request('refresh_token=old-refresh'), res, {});

    expect(authService.refreshTokens).toHaveBeenCalledWith({ refreshToken: 'old-refresh' });
    expect(res.cookie).toHaveBeenCalledWith(
      'refresh_token',
      'new-refresh',
      expect.objectContaining({ httpOnly: true }),
    );
    // The new refresh token stays in the cookie only.
    expect(body).toEqual({ accessToken: 'new-access' });
  });

  it('still accepts a refresh token in the body when no cookie is sent', async () => {
    const res = response();
    const body = await controller.refresh(request(), res, { refreshToken: 'body-refresh' });

    expect(authService.refreshTokens).toHaveBeenCalledWith({ refreshToken: 'body-refresh' });
    expect(res.cookie).not.toHaveBeenCalled();
    expect(body).toEqual(tokens);
  });

  it('rejects a request with neither a cookie nor a body token', async () => {
    await expect(controller.refresh(request(), response(), {})).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(authService.refreshTokens).not.toHaveBeenCalled();
  });
});
