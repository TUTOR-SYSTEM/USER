import { Logger } from '@nestjs/common';

/** Minimal slice of `RmqProducer` this helper needs (keeps packages free of feature imports). */
export interface NotifyClient {
  send<TResponse, TRequest>(
    pattern: string,
    message: TRequest,
    timeoutMs?: number,
    maxRetries?: number,
  ): Promise<TResponse>;
}

export interface NotifyRecipientsInput {
  /** userId of whoever caused the notification (admin/tutor). notification-service requires it. */
  senderId: string;
  /** Empty, missing or duplicate ids are skipped. */
  recipients: Array<string | null | undefined>;
  type: 'SYSTEM' | 'STUDENT' | 'TUTOR';
  title: string;
  content: string;
  redirectUrl?: string;
  /** True when the recipients are the students themselves: each notification is tagged with its own studentId. */
  studentRecipients?: boolean;
}

const logger = new Logger('NotifyRecipients');

/**
 * Sends one in-app notification per recipient through notification-service. Sent as role SYSTEM: the
 * caller already checked the action. Best-effort and never throws: the account write has already
 * happened, so a notification failure only gets logged.
 */
export async function notifyRecipients(
  client: NotifyClient,
  input: NotifyRecipientsInput,
): Promise<void> {
  const ids = [...new Set(input.recipients.filter((id): id is string => !!id))];
  if (!input.senderId || ids.length === 0) return;
  const results = await Promise.allSettled(
    ids.map((userId) =>
      client.send<unknown, Record<string, unknown>>(
        'notification.create',
        {
          role: 'SYSTEM',
          type: input.type,
          title: input.title,
          content: input.content,
          senderId: input.senderId,
          userId,
          ...(input.studentRecipients ? { studentId: userId } : {}),
          ...(input.redirectUrl ? { redirectUrl: input.redirectUrl } : {}),
        },
        5000,
        0,
      ),
    ),
  );
  const failed = results.filter((r) => r.status === 'rejected').length;
  if (failed > 0) logger.warn(`Gửi thông báo "${input.title}" thất bại: ${failed}/${ids.length}`);
}
