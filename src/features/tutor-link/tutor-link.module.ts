import { Module } from '@nestjs/common';
import { TutorLinkRepository } from './tutor-link.repository';
import { TutorLinkRpcController } from './tutor-link.rpc.controller';
import { TutorLinkService } from './tutor-link.service';

@Module({
  controllers: [TutorLinkRpcController],
  providers: [TutorLinkService, TutorLinkRepository],
  exports: [TutorLinkService],
})
export class TutorLinkModule {}
