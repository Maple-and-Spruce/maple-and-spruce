import { beforeEach, describe, expect, it, vi } from 'vitest';

const { subscribe, trySendMetaCapiEvents } = vi.hoisted(() => ({
  subscribe: vi.fn(),
  trySendMetaCapiEvents: vi.fn(),
}));
vi.mock('@maple/firebase/mailerlite', async (original) => ({
  ...(await original<typeof import('@maple/firebase/mailerlite')>()),
  subscribe,
}));
vi.mock('@maple/firebase/meta-capi', () => ({ trySendMetaCapiEvents }));
vi.mock('@maple/firebase/functions', () => ({
  throwValidationError: (errors: unknown) => {
    throw new Error(`invalid ${JSON.stringify(errors)}`);
  },
}));

import { MailerLiteError } from '@maple/firebase/mailerlite';
import { joinNewsletter } from './join-newsletter';

const services = {
  mailerLite: { baseUrl: 'https://ml.test', apiKey: 'k' },
  meta: { baseUrl: 'https://meta.test', apiVersion: 'v1', pixelId: 'p', accessToken: 't' },
};
const visitor = { ip: '203.0.113.7', userAgent: 'UA' };

describe('joinNewsletter', () => {
  beforeEach(() => {
    subscribe.mockReset().mockResolvedValue(undefined);
    trySendMetaCapiEvents.mockReset().mockResolvedValue(true);
  });

  it('subscribes the address, tidied, and answers with the event id it sent Meta', async () => {
    const answer = await joinNewsletter(
      {
        email: ' Robin@Example.com ',
        metaAttribution: { fbp: 'fb.1', eventSourceUrl: 'https://site.test/' },
        utm: { source: 'instagram' },
      },
      visitor,
      services,
    );
    expect(subscribe).toHaveBeenCalledWith(services.mailerLite, {
      email: 'robin@example.com',
      ip: visitor.ip,
    });
    const [, [event]] = trySendMetaCapiEvents.mock.calls[0];
    expect(event).toMatchObject({
      eventName: 'Lead',
      eventId: answer.eventId,
      eventSourceUrl: 'https://site.test/',
      user: { email: 'robin@example.com', fbp: 'fb.1', ip: visitor.ip },
      customData: { content_category: 'newsletter', utm_source: 'instagram' },
    });
    expect(answer).toEqual({ ok: true, eventId: expect.stringMatching(/^newsletter-/) });
  });

  it.each([undefined, '', 'robin'])('refuses %j before calling anyone', async (email) => {
    await expect(
      joinNewsletter({ email: email as string }, visitor, services),
    ).rejects.toThrow('invalid');
    expect(subscribe).not.toHaveBeenCalled();
    expect(trySendMetaCapiEvents).not.toHaveBeenCalled();
  });

  it('drops a bot without saying so', async () => {
    const answer = await joinNewsletter(
      { email: 'robin@example.com', website: 'https://spam.test' },
      visitor,
      services,
    );
    expect(answer.ok).toBe(true);
    expect(subscribe).not.toHaveBeenCalled();
    expect(trySendMetaCapiEvents).not.toHaveBeenCalled();
  });

  it('says so when MailerLite fails, logs no address, and reports no lead', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    subscribe.mockRejectedValue(
      new MailerLiteError(500, 'could not save robin@example.com'),
    );
    await expect(
      joinNewsletter({ email: 'robin@example.com' }, visitor, services),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('robin');
    expect(trySendMetaCapiEvents).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('blames the address only when MailerLite does', async () => {
    subscribe.mockRejectedValue(new MailerLiteError(422, 'invalid'));
    await expect(
      joinNewsletter({ email: 'robin@example.com' }, visitor, services),
    ).rejects.toThrow('invalid');
  });

  it('keeps the sign-up when Meta does not answer', async () => {
    trySendMetaCapiEvents.mockResolvedValue(false);
    await expect(
      joinNewsletter({ email: 'robin@example.com' }, visitor, services),
    ).resolves.toMatchObject({ ok: true });
  });
});
