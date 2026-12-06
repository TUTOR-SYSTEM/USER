import { of } from 'rxjs';
import { buildListWhereClause, MAX_SEARCH_TOKENS } from 'src/packages/helpers/queryList.helper';
import { getUsersQuerySchema, updateUserSchema } from 'src/packages/entities/user/user.schema';
import { listManagedUsersQuerySchema } from 'src/packages/entities/admin/admin.schema';
import {
  getStudentsQuerySchema,
  updateStudentSchema,
} from 'src/packages/entities/student/student.schema';
import { AppController } from 'src/app.controller';

describe('list search limits', () => {
  it('uses at most MAX_SEARCH_TOKENS words of a search string', () => {
    const where = buildListWhereClause<{ AND: unknown[] }>({
      search: 'a b c d e f g h',
      searchableColumns: { name: { column: 'name' } },
    });
    expect(where?.AND).toHaveLength(MAX_SEARCH_TOKENS);
  });

  it.each([
    ['users', getUsersQuerySchema],
    ['admin lists', listManagedUsersQuerySchema],
    ['students', getStudentsQuerySchema],
  ])('rejects a search string over 100 characters (%s)', (_name, schema) => {
    expect(schema.safeParse({ search: 'x'.repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ search: 'x'.repeat(100) }).success).toBe(true);
  });
});

describe('avatar URLs', () => {
  it.each([
    ['user update', (v: string) => updateUserSchema.safeParse({ avatar: v })],
    ['student update', (v: string) => updateStudentSchema.safeParse({ avatar: v })],
  ])('%s accepts https images only', (_name, parse) => {
    expect(parse('https://cdn.example.com/a.png').success).toBe(true);
    expect(parse('javascript:alert(1)//x.png').success).toBe(false);
    expect(parse('data:image/png;base64,AAAA//x.png').success).toBe(false);
  });
});

describe('health.postgres', () => {
  it('checks the connection with a constant query and returns no row data or counts', async () => {
    const db = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      user: {
        findMany: jest.fn(),
        groupBy: jest.fn(),
      },
    };
    const controller = new AppController({} as never, {} as never, db as never);
    const result = (await controller.checkPostgresHealth()) as Record<string, unknown>;

    expect(db.$queryRaw).toHaveBeenCalled();
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(db.user.groupBy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'healthy', connection: 'connected' });
    expect(result).not.toHaveProperty('stats');
    expect(JSON.stringify(result)).not.toContain('sampleUsers');
  });
});
