import { z } from 'zod';
import { ERROR_MESSAGES } from 'src/data/constants';
import {
  loginPasswordSchema,
  newPasswordSchema,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from './password.schema';

export const AUTH_MESSAGES = {
  EMAIL_REQUIRED: ERROR_MESSAGES.AUTH_EMAIL_REQUIRED,
  EMAIL_INVALID: ERROR_MESSAGES.AUTH_EMAIL_INVALID,
  USERNAME_REQUIRED: ERROR_MESSAGES.AUTH_USERNAME_REQUIRED,
  USERNAME_MAX: ERROR_MESSAGES.AUTH_USERNAME_MAX,
  USERNAME_INVALID: ERROR_MESSAGES.AUTH_USERNAME_INVALID,
  PASSWORD_REQUIRED: ERROR_MESSAGES.AUTH_PASSWORD_REQUIRED,
  PASSWORD_MIN: ERROR_MESSAGES.AUTH_PASSWORD_MIN,
  PASSWORD_MAX: ERROR_MESSAGES.AUTH_PASSWORD_MAX,
  PASSWORD_LOWERCASE: ERROR_MESSAGES.AUTH_PASSWORD_LOWERCASE,
  PASSWORD_UPPERCASE: ERROR_MESSAGES.AUTH_PASSWORD_UPPERCASE,
  PASSWORD_DIGIT: ERROR_MESSAGES.AUTH_PASSWORD_DIGIT,
  PASSWORD_SPECIAL: ERROR_MESSAGES.AUTH_PASSWORD_SPECIAL,
  FIRST_NAME_REQUIRED: ERROR_MESSAGES.AUTH_FIRST_NAME_REQUIRED,
  FIRST_NAME_MAX: ERROR_MESSAGES.AUTH_FIRST_NAME_MAX,
  LAST_NAME_REQUIRED: ERROR_MESSAGES.AUTH_LAST_NAME_REQUIRED,
  LAST_NAME_MAX: ERROR_MESSAGES.AUTH_LAST_NAME_MAX,
  REFRESH_TOKEN_REQUIRED: ERROR_MESSAGES.AUTH_REFRESH_TOKEN_REQUIRED,
  OTP_REQUIRED: ERROR_MESSAGES.AUTH_OTP_REQUIRED,
  OTP_INVALID: ERROR_MESSAGES.AUTH_OTP_INVALID,
  VERIFY_EMAIL_TOKEN_REQUIRED: ERROR_MESSAGES.AUTH_VERIFY_EMAIL_TOKEN_REQUIRED,
  VERIFY_EMAIL_TOKEN_INVALID: ERROR_MESSAGES.AUTH_VERIFY_EMAIL_TOKEN_INVALID,
  CONFIRM_PASSWORD_REQUIRED: ERROR_MESSAGES.AUTH_CONFIRM_PASSWORD_REQUIRED,
  CONFIRM_PASSWORD_MIN: ERROR_MESSAGES.AUTH_CONFIRM_PASSWORD_MIN,
  CONFIRM_PASSWORD_MAX: ERROR_MESSAGES.AUTH_CONFIRM_PASSWORD_MAX,
  CONFIRM_PASSWORD_MISMATCH: ERROR_MESSAGES.AUTH_CONFIRM_PASSWORD_MISMATCH,
} as const;

export const emailFieldSchema = z
  .string({ message: AUTH_MESSAGES.EMAIL_REQUIRED })
  .trim()
  .min(1, { message: AUTH_MESSAGES.EMAIL_REQUIRED })
  .email({ message: AUTH_MESSAGES.EMAIL_INVALID });

export const registerSchema = z.object({
  email: emailFieldSchema,
  username: z
    .string({ message: AUTH_MESSAGES.USERNAME_INVALID })
    .max(50, { message: AUTH_MESSAGES.USERNAME_MAX })
    .optional(),
  password: newPasswordSchema,
  firstName: z
    .string({ message: AUTH_MESSAGES.FIRST_NAME_REQUIRED })
    .trim()
    .min(1, { message: AUTH_MESSAGES.FIRST_NAME_REQUIRED })
    .max(25, { message: AUTH_MESSAGES.FIRST_NAME_MAX }),
  lastName: z
    .string({ message: AUTH_MESSAGES.LAST_NAME_REQUIRED })
    .trim()
    .min(1, { message: AUTH_MESSAGES.LAST_NAME_REQUIRED })
    .max(25, { message: AUTH_MESSAGES.LAST_NAME_MAX }),
});

export const loginSchema = z.object({
  email: emailFieldSchema,
  password: loginPasswordSchema,
});

export const loginByUserCodeSchema = z.object({
  // Codes are issued upper-case; normalise so "abc123" finds "ABC123" instead of a silent 401.
  userCode: z
    .string({ message: ERROR_MESSAGES.AUTH_USER_CODE_REQUIRED })
    .trim()
    .toUpperCase()
    .min(6, { message: ERROR_MESSAGES.AUTH_USER_CODE_LENGTH })
    .max(6, { message: ERROR_MESSAGES.AUTH_USER_CODE_LENGTH }),
  password: loginPasswordSchema,
  role: z.enum(['PARENT', 'STUDENT'], { message: ERROR_MESSAGES.AUTH_ROLE_INVALID }),
});

export const refreshTokenBodySchema = z.object({
  refreshToken: z
    .string({ message: AUTH_MESSAGES.REFRESH_TOKEN_REQUIRED })
    .min(1, { message: AUTH_MESSAGES.REFRESH_TOKEN_REQUIRED }),
});

/** `auth.logout` payload (after the actor check). Both ids must be UUIDs. */
export const logoutSchema = z.object({
  userId: z
    .string({ message: ERROR_MESSAGES.INVALID_SESSION })
    .uuid({ message: ERROR_MESSAGES.INVALID_SESSION }),
  sid: z
    .string({ message: ERROR_MESSAGES.INVALID_SESSION })
    .uuid({ message: ERROR_MESSAGES.INVALID_SESSION }),
});

export const resendVerifyEmailSchema = z.object({
  email: emailFieldSchema,
});

/**
 * Who a reset code is sent to: the opaque `key` returned by forgot-password (the UI keeps it in the
 * URL instead of the address), or the email itself. `key` wins when both are sent.
 */
const resetTargetFields = {
  key: z.string().uuid({ message: ERROR_MESSAGES.INVALID_RESET_OTP }).optional(),
  email: emailFieldSchema.optional(),
};
const requireResetTarget = (data: { key?: string; email?: string }, ctx: z.RefinementCtx) => {
  if (data.key || data.email) return;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: AUTH_MESSAGES.EMAIL_REQUIRED,
    path: ['email'],
  });
};

export const forgotPasswordSchema = z.object(resetTargetFields).superRefine(requireResetTarget);

// The 6-digit code from the reset email. Digits only; the server compares it to a stored hash.
const otpFieldSchema = z
  .string({ message: AUTH_MESSAGES.OTP_REQUIRED })
  .regex(/^\d{6}$/, { message: AUTH_MESSAGES.OTP_INVALID });

/** Checking or using a code needs the request `key`: an email alone must not use up its guesses. */
const resetKeySchema = z
  .string({ message: ERROR_MESSAGES.INVALID_RESET_OTP })
  .uuid({ message: ERROR_MESSAGES.INVALID_RESET_OTP });

export const verifyResetOtpSchema = z.object({ key: resetKeySchema, otp: otpFieldSchema });

const resetPasswordBodySchema = z
  .object({
    key: resetKeySchema,
    otp: otpFieldSchema,
    password: newPasswordSchema,
    confirmPassword: z
      .string({ message: AUTH_MESSAGES.CONFIRM_PASSWORD_REQUIRED })
      .min(PASSWORD_MIN_LENGTH, { message: AUTH_MESSAGES.CONFIRM_PASSWORD_MIN })
      .max(PASSWORD_MAX_LENGTH, { message: AUTH_MESSAGES.CONFIRM_PASSWORD_MAX }),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: AUTH_MESSAGES.CONFIRM_PASSWORD_MISMATCH,
        path: ['confirmPassword'],
      });
    }
  });

/** Accept either `password` or `newPassword` (same meaning). */
export const resetPasswordSchema = z.preprocess((val) => {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const o = val as Record<string, unknown>;
    if (o.newPassword != null && o.password == null) {
      return { ...o, password: o.newPassword };
    }
  }
  return val;
}, resetPasswordBodySchema);

export const verifyEmailSchema = z.object({
  jti: z
    .string({ message: AUTH_MESSAGES.VERIFY_EMAIL_TOKEN_REQUIRED })
    .uuid({ message: AUTH_MESSAGES.VERIFY_EMAIL_TOKEN_INVALID }),
});

/** Body of the one-time "set your password" link sent to a new parent (see parent-setup.helper.ts). */
export const setupParentPasswordSchema = z.object({
  token: z
    .string({ message: AUTH_MESSAGES.VERIFY_EMAIL_TOKEN_REQUIRED })
    .uuid({ message: AUTH_MESSAGES.VERIFY_EMAIL_TOKEN_INVALID }),
  password: newPasswordSchema,
});

/** Profile the gateway forwards after a Google/Facebook callback (signature already verified). */
const oauthProfileBase = {
  email: emailFieldSchema,
  firstName: z.string().trim().min(1).max(255),
  lastName: z.string().trim().min(1).max(255),
  avatar: z.string().max(2000).optional(),
};
export const googleProfileSchema = z.object({
  googleId: z.string().min(1).max(200),
  ...oauthProfileBase,
});
export const facebookProfileSchema = z.object({
  facebookId: z.string().min(1).max(200),
  ...oauthProfileBase,
});
