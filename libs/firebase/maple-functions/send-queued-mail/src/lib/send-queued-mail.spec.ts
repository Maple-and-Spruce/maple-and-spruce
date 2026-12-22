import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  options: {} as Record<string, unknown>,
  deliverMail: vi.fn(),
  createTransport: vi.fn(() => ({})),
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: (options: Record<string, unknown>, handler: unknown) => {
    mocks.options = options;
    return handler;
  },
}));
vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ name, value: () => 'app-password' }),
}));
vi.mock('@maple/firebase/database', () => ({ getDb: () => 'db' }));
vi.mock('nodemailer', () => ({ createTransport: mocks.createTransport }));
vi.mock('./deliver-mail', () => ({ deliverMail: mocks.deliverMail }));

import { sendQueuedMail } from './send-queued-mail';

const run = (trigger: unknown = sendQueuedMail) =>
  (trigger as unknown as (event: unknown) => Promise<void>)({
    params: { mailId: 'm1' },
    data: { ref: 'ref', data: () => ({ to: 'robin@example.com' }) },
  });

describe('sendQueuedMail', () => {
  let log: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    mocks.deliverMail.mockReset().mockResolvedValue('sent');
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('watches new mail and asks Firebase to retry when it throws', () => {
    expect(mocks.options).toMatchObject({ document: 'mail/{mailId}', retry: true });
  });

  it('sends, and logs the id but never the recipient', async () => {
    await run();
    expect(mocks.deliverMail).toHaveBeenCalledWith('db', 'ref', {});
    expect(JSON.stringify(log.mock.calls)).toContain('m1');
    expect(JSON.stringify(log.mock.calls)).not.toContain('robin@example.com');
  });

  it('signs in as katie@ and keeps the name families already see', async () => {
    // A fresh copy, since the connection is made once per instance.
    vi.resetModules();
    await run((await import('./send-queued-mail')).sendQueuedMail);
    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: 'katie@mapleandsprucefolkarts.com', pass: 'app-password' },
      }),
      { from: 'Maple & Spruce Folk Arts Collective <katie@mapleandsprucefolkarts.com>' }
    );
  });

  it('logs a failed delivery as an error', async () => {
    mocks.deliverMail.mockResolvedValue('failed');
    await run();
    expect(error).toHaveBeenCalledWith('[sendQueuedMail]', { mailId: 'm1', result: 'failed' });
  });

  it('lets a sign-in failure through, which is what triggers the retry', async () => {
    mocks.deliverMail.mockRejectedValue(new Error('Invalid login'));
    await expect(run()).rejects.toThrow('Invalid login');
  });

  it('sends nothing from the emulator', async () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', 'true');
    await run();
    expect(mocks.deliverMail).not.toHaveBeenCalled();
  });
});
