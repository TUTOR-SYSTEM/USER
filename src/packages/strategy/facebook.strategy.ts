import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, type Profile } from 'passport-facebook';

export type FacebookProfile = {
  facebookId: string;
  email: string;
  firstName: string;
  lastName: string;
  avatar?: string;
};

/**
 * Redirect URI Facebook returns to. The gateway sets a global `api` prefix, so the callback route is
 * `/api/auth/facebook/callback`. Set FACEBOOK_CALLBACK_URL to override (it must match the app's
 * "Valid OAuth Redirect URIs" exactly).
 */
function facebookCallbackUrl(config: ConfigService): string {
  const explicit = config.get<string>('FACEBOOK_CALLBACK_URL')?.trim();
  if (explicit) return explicit;
  const backend = config.get<string>('BACKEND_URL')?.trim() || 'http://localhost:8888';
  return `${backend}/api/auth/facebook/callback`;
}

/** Fails at boot when the Facebook app is not configured (no placeholder credentials). */
function facebookOptions(config: ConfigService) {
  const clientID = config.get<string>('FACEBOOK_APP_ID');
  const clientSecret = config.get<string>('FACEBOOK_APP_SECRET');
  if (!clientID || !clientSecret) {
    throw new Error('FACEBOOK_APP_ID and FACEBOOK_APP_SECRET must be set');
  }
  return {
    clientID,
    clientSecret,
    callbackURL: facebookCallbackUrl(config),
    profileFields: ['id', 'emails', 'displayName', 'photos'],
    scope: ['email'],
  };
}

@Injectable()
export class FacebookStrategy extends PassportStrategy(Strategy, 'facebook') {
  constructor(config: ConfigService) {
    super(facebookOptions(config));
  }

  validate(_accessToken: string, _refreshToken: string, profile: Profile): FacebookProfile {
    // Facebook gives no `email_verified` claim, so AuthService never takes over an existing account
    // by this email; it only signs in an account already bound to this Facebook id.
    const email = profile.emails?.[0]?.value;
    if (!email) {
      throw new BadRequestException('Facebook account has no public email');
    }

    return {
      facebookId: profile.id,
      email,
      firstName: profile.name?.givenName || profile.displayName || 'Facebook',
      lastName: profile.name?.familyName || 'User',
      avatar: profile.photos?.[0]?.value,
    };
  }
}
