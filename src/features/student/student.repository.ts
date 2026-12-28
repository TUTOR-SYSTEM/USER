import { Injectable } from '@nestjs/common';
import type { GetStudentsQueryDto } from '@packages/entities/student';
import { buildListWhereClause } from '@packages/helpers';
import { MAX_SEARCH_TOKENS } from '@packages/helpers/queryList.helper';
import { PrismaService } from '../../database/database.module';
import { Prisma } from 'src/generated/prisma/client';

/** Lớp mà một học sinh đã tham gia (một dòng / cặp học sinh–lớp). */
export type StudentClassRow = { studentId: string; id: string; name: string; code: string };

/** Parent contact columns embedded in each student row of the list. */
const parentSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  avatar: true,
  relationship: true,
  gender: true,
  userCode: true,
  address: true,
  district: true,
  province: true,
} satisfies Prisma.UserSelect;

/** Gia sư quản lý học sinh: chỉ các cột hiển thị, không có password. */
const tutorSummarySelect = {
  id: true,
  firstName: true,
  lastName: true,
  userCode: true,
  email: true,
  phone: true,
  avatar: true,
} satisfies Prisma.UserSelect;

/** Student list columns — never includes the password hash. */
const studentListSelect = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  userCode: true,
  phone: true,
  avatar: true,
  gender: true,
  dateOfBirth: true,
  school: true,
  address: true,
  district: true,
  province: true,
  role: true,
  isActive: true,
  parentId: true,
  tutorId: true,
  createdAt: true,
  updatedAt: true,
  parent: { select: parentSelect },
  tutor: { select: tutorSummarySelect },
} satisfies Prisma.UserSelect;

export type NewStudentInput = {
  id: string;
  email: string;
  password: string;
  username: string;
  firstName: string;
  lastName: string;
  userCode: string | null;
  phone: string | null;
  avatar: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER' | null;
  dateOfBirth: Date | null;
  school: string | null;
  parentId: string | null;
  tutorId: string | null;
  mustChangePassword: boolean;
};

export type NewParentInput = {
  id: string;
  email: string;
  password: string;
  username: string;
  firstName: string;
  lastName: string;
  userCode: string | null;
  phone: string | null;
  relationship: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER' | null;
  tutorId: string | null;
  mustChangePassword: boolean;
  address?: string | null;
  district?: string | null;
  province?: string | null;
};

@Injectable()
export class StudentRepository {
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

  async createStudent(data: NewStudentInput) {
    return this.db.user.create({ data: { ...data, role: 'STUDENT' } });
  }

  async createParent(data: NewParentInput) {
    return this.db.user.create({ data: { ...data, role: 'PARENT' } });
  }

  /**
   * Creates a PARENT and the STUDENT linked to it in one transaction, so a failing student insert
   * (duplicate code/email) never leaves an orphan parent behind. `student.parentId` must be `parent.id`.
   */
  async createStudentWithNewParent(parent: NewParentInput, student: NewStudentInput) {
    const [, createdStudent] = await this.db.$transaction([
      this.db.user.create({ data: { ...parent, role: 'PARENT' } }),
      this.db.user.create({ data: { ...student, role: 'STUDENT' } }),
    ]);
    return createdStudent;
  }

  /** Creates a PARENT and links an existing student to it in one transaction. */
  async createParentAndLinkStudent({
    studentId,
    parent,
  }: {
    studentId: string;
    parent: NewParentInput;
  }) {
    await this.db.$transaction([
      this.db.user.create({ data: { ...parent, role: 'PARENT' } }),
      this.db.user.updateMany({
        where: { id: studentId, role: 'STUDENT' },
        data: { parentId: parent.id, updatedAt: new Date() },
      }),
    ]);
    return this.db.user.findUnique({ where: { id: studentId } });
  }

  /**
   * One transaction for a student edit: the optional parent row update, the optional new PARENT and
   * the student row (with its `parentId` link). Either all of it commits or none of it does.
   */
  async applyStudentUpdate({
    studentId,
    studentData,
    parentId,
    parentUpdate,
    newParent,
  }: {
    studentId: string;
    studentData: Prisma.UserUncheckedUpdateManyInput;
    /** Existing PARENT to link the student to (sibling or re-link). */
    parentId?: string;
    parentUpdate?: { id: string; data: Prisma.UserUncheckedUpdateManyInput };
    /** New PARENT created in the same transaction and linked to the student. */
    newParent?: NewParentInput;
  }) {
    const linkTo = newParent?.id ?? parentId;
    const studentPatch: Prisma.UserUncheckedUpdateManyInput = {
      ...studentData,
      ...(linkTo !== undefined ? { parentId: linkTo } : {}),
      updatedAt: new Date(),
    };
    // The parent is created before the student points at it (FK order).
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (newParent) {
      ops.push(this.db.user.create({ data: { ...newParent, role: 'PARENT' } }));
    }
    if (parentUpdate) {
      ops.push(
        this.db.user.updateMany({
          where: { id: parentUpdate.id, role: 'PARENT' },
          data: { ...parentUpdate.data, updatedAt: new Date() },
        }),
      );
    }
    ops.push(
      this.db.user.updateMany({ where: { id: studentId, role: 'STUDENT' }, data: studentPatch }),
    );
    await this.db.$transaction(ops);
    return this.db.user.findUnique({ where: { id: studentId } });
  }

  /** Học sinh có `parentId` = phụ huynh (role STUDENT). */
  async findChildrenByParentId({ parentId }: { parentId: string }) {
    return this.db.user.findMany({
      where: { parentId, role: 'STUDENT' },
      select: { id: true, firstName: true, lastName: true, userCode: true, tutorId: true },
      orderBy: { firstName: 'asc' },
    });
  }

  async findById({ id }: { id: string }) {
    const row = await this.db.user.findFirst({ where: { id, role: 'STUDENT' } });
    if (!row) return null;

    const parent = row.parentId
      ? await this.db.user.findUnique({ where: { id: row.parentId }, select: parentSelect })
      : null;
    const tutor = row.tutorId
      ? await this.db.user.findUnique({ where: { id: row.tutorId }, select: tutorSummarySelect })
      : null;

    return { ...row, parent, tutor };
  }

  /**
   * After a student changes tutor, the parent follows: `parent.tutorId` moves to the new tutor once
   * the old one manages none of the parent's children, so the old tutor loses access to them.
   */
  async syncParentTutor({ studentId }: { studentId: string }) {
    const student = await this.db.user.findUnique({
      where: { id: studentId },
      select: { parentId: true, tutorId: true },
    });
    if (!student?.parentId) return;
    const parent = await this.db.user.findUnique({
      where: { id: student.parentId },
      select: { tutorId: true },
    });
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

  async update({ id, data }: { id: string; data: Prisma.UserUncheckedUpdateManyInput }) {
    return this.updateWithRole(id, 'STUDENT', data);
  }

  /** Existing PARENT user to link to a student; null when no PARENT has that id. */
  async findParentById({ id }: { id: string }) {
    return this.db.user.findFirst({ where: { id, role: 'PARENT' } });
  }

  /**
   * PARENT the caller may attach to a student. `ownerTutorId` (TUTOR) limits it to parents the tutor
   * created or whose children the tutor manages — the same rule as the picker (`getParents`).
   * Omit it (ADMIN) for any PARENT.
   */
  async findParentForActor({ id, ownerTutorId }: { id: string; ownerTutorId?: string }) {
    return this.db.user.findFirst({
      where: {
        id,
        role: 'PARENT',
        ...(ownerTutorId
          ? { OR: [{ tutorId: ownerTutorId }, { children: { some: { tutorId: ownerTutorId } } }] }
          : {}),
      },
    });
  }

  /** Any account holding `email` — used to reuse a PARENT instead of failing on the UNIQUE index. */
  async findUserByEmail({ email }: { email: string }) {
    return this.db.user.findFirst({
      where: { email },
      select: { id: true, role: true, tutorId: true },
    });
  }

  /**
   * PARENT accounts for the picker. `ownerTutorId` limits them to parents the tutor created or whose
   * children the tutor manages; omit it (ADMIN) for all of them.
   */
  async getParents({
    page,
    limit,
    search,
    ownerTutorId,
  }: {
    page: number;
    limit: number;
    search?: string;
    ownerTutorId?: string;
  }) {
    const conditions: Prisma.UserWhereInput[] = [{ role: 'PARENT' }];
    const searchWhere = buildListWhereClause<Prisma.UserWhereInput>({
      search,
      searchableColumns: {
        firstName: { column: 'firstName' },
        lastName: { column: 'lastName' },
        email: { column: 'email' },
        phone: { column: 'phone' },
        userCode: { column: 'userCode' },
      },
    });
    if (searchWhere) conditions.push(searchWhere);
    if (ownerTutorId) {
      conditions.push({
        OR: [{ tutorId: ownerTutorId }, { children: { some: { tutorId: ownerTutorId } } }],
      });
    }
    const where: Prisma.UserWhereInput = { AND: conditions };

    const [total, parents] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          avatar: true,
          role: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: [{ firstName: 'asc' }, { id: 'asc' }],
        take: limit,
        skip: (page - 1) * limit,
      }),
    ]);
    return { parents, total };
  }

  async findTutorById({ id }: { id: string }) {
    return this.db.user.findFirst({ where: { id, role: 'TUTOR' } });
  }

  /**
   * Lớp học sinh đã tham gia. `class_students` / `classes` do tutor-service ghi trên cùng DB,
   * không có model Prisma ở repo này nên đọc bằng raw SQL.
   */
  async findClassesByStudentIds({
    studentIds,
  }: {
    studentIds: string[];
  }): Promise<StudentClassRow[]> {
    if (studentIds.length === 0) return [];
    return this.db.$queryRaw<StudentClassRow[]>`
      SELECT cs.student_id AS "studentId", c.id, c.name, c.code
      FROM class_students cs
      JOIN classes c ON c.id = cs.class_id
      WHERE cs.student_id IN (${Prisma.join(studentIds)})
      ORDER BY c.name ASC`;
  }

  async updateParent({ id, data }: { id: string; data: Prisma.UserUncheckedUpdateManyInput }) {
    return this.updateWithRole(id, 'PARENT', data);
  }

  async usernameExists(username: string) {
    const row = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    return !!row;
  }

  async delete({ id }: { id: string }) {
    const { count } = await this.db.user.deleteMany({ where: { id, role: 'STUDENT' } });
    return count > 0;
  }

  // todo : get and filter student ...
  /**
   * Tìm học sinh không dấu, không phân biệt hoa thường (BUG-H2): mỗi từ phải khớp mã/họ/tên.
   * Dùng extension `unaccent` (migration gateway 0012).
   */
  private async findStudentIdsBySearch(search: string): Promise<string[]> {
    const tokens = search.trim().split(/\s+/).slice(0, MAX_SEARCH_TOKENS);
    const conditions = tokens.map((token) => {
      const pattern = `%${token.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      return Prisma.sql`(
        unaccent(lower("userCode")) LIKE unaccent(lower(${pattern}))
        OR unaccent(lower(first_name)) LIKE unaccent(lower(${pattern}))
        OR unaccent(lower(last_name)) LIKE unaccent(lower(${pattern}))
      )`;
    });
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE role = 'STUDENT' AND ${Prisma.join(conditions, ' AND ')}`;
    return rows.map((r) => r.id);
  }

  async getAllStudents({ query }: { query: GetStudentsQueryDto }) {
    const { page, limit, search, tutorId, gender, isActive, classId } = query;
    const offset = (page - 1) * limit;

    // Tìm kiếm không dấu: lấy id khớp rồi ràng buộc `id IN (...)` (xem findStudentIdsBySearch).
    let searchStudentIds: string[] | undefined;
    if (search?.trim()) searchStudentIds = await this.findStudentIdsBySearch(search);

    // Lọc theo lớp: lấy id học sinh trong class_students rồi ràng buộc `id IN (...)`.
    let classStudentIds: string[] | undefined;
    if (classId) {
      const rows = await this.db.$queryRaw<{ studentId: string }[]>`
        SELECT cs.student_id AS "studentId" FROM class_students cs WHERE cs.class_id = ${classId}::uuid`;
      classStudentIds = rows.map((r) => r.studentId);
    }

    const baseWhere = buildListWhereClause<Prisma.UserWhereInput>({
      filters: { role: 'STUDENT', tutorId, gender, isActive },
      filterColumns: {
        role: { column: 'role' },
        tutorId: { column: 'tutorId' },
        gender: { column: 'gender' },
        isActive: { column: 'isActive' },
      },
    });
    const idFilters: Prisma.UserWhereInput[] = [];
    if (classStudentIds) idFilters.push({ id: { in: classStudentIds } });
    if (searchStudentIds) idFilters.push({ id: { in: searchStudentIds } });
    const where: Prisma.UserWhereInput | undefined = idFilters.length
      ? { AND: [baseWhere ?? {}, ...idFilters] }
      : baseWhere;

    // The linked PARENT is selected alongside each student so the list carries full parent
    // contact info; the explicit select keeps the password hash out of the rows.
    const [total, students] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        select: studentListSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
    ]);

    return {
      students,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  // todo: get detail user by data field (userCode, id , username, name,...)
  async getStudentByField({ field, value }: { field: string; value: string }) {
    const allowed = ['id', 'firstName', 'lastName', 'userCode', 'username'];
    if (!allowed.includes(field)) return undefined;

    const row = await this.db.user.findFirst({ where: { [field]: value ?? '' } });
    return row ?? undefined;
  }

  /** Prisma `update` needs a unique where, so a role-scoped write goes through `updateMany`. */
  private async updateWithRole(
    id: string,
    role: 'STUDENT' | 'PARENT',
    data: Prisma.UserUncheckedUpdateManyInput,
  ) {
    const { count } = await this.db.user.updateMany({
      where: { id, role },
      data: { ...data, updatedAt: new Date() },
    });
    if (count === 0) return null;
    return this.db.user.findUnique({ where: { id } });
  }
}
