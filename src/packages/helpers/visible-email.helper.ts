/** Placeholder address given to accounts created without an email; never shown as a real email. */
export const PLACEHOLDER_EMAIL_SUFFIX = '@no-email.local';

export const visibleEmail = (email: string | null | undefined): string | null =>
  !email || email.endsWith(PLACEHOLDER_EMAIL_SUFFIX) ? null : email;

/** Same row with a placeholder address replaced by `null`; a row without `email` is left as is. */
export function withVisibleEmail<T extends object>(row: T): T {
  const email = (row as { email?: unknown }).email;
  return typeof email === 'string' && email.endsWith(PLACEHOLDER_EMAIL_SUFFIX)
    ? { ...row, email: null }
    : row;
}
