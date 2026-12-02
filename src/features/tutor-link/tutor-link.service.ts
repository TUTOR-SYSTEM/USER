import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ERROR_MESSAGES } from 'src/data/constants';
import type {
  LinkStudentsToTutorDto,
  ReleaseStudentParentDto,
} from '@packages/entities/tutor-link';
import { TutorLinkRepository } from './tutor-link.repository';

type LinkActor = { id: string; role: string };

/**
 * Link operations for tutor-service's class flow (report TS-23). The acting user must be the class's
 * tutor (or ADMIN). The tutor written is always the class's tutor, never a value from the payload.
 */
@Injectable()
export class TutorLinkService {
  constructor(private readonly repo: TutorLinkRepository) {}

  /** Resolves the class tutor and checks the actor may act for that class. */
  private async assertCanActForClass(actor: LinkActor, classId: string): Promise<string> {
    if (actor.role !== 'ADMIN' && actor.role !== 'TUTOR') {
      throw new ForbiddenException(ERROR_MESSAGES.FORBIDDEN_USER_ACTION);
    }
    const tutorId = await this.repo.findClassTutorId(classId);
    if (!tutorId) throw new NotFoundException(ERROR_MESSAGES.CLASS_NOT_FOUND);
    if (actor.role === 'TUTOR' && tutorId !== actor.id) {
      throw new ForbiddenException(ERROR_MESSAGES.FORBIDDEN_USER_ACTION);
    }
    return tutorId;
  }

  async linkStudentsToTutor(actor: LinkActor, dto: LinkStudentsToTutorDto) {
    const tutorId = await this.assertCanActForClass(actor, dto.classId);
    const linked = await this.repo.setStudentsTutor(dto.studentIds, tutorId);
    return { classId: dto.classId, linked };
  }

  /**
   * Called after a student's enrollment was removed. The release is authoritative here: if the
   * student is still enrolled in any class, the parent link stays.
   */
  async releaseStudentParent(actor: LinkActor, dto: ReleaseStudentParentDto) {
    const tutorId = await this.assertCanActForClass(actor, dto.classId);
    if ((await this.repo.countEnrollments(dto.studentId)) > 0) {
      return { studentId: dto.studentId, released: false };
    }
    const parentId = await this.repo.findStudentParentId(dto.studentId);
    if (!parentId) return { studentId: dto.studentId, released: false };

    await this.repo.clearStudentParent(dto.studentId);
    if ((await this.repo.countChildrenManagedBy(parentId, tutorId)) === 0) {
      await this.repo.clearParentTutor(parentId, tutorId);
    }
    return { studentId: dto.studentId, released: true };
  }
}
