import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FacebookStrategy } from 'src/packages/strategy/facebook.strategy';

const BASE_ENV: Record<string, string> = {
  FACEBOOK_APP_ID: 'app-id',
  FACEBOOK_APP_SECRET: 'app-secret',
};

function makeConfig(env: Record<string, string | undefined>) {
  return { get: jest.fn((key: string) => env[key]) } as unknown as ConfigService;
}

function makeStrategy(env: Record<string, string | undefined> = {}) {
  return new FacebookStrategy(makeConfig({ ...BASE_ENV, ...env }));
}

function callbackUrlOf(strategy: FacebookStrategy): string {
  // passport-oauth2 keeps the redirect URI on _callbackURL.
  return (strategy as unknown as { _oauth2: unknown; _callbackURL: string })._callbackURL;
}

function profile(extra: Record<string, unknown> = {}) {
  return {
    id: 'f-123',
    displayName: 'Ada Lovelace',
    name: { givenName: 'Ada', familyName: 'Lovelace' },
    emails: [{ value: 'ada@example.com' }],
    photos: [{ value: 'https://img.example.com/ada.png' }],
    ...extra,
  } as never;
}

describe('FacebookStrategy callback URL', () => {
  it('defaults to BACKEND_URL plus the gateway api prefix', () => {
    const strategy = makeStrategy({ BACKEND_URL: 'https://gw.example.com' });
    expect(callbackUrlOf(strategy)).toBe('https://gw.example.com/api/auth/facebook/callback');
  });

  it('falls back to localhost:8888 when BACKEND_URL is unset', () => {
    expect(callbackUrlOf(makeStrategy())).toBe('http://localhost:8888/api/auth/facebook/callback');
  });

  it('uses FACEBOOK_CALLBACK_URL when set, trimmed', () => {
    const strategy = makeStrategy({
      BACKEND_URL: 'https://gw.example.com',
      FACEBOOK_CALLBACK_URL: '  https://auth.example.com/api/auth/facebook/callback  ',
    });
    expect(callbackUrlOf(strategy)).toBe('https://auth.example.com/api/auth/facebook/callback');
  });

  it('treats a blank FACEBOOK_CALLBACK_URL as unset', () => {
    const strategy = makeStrategy({
      BACKEND_URL: 'https://gw.example.com',
      FACEBOOK_CALLBACK_URL: '  ',
    });
    expect(callbackUrlOf(strategy)).toBe('https://gw.example.com/api/auth/facebook/callback');
  });

  it('refuses to construct without FACEBOOK_APP_ID / FACEBOOK_APP_SECRET', () => {
    expect(() => makeStrategy({ FACEBOOK_APP_ID: undefined })).toThrow(
      'FACEBOOK_APP_ID and FACEBOOK_APP_SECRET must be set',
    );
  });
});

describe('FacebookStrategy.validate', () => {
  it('maps the Facebook profile to the forwarded shape', () => {
    expect(makeStrategy().validate('at', 'rt', profile())).toEqual({
      facebookId: 'f-123',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      avatar: 'https://img.example.com/ada.png',
    });
  });

  it('rejects a profile with no email', () => {
    expect(() => makeStrategy().validate('at', 'rt', profile({ emails: [] }))).toThrow(
      new BadRequestException('Facebook account has no public email'),
    );
  });
});
