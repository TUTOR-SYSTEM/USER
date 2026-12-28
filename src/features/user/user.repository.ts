import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/database.module';
import type { Prisma } from '../../generated/prisma/client';
import type { GetUsersQueryDto, UpdateGradeDto, UserDataFieldDto } from '@packages/entities/user';
import { countOwnedTeachingRows } from '../../database/teaching-rows';

const userListSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  avatar: true,
  role: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UserRepository {
  constructor(private readonly db: PrismaService) {}

  async findByField(field: UserDataFieldDto['field'], value: string) {
    const allowed = ['id', 'email', 'username', 'phone', 'userCode'];
    if (!allowed.includes(field)) return [];

    return this.db.user.findMany({ where: { [field]: value } });
  }

  async findByGoogleId(googleId: string) {
    return this.db.user.findFirst({ where: { googleId } });
  }

  async findById(id: string) {
    return this.db.user.findUnique({ where: { id } });
  }

  async findWithPassword(id: string) {
    return this.db.user.findUnique({ where: { id }, select: { id: true, password: true } });
  }

  async findUserCode(code: string) {
    return this.db.user.findFirst({ where: { userCode: code } });
  }

  buildUserListConditions(query: GetUsersQueryDto): Prisma.UserWhereInput | undefined {
    const { search, role, isActive } = query;
    const conditions: Prisma.UserWhereInput[] = [];

    if (search?.trim()) {
      const term = search.trim();
      const contains = { contains: term, mode: 'insensitive' } as const;
      conditions.push({
        OR: [
          { email: contains },
          { username: contains },
          { firstName: contains },
          { lastName: contains },
          { phone: contains },
        ],
      });
    }
    if (role !== undefined) conditions.push({ role });
    if (isActive !== undefined) conditions.push({ isActive });

    if (conditions.length === 0) return undefined;
    if (conditions.length === 1) return conditions[0];
    return { AND: conditions };
  }

  async paginateUsers(
    whereClause: Prisma.UserWhereInput | undefined,
    limit: number,
    offset: number,
  ) {
    return this.db.user.findMany({
      where: whereClause,
      select: userListSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: offset,
    });
  }

  async countUsers(whereClause: Prisma.UserWhereInput | undefined) {
    return this.db.user.count({ where: whereClause });
  }

  async create(data: Prisma.UserUncheckedCreateInput) {
    return this.db.user.create({ data });
  }

  async update(id: string, data: Prisma.UserUncheckedUpdateInput) {
    return this.updateOrNull(id, { ...data, updatedAt: new Date() });
  }

  /** Writes a new password and clears `mustChangePassword`: the user has chosen their own password now. */
  async updatePassword(id: string, hashedPassword: string) {
    return this.updateOrNull(id, {
      password: hashedPassword,
      mustChangePassword: false,
      updatedAt: new Date(),
    });
  }

  async delete(id: string) {
    await this.db.user.deleteMany({ where: { id } });
  }

  async countActiveAdmins(): Promise<number> {
    return this.db.user.count({ where: { role: 'ADMIN', isActive: true } });
  }

  /** Accounts that point at `id` as their tutor or parent — deleting `id` would cascade to them. */
  async countLinkedUsers(id: string): Promise<number> {
    return this.db.user.count({ where: { OR: [{ tutorId: id }, { parentId: id }] } });
  }

  async countTeachingRows(id: string): Promise<number> {
    return countOwnedTeachingRows(this.db, id);
  }

  /** True when the student sits in a class taught by a tutor other than `tutorId`. */
  async hasEnrollmentWithOtherTutor(studentId: string, tutorId: string | null): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n
      FROM class_students cs
      JOIN classes c ON c.id = cs.class_id
      WHERE cs.student_id = ${studentId}::uuid
        AND c.tutor_id IS DISTINCT FROM ${tutorId}::uuid`;
    return (rows[0]?.n ?? 0) > 0;
  }

  async findGradesByUser(userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { gradesId: true },
    });

    if (!user || !user.gradesId?.length) return [];

    return this.db.grade.findMany({
      where: { id: { in: user.gradesId } },
      orderBy: { level: 'asc' },
    });
  }

  async findGradeById(id: string) {
    return this.db.grade.findUnique({ where: { id } });
  }

  async updateGrade(id: string, data: UpdateGradeDto) {
    const { count } = await this.db.grade.updateMany({
      where: { id },
      data: { name: data.name, level: data.level, updatedAt: new Date() },
    });
    return count === 0 ? null : this.db.grade.findUnique({ where: { id } });
  }

  async validateGradeIds(ids: string[]) {
    return this.db.grade.findMany({ where: { id: { in: ids } }, select: { id: true } });
  }

  /**
   * Atomic "last active admin" guard. The advisory xact lock serialises every guarded admin
   * mutation, so two admins cannot both observe >1 active admin and then deactivate each other.
   */
  async updateStatusGuarded(id: string, isActive: boolean) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('users:active-admin'))`;
      const target = await tx.user.findUnique({
        where: { id },
        select: { role: true, isActive: true },
      });
      if (!target) return null;
      if (target.role === 'ADMIN' && target.isActive === true) {
        const activeAdmins = await tx.user.count({ where: { role: 'ADMIN', isActive: true } });
        if (activeAdmins <= 1) return { conflict: true as const };
      }
      const user = await tx.user.update({
        where: { id },
        data: { isActive, updatedAt: new Date() },
      });
      return { conflict: false as const, user };
    });
  }

  /** Same guard for a generic update that may demote (`role`) or deactivate an admin. */
  async updateGuarded(id: string, data: Prisma.UserUncheckedUpdateInput) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('users:active-admin'))`;
      const target = await tx.user.findUnique({
        where: { id },
        select: { role: true, isActive: true },
      });
      if (!target) return null;
      const nextRole = typeof data.role === 'string' ? data.role : undefined;
      const demotes = nextRole !== undefined && nextRole !== target.role;
      const deactivates = data.isActive === false && target.isActive === true;
      if (target.role === 'ADMIN' && target.isActive === true && (demotes || deactivates)) {
        const activeAdmins = await tx.user.count({ where: { role: 'ADMIN', isActive: true } });
        if (activeAdmins <= 1) return { conflict: true as const };
      }
      const user = await tx.user.update({ where: { id }, data });
      return { conflict: false as const, user };
    });
  }

  /** Same guard for deleting an account; returns `conflict` when it is the last active admin. */
  async deleteGuarded(id: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('users:active-admin'))`;
      const target = await tx.user.findUnique({
        where: { id },
        select: { role: true, isActive: true },
      });
      if (!target) return null;
      if (target.role === 'ADMIN' && target.isActive === true) {
        const activeAdmins = await tx.user.count({ where: { role: 'ADMIN', isActive: true } });
        if (activeAdmins <= 1) return { conflict: 'last-admin' as const };
      }
      // Locked so nothing can be linked between the check and the cascading delete.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const linked = await tx.user.count({ where: { OR: [{ tutorId: id }, { parentId: id }] } });
      if (linked > 0 || (await countOwnedTeachingRows(tx, id)) > 0) {
        return { conflict: 'linked' as const };
      }
      await tx.user.deleteMany({ where: { id } });
      return { conflict: false as const };
    });
  }

  /** Prisma `update` throws on a missing row; the callers expect `null` instead. */
  private async updateOrNull(id: string, data: Prisma.UserUncheckedUpdateInput) {
    try {
      return await this.db.user.update({ where: { id }, data });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2025') return null;
      throw error;
    }
  }
}
