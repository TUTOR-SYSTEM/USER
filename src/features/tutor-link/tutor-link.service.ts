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
    const linked = await this.repo.setStudentsTutor({
      studentIds: dto.studentIds,
      tutorId,
      classId: dto.classId,
      // A tutor may only link students they already manage (S16); ADMIN may assign or reassign.
      onlyManagedBy: actor.role !== 'ADMIN',
    });
    return { classId: dto.classId, linked };
  }

  /**
   * Called after a student's enrollment was removed. The parent link is a family relation, not a
   * class enrollment, so removing a student from a class never clears it (it used to, and a re-add
   * then left the student without a parent). Still checks the actor may act for the class.
   */
  async releaseStudentParent(actor: LinkActor, dto: ReleaseStudentParentDto) {
    await this.assertCanActForClass(actor, dto.classId);
    return { studentId: dto.studentId, released: false };
  }
}
