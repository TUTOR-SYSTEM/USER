import {
  BadRequestException,
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Public } from '@packages/decorators';
import { RmqListenerState } from './features/rabbitmq/rmq-listener-state';
import { ApiTags, ApiOperation, ApiResponse as SwaggerResponse } from '@nestjs/swagger';
import { AppService } from './app.service';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';
import { RmqProducer } from './features/rabbitmq/rmq.producer';
import { PrismaService } from './database/database.module';

/** Debug RPCs log the shape of what they receive, never the values (it may carry personal data). */
function describePayload(data: unknown): string {
  if (data === null || typeof data !== 'object') return typeof data;
  return `{${Object.keys(data).join(',')}}`;
}

@ApiTags('Health')
@Controller()
export class AppController {
  private readonly logger = new Logger(AppController.name);
  constructor(
    private readonly appService: AppService,
    private readonly rmqProducer: RmqProducer,
    private readonly db: PrismaService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Health check', description: 'Returns a simple health check response' })
  @SwaggerResponse({
    status: 200,
    description: 'Server is running',
    schema: { type: 'string', example: 'Hello World!' },
  })
  getHello(): string {
    return this.appService.getHello();
  }

  /** Readiness for deploys: 503 until the RPC listener is consuming and the database answers. */
  @Get('health/ready')
  @Public()
  async ready(): Promise<{ status: 'ok' }> {
    if (!RmqListenerState.bound) throw new ServiceUnavailableException('rabbitmq not ready');
    try {
      await this.db.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('database not ready');
    }
    return { status: 'ok' };
  }

  @EventPattern('kafka.emit')
  emitRequestFromKafka(@Payload() data: unknown): void {
    this.logger.log(`[EMIT] kafka.ping <- gateway, payload=${describePayload(data)}`);
  }

  @MessagePattern('kafka.ping')
  sendRequestFromKafka(@Payload() data: unknown): void {
    this.logger.log(`[EMIT] kafka.ping <- gateway, payload=${describePayload(data)}`);
  }

  @MessagePattern('kafka.user.error')
  receivedError(@Payload() data: unknown): void {
    this.logger.log(`[SEND] kafka.ping <- gateway, payload=${describePayload(data)}`);
    throw new BadRequestException('data from user failed ...');
  }

  @MessagePattern('kafka.send')
  handleKafkaSend(@Payload() data: unknown) {
    const startTime = Date.now();
    const requestId = `user-${Date.now()}-${Math.random().toString(36).substring(7)}`;

    this.logger.log(
      `[RECEIVE-START] requestId=${requestId} kafka.send <- gateway, payload=${describePayload(data)}`,
    );

    try {
      const userData = data as {
        email?: string;
        firstName?: string;
        lastName?: string;
        username?: string;
        role?: string;
        timestamp?: string;
      };

      // Log processing start
      this.logger.log(`[PROCESSING] requestId=${requestId} processing user data...`);

      // Process the data received from gateway
      const response = {
        statusCode: 200,
        message: 'User data processed successfully',
        data: {
          userId: 'generated-uuid-' + Date.now(),
          email: userData.email || 'no-email',
          fullName: `${userData.firstName || 'N/A'} ${userData.lastName || 'N/A'}`.trim(),
          username: userData.username || 'no-username',
          role: userData.role || 'STUDENT',
          processedAt: new Date().toISOString(),
          receivedAt: userData.timestamp,
        },
      };

      const processingDuration = Date.now() - startTime;
      this.logger.log(
        `[RESPONSE-READY] requestId=${requestId} kafka.send -> gateway, duration=${processingDuration}ms, responseShape=${describePayload(response)}`,
      );

      return response;
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logger.error(
        `[RECEIVE-FAILED] requestId=${requestId} kafka.send processing error, duration=${duration}ms, error=${
          error instanceof Error ? error.message : JSON.stringify(error)
        }, stack=${error instanceof Error ? error.stack : ''}`,
      );
      throw error;
    }
  }

  /**
   * Database health. Runs a constant query only: it never loads user rows, and it returns no
   * personal data or row counts (an unauthenticated publisher must not learn account statistics).
   */
  @MessagePattern('health.postgres')
  async checkPostgresHealth(): Promise<unknown> {
    this.logger.log('[HEALTH] Checking PostgreSQL connection');
    try {
      await this.db.$queryRaw`SELECT 1`;

      return {
        status: 'healthy',
        database: 'PostgreSQL',
        connection: 'connected',
        timestamp: new Date().toISOString(),
        message: 'Database connection is healthy',
      };
    } catch (error) {
      this.logger.error(`[HEALTH] PostgreSQL connection failed: ${error}`);
      return {
        status: 'unhealthy',
        database: 'PostgreSQL',
        connection: 'failed',
        timestamp: new Date().toISOString(),
        message: 'Database connection failed',
      };
    }
  }
}
