import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/database.module';
import type { Prisma } from '../../generated/prisma/client';
import { MAX_SEARCH_TOKENS, type JwtUserRole } from '@packages/helpers';
import { countOwnedTeachingRows } from '../../database/teaching-rows';

/** A managed account handled by the admin module. */
export type ManagedRole = Extract<JwtUserRole, 'TUTOR' | 'STUDENT' | 'PARENT'>;

/** Columns returned to the admin — never leaks the password hash. */
const publicColumns = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  avatar: true,
  phone: true,
  isActive: true,
  role: true,
  description: true,
  userCode: true,
  gender: true,
  dateOfBirth: true,
  school: true,
  subjects: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

type ListParams = {
  role: ManagedRole;
  page: number;
  limit: number;
  search?: string;
  isActive?: boolean;
};

@Injectable()
export class AdminRepository {
  constructor(private readonly db: PrismaService) {}

  /**
   * Quy tắc: gia sư quản lý học sinh = gia sư của lớp học sinh đang tham gia.
   * true nếu học sinh đang thuộc một lớp có gia sư khác `tutorId` (null = chưa có gia sư).
   */
  async hasEnrollmentWithOtherTutor({
    studentId,
    tutorId,
  }: {
    studentId: string;
    tutorId: string | null;
  }) {
    const rows = await this.db.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*)::bigint AS n
      FROM class_students cs
      JOIN classes c ON c.id = cs.class_id
      WHERE cs.student_id = ${studentId}::uuid
        AND c.tutor_id IS DISTINCT FROM ${tutorId}::uuid`;
    return Number(rows[0]?.n ?? 0) > 0;
  }

  /** Số lớp mỗi gia sư đang dạy (`classes.tutor_id`). Gia sư không có lớp sẽ không xuất hiện. */
  async countClassesByTutors(tutorIds: string[]) {
    if (tutorIds.length === 0) return [];
    return this.db.$queryRaw<{ tutorId: string; classCount: number }[]>`
      SELECT c.tutor_id AS "tutorId", COUNT(*)::int AS "classCount"
      FROM classes c
      WHERE c.tutor_id = ANY(${tutorIds}::uuid[])
      GROUP BY c.tutor_id`;
  }

  /** Toàn bộ học sinh (`users.tutor_id`, role STUDENT) của các gia sư trong trang hiện tại, theo tên. */
  async findStudentsByTutors(tutorIds: string[]) {
    if (tutorIds.length === 0) return [];
    return this.db.user.findMany({
      where: { role: 'STUDENT', tutorId: { in: tutorIds } },
      select: { id: true, tutorId: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
    });
  }

  findByEmail(email: string) {
    return this.db.user.findMany({ where: { email }, select: { id: true }, take: 1 });
  }

  findByUsername(username: string) {
    return this.db.user.findMany({ where: { username }, select: { id: true }, take: 1 });
  }

  findByUserCode(userCode: string) {
    return this.db.user.findMany({ where: { userCode }, select: { id: true }, take: 1 });
  }

  async create(values: Prisma.UserUncheckedCreateInput) {
    return this.db.user.create({ data: values, select: publicColumns });
  }

  async findByIdAndRole(id: string, role: ManagedRole) {
    return this.db.user.findFirst({ where: { id, role }, select: publicColumns });
  }

  /**
   * Student detail also carries the columns not in the shared `publicColumns`
   * projection (address/district/province/parentId/tutorId) so the service can
   * both enrich it with the parent's info and expose the full student profile.
   */
  async findStudentDetail(id: string) {
    return this.db.user.findFirst({
      where: { id, role: 'STUDENT' },
      select: {
        ...publicColumns,
        address: true,
        district: true,
        province: true,
        parentId: true,
        tutorId: true,
      },
    });
  }

  /** Existence check for optional cross-entity FKs (e.g. `parentId`, `tutorId`) before a write. */
  async existsWithRole(id: string, role: JwtUserRole) {
    const row = await this.db.user.findFirst({ where: { id, role }, select: { id: true } });
    return !!row;
  }

  async findParentInfo(parentId: string) {
    return this.db.user.findUnique({
      where: { id: parentId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        relationship: true,
        userCode: true,
        avatar: true,
      },
    });
  }

  async updateByIdAndRole(
    id: string,
    role: ManagedRole,
    data: Prisma.UserUncheckedUpdateManyInput,
  ) {
    // `update` needs a unique where; the role scope goes through `updateMany`.
    const { count } = await this.db.user.updateMany({
      where: { id, role },
      data: { ...data, updatedAt: new Date() },
    });
    if (count === 0) return null;
    return this.db.user.findUnique({ where: { id }, select: publicColumns });
  }

  /** See `StudentRepository.syncParentTutor`: the parent follows a transferred student. */
  async syncParentTutor(studentId: string) {
    const select = { parentId: true, tutorId: true } as const;
    const student = await this.db.user.findUnique({ where: { id: studentId }, select });
    if (!student?.parentId) return;
    const parent = await this.db.user.findUnique({ where: { id: student.parentId }, select });
    if (!parent?.tutorId || parent.tutorId === student.tutorId) return;
    const stillManaged = await this.db.user.count({
      where: { role: 'STUDENT', parentId: student.parentId, tutorId: parent.tutorId },
    });
    if (stillManaged > 0) return;
    await this.db.user.updateMany({
      where: { id: student.parentId, role: 'PARENT' },
      data: { tutorId: student.tutorId, updatedAt: new Date() },
    });
  }

  /**
   * Deletes a managed account. The row is locked `FOR UPDATE` first: a concurrent insert or update
   * that references it has to wait, so nothing can be linked between the check and the delete.
   * `conflict` when students, classes or curriculums would be cascade-deleted with it. Parents that
   * point at a tutor are detached so they survive.
   */
  async deleteByIdAndRole(id: string, role: ManagedRole) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.user.findFirst({ where: { id, role }, select: { id: true } });
      if (!row) return null;
      const students = await tx.user.count({
        where: { role: 'STUDENT', OR: [{ tutorId: id }, { parentId: id }] },
      });
      if (students > 0) return { conflict: true as const };
      if (role === 'TUTOR') {
        if ((await countOwnedTeachingRows(tx, id)) > 0) return { conflict: true as const };
        await tx.user.updateMany({
          where: { tutorId: id, role: { not: 'STUDENT' } },
          data: { tutorId: null, updatedAt: new Date() },
        });
      }
      await tx.user.deleteMany({ where: { id, role } });
      return { conflict: false as const };
    });
  }

  async list({ role, page, limit, search, isActive }: ListParams) {
    const where: Prisma.UserWhereInput = { role };

    if (search?.trim()) {
      // One OR-group per word: "Gia Su" matches first name "Gia" and last name "Su" separately.
      where.AND = search
        .trim()
        .split(/\s+/)
        .slice(0, MAX_SEARCH_TOKENS)
        .map((word) => {
          const contains = { contains: word, mode: 'insensitive' } as const;
          return {
            OR: [
              { email: contains },
              { username: contains },
              { firstName: contains },
              { lastName: contains },
              { phone: contains },
            ],
          };
        });
    }
    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        select: publicColumns,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: (page - 1) * limit,
      }),
    ]);

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return { rows, pagination: { total, page, limit, totalPages } };
  }
}
