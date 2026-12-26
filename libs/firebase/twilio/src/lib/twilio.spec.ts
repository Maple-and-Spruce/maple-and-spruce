import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendText, TwilioError } from './twilio';

const config = {
  baseUrl: 'https://twilio.test',
  accountSid: 'ACtest',
  apiKeySid: 'SKtest',
  apiKeySecret: 'secret',
  messagingServiceSid: 'MGtest',
};
const text = { to: '+13045550123', body: 'Hi & hello', validForSeconds: 60 };
const fetchMock = vi.fn();

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const answer = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('sendText', () => {
  it('posts the text through the messaging service', async () => {
    answer(201, { sid: 'SM1' });
    await sendText(config, text);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://twilio.test/2010-04-01/Accounts/ACtest/Messages.json'
    );
    expect(init.headers.Authorization).toBe(
      `Basic ${Buffer.from('SKtest:secret').toString('base64')}`
    );
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({
      To: '+13045550123',
      MessagingServiceSid: 'MGtest',
      Body: 'Hi & hello',
      ValidityPeriod: '60',
    });
  });

  it.each([
    [400, 21610, true],
    [400, 21211, true],
    [429, 20429, false],
    [401, 20003, false],
  ])('reports %s / %s', async (status, code, permanent) => {
    answer(status, { code, message: "The 'To' number +13045550123 is bad" });
    const error = await sendText(config, text).catch((e) => e);
    expect(error).toBeInstanceOf(TwilioError);
    expect(error.isPermanent).toBe(permanent);
    // The customer's number must not reach the logs.
    expect(error.message).not.toContain('555');
  });

  it('copes with an answer that is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 502 }));
    const error = await sendText(config, text).catch((e) => e);
    expect(error).toMatchObject({ status: 502, code: undefined, isPermanent: false });
  });
});
