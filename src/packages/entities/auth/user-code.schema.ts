import { z } from 'zod';
import { ERROR_MESSAGES } from 'src/data/constants';

/** Stored and typed the same way: login by code trims, upper-cases and requires 6 characters. */
export const userCodeSchema = z
  .string({ message: ERROR_MESSAGES.AUTH_USER_CODE_REQUIRED })
  .trim()
  .toUpperCase()
  .length(6, { message: ERROR_MESSAGES.AUTH_USER_CODE_LENGTH });
