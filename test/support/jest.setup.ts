import { ConsoleLogger } from '@nestjs/common';

// Không in log `[Nest]` khi chạy test. Chặn ở tầng ghi ra của ConsoleLogger, nên vẫn hiệu lực khi
// `Test.createTestingModule` thay logger, và các test spy `Logger.prototype.*` vẫn hoạt động.
const output = ConsoleLogger.prototype as unknown as Record<
  'printMessages' | 'printStackTrace',
  () => void
>;
output.printMessages = () => {};
output.printStackTrace = () => {};
