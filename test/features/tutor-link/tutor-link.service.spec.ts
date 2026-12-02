import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TutorLinkService } from 'src/features/tutor-link/tutor-link.service';

const TUTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const CLASS_ID = '33333333-3333-4333-8333-333333333333';
const STUDENT = '44444444-4444-4444-8444-444444444444';
const PARENT = '55555555-5555-4555-8555-555555555555';

function repoMock() {
  return {
    findClassTutorId: jest.fn().mockResolvedValue(TUTOR),
    setStudentsTutor: jest.fn().mockResolvedValue(1),
    countEnrollments: jest.fn().mockResolvedValue(0),
    findStudentParentId: jest.fn().mockResolvedValue(PARENT),
    clearStudentParent: jest.fn().mockResolvedValue(undefined),
    countChildrenManagedBy: jest.fn().mockResolvedValue(0),
    clearParentTutor: jest.fn().mockResolvedValue(undefined),
  };
}

describe('TutorLinkService', () => {
  let repo: ReturnType<typeof repoMock>;
  let service: TutorLinkService;

  beforeEach(() => {
    repo = repoMock();
    service = new TutorLinkService(repo as never);
  });

  describe('linkStudentsToTutor', () => {
    it('sets the class tutor, not a tutor id from the caller', async () => {
      await service.linkStudentsToTutor(
        { id: TUTOR, role: 'TUTOR' },
        { classId: CLASS_ID, studentIds: [STUDENT] },
      );
      expect(repo.setStudentsTutor).toHaveBeenCalledWith([STUDENT], TUTOR);
    });

    it('refuses a tutor acting for a class they do not teach', async () => {
      await expect(
        service.linkStudentsToTutor(
          { id: OTHER, role: 'TUTOR' },
          { classId: CLASS_ID, studentIds: [STUDENT] },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(repo.setStudentsTutor).not.toHaveBeenCalled();
    });

    it('lets ADMIN act for any class', async () => {
      await service.linkStudentsToTutor(
        { id: OTHER, role: 'ADMIN' },
        { classId: CLASS_ID, studentIds: [STUDENT] },
      );
      expect(repo.setStudentsTutor).toHaveBeenCalledWith([STUDENT], TUTOR);
    });

    it('refuses a role that is neither TUTOR nor ADMIN', async () => {
      await expect(
        service.linkStudentsToTutor(
          { id: TUTOR, role: 'PARENT' },
          { classId: CLASS_ID, studentIds: [STUDENT] },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('404s on an unknown class', async () => {
      repo.findClassTutorId.mockResolvedValue(null);
      await expect(
        service.linkStudentsToTutor(
          { id: TUTOR, role: 'TUTOR' },
          { classId: CLASS_ID, studentIds: [STUDENT] },
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('releaseStudentParent', () => {
    it('keeps the parent link while the student is enrolled somewhere', async () => {
      repo.countEnrollments.mockResolvedValue(2);
      const out = await service.releaseStudentParent(
        { id: TUTOR, role: 'TUTOR' },
        { classId: CLASS_ID, studentId: STUDENT },
      );
      expect(out.released).toBe(false);
      expect(repo.clearStudentParent).not.toHaveBeenCalled();
    });

    it('clears the student parent, then the parent tutor when no other child is managed', async () => {
      const out = await service.releaseStudentParent(
        { id: TUTOR, role: 'TUTOR' },
        { classId: CLASS_ID, studentId: STUDENT },
      );
      expect(out.released).toBe(true);
      expect(repo.clearStudentParent).toHaveBeenCalledWith(STUDENT);
      expect(repo.clearParentTutor).toHaveBeenCalledWith(PARENT, TUTOR);
    });

    it('keeps the parent tutor while another child is still managed', async () => {
      repo.countChildrenManagedBy.mockResolvedValue(1);
      await service.releaseStudentParent(
        { id: TUTOR, role: 'TUTOR' },
        { classId: CLASS_ID, studentId: STUDENT },
      );
      expect(repo.clearParentTutor).not.toHaveBeenCalled();
    });

    it('does nothing for a student without a parent', async () => {
      repo.findStudentParentId.mockResolvedValue(null);
      const out = await service.releaseStudentParent(
        { id: TUTOR, role: 'TUTOR' },
        { classId: CLASS_ID, studentId: STUDENT },
      );
      expect(out.released).toBe(false);
      expect(repo.clearStudentParent).not.toHaveBeenCalled();
    });
  });
});
