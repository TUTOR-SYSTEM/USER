import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { StudentService } from 'src/features/student/student.service';
import { StudentRepository } from 'src/features/student/student.repository';
import { RmqProducer } from 'src/features/rabbitmq/rmq.producer';
import { ERROR_MESSAGES } from 'src/data/constants';

const ACTOR = { id: '22222222-2222-4222-8222-222222222222', role: 'TUTOR' as const };

/** S5: each parent-email lookup spends one unit of the actor's hourly budget. */
describe('StudentService parent-email budget (S5)', () => {
  let service: StudentService;
  let rmq: { send: jest.Mock };

  beforeEach(async () => {
    rmq = { send: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      providers: [
        StudentService,
        { provide: StudentRepository, useValue: {} },
        { provide: RmqProducer, useValue: rmq },
      ],
    }).compile();
    service = moduleRef.get(StudentService);
  });

  const check = () =>
    (
      service as unknown as { assertParentEmailCheckAllowed: (a: unknown) => Promise<void> }
    ).assertParentEmailCheckAllowed(ACTOR);

  it('counts per actor with a one-hour window through redis.incr', async () => {
    rmq.send.mockResolvedValue({ count: 1 });
    await check();
    expect(rmq.send).toHaveBeenCalledWith(
      'redis.incr',
      { key: `student-create-rate:${ACTOR.id}`, windowSeconds: 3600 },
      2000,
      0,
    );
  });

  it('allows up to the hourly budget and refuses beyond it with 429', async () => {
    rmq.send.mockResolvedValue({ count: 60 });
    await expect(check()).resolves.toBeUndefined();

    rmq.send.mockResolvedValue({ count: 61 });
    const error = await check().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect((error as HttpException).message).toBe(ERROR_MESSAGES.TOO_MANY_PARENT_EMAIL_CHECKS);
  });

  it('fails closed when the counter is unavailable or answers without a count', async () => {
    rmq.send.mockRejectedValue(new Error('down'));
    await expect(check()).rejects.toBeInstanceOf(ServiceUnavailableException);

    rmq.send.mockResolvedValue({});
    await expect(check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
