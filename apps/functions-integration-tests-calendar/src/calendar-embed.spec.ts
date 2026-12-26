/**
 * `calendarEmbed`, the stable URL the website's calendar page embeds. A plain
 * public GET, not a callable: it reads the saved settings and redirects to the
 * calendar viewer with them in the query string.
 *
 * What the unit spec can't show, because it mocks the repository: a change made
 * in the admin app reaches the redirect, and it works before anyone has saved.
 */
import {
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  setFirestoreDoc,
  callFunctionOrThrow,
  getFunctionUrl,
  ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import type {
  UpdateCalendarEmbedConfigRequest,
  UpdateCalendarEmbedConfigResponse,
} from '@maple/ts/firebase/api-types';

/** What a visitor's browser gets, without following the redirect. */
async function openEmbed(): Promise<{ response: Response; target: URL }> {
  const response = await fetch(getFunctionUrl('calendarEmbed'), {
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  return { response, target: new URL(response.headers.get('location') ?? '') };
}

describe('calendarEmbed', () => {
  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('redirects to the calendar viewer with the default feeds before anything is saved', async () => {
    const { response, target } = await openEmbed();

    expect(response.status).toBe(302);
    expect(response.headers.get('cache-control')).toContain('max-age=300');
    expect(target.pathname).toBe('/calendar.html');
    // Feed paths become full URLs on our hosting domain: the viewer is on
    // another site and can't resolve `/calendar/classes.ics`.
    const feeds = target.searchParams.getAll('url');
    expect(feeds).toContain(
      'https://maple-and-spruce-api.web.app/calendar/classes.ics'
    );
    for (const feed of feeds) {
      expect(feed).toMatch(/^https:\/\/.+\.ics$/);
    }
    expect(target.searchParams.get('timezone')).toBe('America/New_York');
  });

  it('carries the settings and sources saved in the admin app', async () => {
    const admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
    });
    const asAdmin = { idToken: admin.idToken };

    await callFunctionOrThrow<
      UpdateCalendarEmbedConfigRequest,
      UpdateCalendarEmbedConfigResponse
    >({
      functionName: 'calendar/updateCalendarEmbedConfig',
      data: { title: 'Test & Calendar', defaultTab: 'agenda' },
      ...asAdmin,
    });
    for (const [label, enabled] of [
      ['Shown Feed', true],
      ['Hidden Feed', false],
    ] as const) {
      await callFunctionOrThrow({
        functionName: 'calendar/addCalendarEmbedSource',
        data: {
          label,
          url: `https://example.com/${enabled ? 'shown' : 'hidden'}.ics?a=1&b=2`,
          color: 'FF5733',
          enabled,
        },
        ...asAdmin,
      });
    }

    const { target } = await openEmbed();

    expect(target.searchParams.get('title')).toBe('Test & Calendar');
    expect(target.searchParams.get('tab')).toBe('agenda');
    const feeds = target.searchParams.getAll('url');
    expect(feeds).toContain('https://example.com/shown.ics?a=1&b=2');
    expect(feeds.join()).not.toContain('hidden.ics');
  });
});
