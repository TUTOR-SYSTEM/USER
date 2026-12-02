import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  linkStudentsToTutorSchema,
  releaseStudentParentSchema,
  type LinkStudentsToTutorDto,
  type ReleaseStudentParentDto,
} from '@packages/entities/tutor-link';
import { parseRpcPayload, splitRpcActor, type RpcActorPayload } from '@packages/helpers';
import { TutorLinkService } from './tutor-link.service';

/**
 * Called by tutor-service's class flow over `user_queue` (report TS-23). The actor is the gateway-
 * signed user; the handler validates the payload and delegates to TutorLinkService.
 */
@Controller()
export class TutorLinkRpcController {
  constructor(private readonly service: TutorLinkService) {}

  @MessagePattern('user.linkStudentsToTutor')
  async linkStudentsToTutor(@Payload() payload: LinkStudentsToTutorDto & RpcActorPayload) {
    const { actor, rest } = splitRpcActor(payload);
    return this.service.linkStudentsToTutor(
      actor,
      parseRpcPayload<LinkStudentsToTutorDto>(linkStudentsToTutorSchema, rest),
    );
  }

  @MessagePattern('user.releaseStudentParent')
  async releaseStudentParent(@Payload() payload: ReleaseStudentParentDto & RpcActorPayload) {
    const { actor, rest } = splitRpcActor(payload);
    return this.service.releaseStudentParent(
      actor,
      parseRpcPayload<ReleaseStudentParentDto>(releaseStudentParentSchema, rest),
    );
  }
}
