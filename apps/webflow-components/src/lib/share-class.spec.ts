import { describe, expect, it } from 'vitest';
import {
  buildClassShare,
  emailShareUrl,
  facebookShareUrl,
  smsShareUrl,
  trackShareClass,
} from './share-class';

const CLASS = {
  classId: 'class-1',
  className: 'Stained Glass Suncatchers',
  slug: 'stained-glass-suncatchers-2',
  startsAt: '2030-05-15T01:00:00.000Z',
};
const URL_WITH_TAGS =
  'https://mapleandsprucefolkarts.com/classes/stained-glass-suncatchers-2?utm_source=share&utm_medium=referral&utm_campaign=registration_share';

describe('buildClassShare', () => {
  it('links to the class page and gives the date in studio time', () => {
    expect(buildClassShare(CLASS)).toEqual({
      title: 'Stained Glass Suncatchers',
      // 1am UTC on the 15th is still the evening of the 14th at the studio.
      text: 'I just signed up for Stained Glass Suncatchers at Maple & Spruce on Tuesday, May 14. Want to join me?',
      url: URL_WITH_TAGS,
    });
  });

  it('says when a class with several sessions starts', () => {
    expect(buildClassShare({ ...CLASS, multipleSessions: true }).text).toContain(
      'starting Tuesday, May 14'
    );
  });

  it.each([undefined, '', 'not a date'])('leaves out a missing date (%s)', (startsAt) => {
    expect(buildClassShare({ ...CLASS, startsAt }).text).toBe(
      'I just signed up for Stained Glass Suncatchers at Maple & Spruce. Want to join me?'
    );
  });

  it('invites a friend to book their own private hour, without the date', () => {
    const { text } = buildClassShare({ ...CLASS, privateHours: true });
    expect(text).toContain('Want to book one too?');
    expect(text).not.toContain('May');
  });
});

describe('share links', () => {
  const share = buildClassShare(CLASS);

  it('puts the message and link in a text', () => {
    const url = smsShareUrl(share);
    expect(url.startsWith('sms:?&body=')).toBe(true);
    expect(decodeURIComponent(url.slice('sms:?&body='.length))).toBe(
      `${share.text} ${share.url}`
    );
  });

  it('escapes the ampersand in the studio name in an email', () => {
    const params = new URLSearchParams(emailShareUrl(share).split('?')[1]);
    expect(params.get('subject')).toBe(CLASS.className);
    expect(params.get('body')).toBe(`${share.text}\n\n${share.url}`);
  });

  it('gives Facebook the whole tagged link', () => {
    expect(new URL(facebookShareUrl(share)).searchParams.get('u')).toBe(
      URL_WITH_TAGS
    );
  });
});

describe('trackShareClass', () => {
  it('pushes a share event, keeping what is already in the dataLayer', () => {
    const win = { dataLayer: [{ event: 'purchase' }] };
    trackShareClass(win, { classId: 'class-1', method: 'text' });
    expect(win.dataLayer).toEqual([
      { event: 'purchase' },
      { event: 'share', method: 'text', content_type: 'class', item_id: 'class-1' },
    ]);
  });

  it('creates the dataLayer when missing and ignores no window', () => {
    const win: { dataLayer?: unknown[] } = {};
    trackShareClass(win, { classId: 'class-1', method: 'native' });
    expect(win.dataLayer).toHaveLength(1);
    expect(() =>
      trackShareClass(null, { classId: 'class-1', method: 'native' })
    ).not.toThrow();
  });
});
