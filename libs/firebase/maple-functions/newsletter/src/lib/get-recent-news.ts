/**
 * `newsletter/getRecentNews`: the last few newsletters, for the website.
 *
 * Anyone can call this, so MailerLite is asked at most once per
 * `CACHE_MS` per instance however many people do. When it cannot answer, the
 * last good list is served, or none: news is an extra, never an error.
 */
import {
  listNewsletters,
  type MailerLiteConnection,
} from '@maple/firebase/mailerlite';
import type { NewsItem } from '@maple/ts/firebase/api-types';

export const NEWS_COUNT = 4;
export const CACHE_MS = 15 * 60 * 1000;
/** After a failure, wait this long before asking again. */
export const RETRY_MS = 60 * 1000;

let cached: { items: NewsItem[]; until: number } | undefined;
let pending: Promise<NewsItem[]> | undefined;

async function refresh(connection: MailerLiteConnection): Promise<NewsItem[]> {
  try {
    const items = (await listNewsletters(connection)).slice(0, NEWS_COUNT);
    cached = { items, until: Date.now() + CACHE_MS };
  } catch (err) {
    console.error('[newsletter] could not read recent newsletters', err);
    cached = { items: cached?.items ?? [], until: Date.now() + RETRY_MS };
  }
  return cached.items;
}

export async function getRecentNews(
  connection: MailerLiteConnection,
): Promise<NewsItem[]> {
  if (cached && Date.now() < cached.until) return cached.items;
  pending ??= refresh(connection).finally(() => {
    pending = undefined;
  });
  return pending;
}
