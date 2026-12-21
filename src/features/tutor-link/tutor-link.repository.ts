import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/database.module';
import { Prisma } from 'src/generated/prisma/client';

/**
 * Reads and writes the tutor/parent link on `users` (`tutor_id`, `parent_id`) for the class flow.
 * user-service owns these columns; tutor-service reaches them only through the `user.*` link RPCs.
 */
@Injectable()
export class TutorLinkRepository {
  constructor(private readonly db: PrismaService) {}

  /** Tutor that owns the class, or null when the class does not exist or has no tutor. */
  async findClassTutorId(classId: string): Promise<string | null> {
    const rows = await this.db.$queryRaw<{ tutorId: string | null }[]>`
      SELECT c.tutor_id AS "tutorId" FROM classes c WHERE c.id = ${classId}::uuid`;
    return rows[0]?.tutorId ?? null;
  }

  /**
   * Sets the managing tutor on the given students (STUDENT role only). Returns rows updated.
   * Only students enrolled in `classId` are touched, so a caller cannot pull in arbitrary student ids.
   * With `onlyManagedBy` (a TUTOR acting), only students already managed by that tutor are touched:
   * a tutor never claims an unassigned student (S16) nor moves one from another tutor. Assigning a
   * first tutor, or moving a student between tutors, stays an ADMIN action.
   */
  async setStudentsTutor({
    studentIds,
    tutorId,
    classId,
    onlyManagedBy,
  }: {
    studentIds: string[];
    tutorId: string;
    classId: string;
    onlyManagedBy: boolean;
  }): Promise<number> {
    if (studentIds.length === 0) return 0;
    const enrolled = await this.db.$queryRaw<{ studentId: string }[]>`
      SELECT cs.student_id AS "studentId"
      FROM class_students cs
      WHERE cs.class_id = ${classId}::uuid
        AND cs.student_id IN (${Prisma.join(studentIds)})`;
    if (enrolled.length === 0) return 0;

    const { count } = await this.db.user.updateMany({
      where: {
        id: { in: enrolled.map((r) => r.studentId) },
        role: 'STUDENT',
        ...(onlyManagedBy ? { tutorId } : {}),
      },
      data: { tutorId },
    });
    return count;
  }

  /** How many enrollments the student has in any class, of any tutor. */
  async countEnrollments(studentId: string): Promise<number> {
    const rows = await this.db.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM class_students cs WHERE cs.student_id = ${studentId}::uuid`;
    return rows[0]?.n ?? 0;
  }

  async findStudentParentId(studentId: string): Promise<string | null> {
    const row = await this.db.user.findUnique({
      where: { id: studentId },
      select: { parentId: true },
    });
    return row?.parentId ?? null;
  }

  async clearStudentParent(studentId: string): Promise<void> {
    await this.db.user.updateMany({ where: { id: studentId }, data: { parentId: null } });
  }

  /** Children of the parent that are still managed by this tutor. */
  async countChildrenManagedBy(parentId: string, tutorId: string): Promise<number> {
    return this.db.user.count({ where: { parentId, tutorId } });
  }

  async clearParentTutor(parentId: string, tutorId: string): Promise<void> {
    await this.db.user.updateMany({
      where: { id: parentId, role: 'PARENT', tutorId },
      data: { tutorId: null },
    });
  }
}
