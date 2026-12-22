import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listNewsletters } = vi.hoisted(() => ({ listNewsletters: vi.fn() }));
vi.mock('@maple/firebase/mailerlite', () => ({ listNewsletters }));

const connection = { baseUrl: 'https://ml.test', apiKey: 'k' };
const item = (n: number) => ({
  title: `News ${n}`,
  url: `https://preview.mailerlite.io/${n}`,
  sentAt: '2026-12-15T16:00:53.000Z',
});

/** The cache is module state, so each test takes a fresh module. */
async function load() {
  vi.resetModules();
  return import('./get-recent-news');
}

describe('getRecentNews', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    listNewsletters.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the newest few', async () => {
    const { getRecentNews, NEWS_COUNT } = await load();
    listNewsletters.mockResolvedValue([1, 2, 3, 4, 5, 6].map(item));
    const items = await getRecentNews(connection);
    expect(items).toHaveLength(NEWS_COUNT);
    expect(items[0].title).toBe('News 1');
  });

  it('asks MailerLite once for many visitors, then again when it is old', async () => {
    const { getRecentNews, CACHE_MS } = await load();
    listNewsletters.mockResolvedValue([item(1)]);
    await Promise.all([getRecentNews(connection), getRecentNews(connection)]);
    await getRecentNews(connection);
    expect(listNewsletters).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(CACHE_MS + 1);
    await getRecentNews(connection);
    expect(listNewsletters).toHaveBeenCalledTimes(2);
  });

  it('serves the last good list through an outage', async () => {
    const { getRecentNews, CACHE_MS } = await load();
    listNewsletters.mockResolvedValueOnce([item(1)]);
    await getRecentNews(connection);
    vi.advanceTimersByTime(CACHE_MS + 1);
    listNewsletters.mockRejectedValue(new Error('down'));
    expect(await getRecentNews(connection)).toEqual([item(1)]);
  });

  it('answers with nothing when it never worked, and waits before retrying', async () => {
    const { getRecentNews, RETRY_MS } = await load();
    listNewsletters.mockRejectedValue(new Error('down'));
    expect(await getRecentNews(connection)).toEqual([]);
    await getRecentNews(connection);
    expect(listNewsletters).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETRY_MS + 1);
    await getRecentNews(connection);
    expect(listNewsletters).toHaveBeenCalledTimes(2);
  });
});
