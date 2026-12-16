import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import helmet from 'helmet';
import { HttpThrottleModule } from 'src/features/throttler/throttler.module';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return 'ok';
  }
}

it('returns 429 after the short bucket and sets helmet headers', async () => {
  const mod = await Test.createTestingModule({
    imports: [HttpThrottleModule],
    controllers: [PingController],
  }).compile();
  const app: INestApplication = mod.createNestApplication();
  app.use(helmet({ contentSecurityPolicy: false }));
  await app.init();
  const codes: number[] = [];
  let headers: Record<string, string> = {};
  for (let i = 0; i < 4; i += 1) {
    const res = await request(app.getHttpServer()).get('/ping');
    codes.push(res.status);
    headers = res.headers as Record<string, string>;
  }
  expect(codes).toEqual([200, 200, 200, 429]);
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-powered-by']).toBeUndefined();
  await app.close();
});
