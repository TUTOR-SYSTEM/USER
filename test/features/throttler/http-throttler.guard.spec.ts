import type { ExecutionContext } from '@nestjs/common';
import { HttpThrottlerGuard } from 'src/features/throttler/http-throttler.guard';

/** Exposes the protected `shouldSkip` for the test. */
class TestGuard extends HttpThrottlerGuard {
  skip(context: ExecutionContext) {
    return this.shouldSkip(context);
  }
}

describe('HttpThrottlerGuard', () => {
  const guard = new TestGuard({} as never, {} as never, {} as never);
  const ctx = (type: string) => ({ getType: () => type }) as unknown as ExecutionContext;

  it('rate-limits HTTP requests', async () => {
    await expect(guard.skip(ctx('http'))).resolves.toBe(false);
  });

  it('skips RabbitMQ handlers, which the gateway already rate-limits', async () => {
    await expect(guard.skip(ctx('rpc'))).resolves.toBe(true);
  });
});
