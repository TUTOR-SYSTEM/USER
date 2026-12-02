import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/database.module';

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

  /** Sets the managing tutor on the given students (STUDENT role only). Returns rows updated. */
  async setStudentsTutor(studentIds: string[], tutorId: string): Promise<number> {
    const { count } = await this.db.user.updateMany({
      where: { id: { in: studentIds }, role: 'STUDENT' },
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
