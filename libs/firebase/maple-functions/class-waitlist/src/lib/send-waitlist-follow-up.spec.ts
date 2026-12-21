import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  createLinkToken: vi.fn(),
  queueMail: vi.fn(),
  template: vi.fn(),
}));

vi.mock('./load-mailable-follow-ups', () => ({ loadMailableFollowUps: mocks.load }));
vi.mock('@maple/firebase/database', () => ({
  ClassWaitlistRepository: { claimFollowUp: mocks.claim, releaseFollowUp: mocks.release },
  EmailOptOutRepository: { createLinkToken: mocks.createLinkToken },
  getDb: () => ({ collection: () => ({ doc: () => ({ get: mocks.template }) }) }),
}));
vi.mock('@maple/firebase/functions', () => ({
  queueMail: mocks.queueMail,
  throwFailedPrecondition: (m: string) => {
    throw new Error(m);
  },
  throwInvalidArgument: (m: string) => {
    throw new Error(m);
  },
}));

import { sendWaitlistFollowUp } from './send-waitlist-follow-up';

const ML = { baseUrl: 'https://ml.test', apiKey: 'k' };
const PORTAL = 'https://portal.example.com';
const person = (email: string) => ({
  email,
  waitedFor: 'Studio Series',
  joinedAt: '2026-11-01T00:00:00.000Z',
  offers: [{ classId: 'jan', name: 'January Studio', when: 'Jan 10', price: '$120', url: 'u' }],
  signups: [{ classId: 'past', id: email }],
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.load.mockResolvedValue([
    {
      categoryId: 'studio',
      categoryName: 'Stained Glass Studio Series',
      people: [person('robin@example.com'), person('olive@example.com')],
    },
  ]);
  mocks.template.mockResolvedValue({ exists: true });
  mocks.claim.mockResolvedValue(true);
  mocks.createLinkToken.mockResolvedValue('tok');
  mocks.queueMail.mockResolvedValue(true);
});

const send = (emails: string[], categoryId = 'studio') =>
  sendWaitlistFollowUp({ categoryId, emails }, PORTAL, ML);

describe('sendWaitlistFollowUp', () => {
  it('emails only the ticked people, with an opt-out link', async () => {
    expect(await send(['Robin@example.com'])).toEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(mocks.queueMail).toHaveBeenCalledOnce();
    expect(mocks.queueMail).toHaveBeenCalledWith({
      to: 'robin@example.com',
      templateName: 'waitlist-follow-up',
      sender: 'maple-spruce',
      data: expect.objectContaining({
        subject: 'Open spots: Stained Glass Studio Series',
        optOutUrl: `${PORTAL}/email-opt-out#tok`,
      }),
    });
  });

  it('never emails an address that is not on the rebuilt list', async () => {
    expect(await send(['stranger@example.com', 'robin@example.com'])).toEqual({
      sent: 1,
      skipped: 1,
      failed: 0,
    });
    expect(await send(['robin@example.com'], 'other')).toEqual({ sent: 0, skipped: 1, failed: 0 });
  });

  it('insists on the MailerLite check, and emails nobody when it fails', async () => {
    mocks.load.mockRejectedValue(new Error('MailerLite down'));
    await expect(send(['robin@example.com'])).rejects.toThrow('MailerLite down');
    expect(mocks.load).toHaveBeenCalledWith(ML, { requireMailerLite: true }, expect.any(Date));
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it('skips someone another send has claimed', async () => {
    mocks.claim.mockResolvedValueOnce(false);
    expect(await send(['robin@example.com', 'olive@example.com'])).toEqual({
      sent: 1,
      skipped: 1,
      failed: 0,
    });
  });

  it('puts one person back when their email fails, and still emails the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.queueMail.mockRejectedValueOnce(new Error('down'));
    expect(await send(['robin@example.com', 'olive@example.com'])).toEqual({
      sent: 1,
      skipped: 0,
      failed: 1,
    });
    expect(mocks.release).toHaveBeenCalledWith([{ classId: 'past', id: 'robin@example.com' }]);
  });

  it('claims nobody while the email template is missing', async () => {
    mocks.template.mockResolvedValue({ exists: false });
    await expect(send(['robin@example.com'])).rejects.toThrow('nothing was sent');
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it('refuses to send with nobody chosen or without an opt-out address', async () => {
    await expect(send([])).rejects.toThrow('Choose at least one person');
    await expect(
      sendWaitlistFollowUp({ categoryId: 'studio', emails: ['robin@example.com'] }, undefined, ML)
    ).rejects.toThrow('ADMIN_PORTAL_URL');
    expect(mocks.claim).not.toHaveBeenCalled();
  });
});
