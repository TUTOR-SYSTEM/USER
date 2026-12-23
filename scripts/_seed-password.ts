/**
 * Password for seeded accounts. It comes from the environment only: a password written in the
 * repository is a password everyone knows.
 */
export function requireSeedPassword(): string {
  const password = process.env.SEED_PASSWORD?.trim() ?? '';
  if (password.length < 8) {
    throw new Error('Set SEED_PASSWORD (at least 8 characters) before running this seed script');
  }
  return password;
}
