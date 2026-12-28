import { notifyRecipients } from 'src/packages/helpers/notify.helper';

const SENDER = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const A = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const B = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

describe('notifyRecipients', () => {
  const makeClient = (impl?: (userId: string) => Promise<unknown>) => ({
    send: jest.fn((_pattern: string, msg: { userId: string }) =>
      impl ? impl(msg.userId) : Promise.resolve({}),
    ),
  });

  it('sends one notification.create per unique recipient, as role SYSTEM', async () => {
    const client = makeClient();
    await notifyRecipients(client as never, {
      senderId: SENDER,
      recipients: [A, null, A, undefined, B, ''],
      type: 'STUDENT',
      title: 't',
      content: 'c',
      redirectUrl: '/classes/1',
    });
    expect(client.send).toHaveBeenCalledTimes(2);
    expect(client.send).toHaveBeenCalledWith(
      'notification.create',
      {
        role: 'SYSTEM',
        type: 'STUDENT',
        title: 't',
        content: 'c',
        senderId: SENDER,
        userId: A,
        redirectUrl: '/classes/1',
      },
      5000,
      0,
    );
  });

  it('tags each student with its own studentId only when studentRecipients is set', async () => {
    const client = makeClient();
    await notifyRecipients(client as never, {
      senderId: SENDER,
      recipients: [A],
      type: 'SYSTEM',
      title: 't',
      content: 'c',
      studentRecipients: true,
    });
    expect(client.send.mock.calls[0][1]).toMatchObject({ studentId: A });

    await notifyRecipients(client as never, {
      senderId: SENDER,
      recipients: [B],
      type: 'STUDENT',
      title: 't',
      content: 'c',
    });
    expect(client.send.mock.calls[1][1]).not.toHaveProperty('studentId');
  });

  it('does nothing without a sender or recipients', async () => {
    const client = makeClient();
    await notifyRecipients(client as never, {
      senderId: '',
      recipients: [A],
      type: 'SYSTEM',
      title: 't',
      content: 'c',
    });
    await notifyRecipients(client as never, {
      senderId: SENDER,
      recipients: [null],
      type: 'SYSTEM',
      title: 't',
      content: 'c',
    });
    expect(client.send).not.toHaveBeenCalled();
  });

  it('never throws when a send fails', async () => {
    const client = makeClient(() => Promise.reject(new Error('rmq down')));
    await expect(
      notifyRecipients(client as never, {
        senderId: SENDER,
        recipients: [A, B],
        type: 'SYSTEM',
        title: 't',
        content: 'c',
      }),
    ).resolves.toBeUndefined();
  });
});
