import { Test } from '@nestjs/testing';
import { PrismaService } from 'src/database/database.module';
import { TutorLinkRepository } from 'src/features/tutor-link/tutor-link.repository';
import { makePrismaMock } from '../../support/prisma-mock';

const TUTOR = '11111111-1111-4111-8111-111111111111';
const CLASS_ID = '33333333-3333-4333-8333-333333333333';
const ENROLLED = '44444444-4444-4444-8444-444444444444';
const NOT_ENROLLED = '66666666-6666-4666-8666-666666666666';

describe('TutorLinkRepository.setStudentsTutor', () => {
  async function build(enrolled: string[]) {
    const db = makePrismaMock();
    (db as unknown as { $queryRaw: jest.Mock }).$queryRaw = jest
      .fn()
      .mockResolvedValue(enrolled.map((studentId) => ({ studentId })));
    db.user.updateMany.mockResolvedValue({ count: enrolled.length });
    const moduleRef = await Test.createTestingModule({
      providers: [TutorLinkRepository, { provide: PrismaService, useValue: db }],
    }).compile();
    return { repo: moduleRef.get(TutorLinkRepository), db };
  }

  it('updates only students enrolled in the class', async () => {
    const { repo, db } = await build([ENROLLED]);
    await repo.setStudentsTutor({
      studentIds: [ENROLLED, NOT_ENROLLED],
      tutorId: TUTOR,
      classId: CLASS_ID,
      onlyUnassigned: false,
    });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [ENROLLED] }, role: 'STUDENT' },
      data: { tutorId: TUTOR },
    });
  });

  it('leaves students of another tutor alone when a TUTOR acts', async () => {
    const { repo, db } = await build([ENROLLED]);
    await repo.setStudentsTutor({
      studentIds: [ENROLLED],
      tutorId: TUTOR,
      classId: CLASS_ID,
      onlyUnassigned: true,
    });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: [ENROLLED] },
        role: 'STUDENT',
        OR: [{ tutorId: null }, { tutorId: TUTOR }],
      },
      data: { tutorId: TUTOR },
    });
  });

  it('writes nothing when none of the students is in the class', async () => {
    const { repo, db } = await build([]);
    await expect(
      repo.setStudentsTutor({
        studentIds: [NOT_ENROLLED],
        tutorId: TUTOR,
        classId: CLASS_ID,
        onlyUnassigned: true,
      }),
    ).resolves.toBe(0);
    expect(db.user.updateMany).not.toHaveBeenCalled();
  });
});
