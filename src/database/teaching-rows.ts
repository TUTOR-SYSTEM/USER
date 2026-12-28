import type { Prisma } from '../generated/prisma/client';

/**
 * Classes and curriculums a tutor owns. Both tables belong to tutor-service (no Prisma model here)
 * and cascade on delete of the user, taking sessions, tuition and scores with them.
 */
export async function countOwnedTeachingRows(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<number> {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    SELECT ((SELECT COUNT(*) FROM classes WHERE tutor_id = ${userId}::uuid)
      + (SELECT COUNT(*) FROM curriculums WHERE "userId" = ${userId}::uuid))::int AS n`;
  return rows[0]?.n ?? 0;
}
