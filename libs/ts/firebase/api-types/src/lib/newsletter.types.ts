import type { MetaAttributionPayload } from './meta-attribution.types';

// ============================================================================
// The website's email sign-up and "Our latest news" list (public)
// ============================================================================

export interface JoinNewsletterRequest {
  email: string;
  /**
   * Hidden from people on the form. Anything in it means a bot filled the
   * form in, and the sign-up is quietly dropped.
   */
  website?: string;
  metaAttribution?: MetaAttributionPayload;
  /** The campaign that brought the visitor, from the page's `utm_*`. */
  utm?: {
    source?: string;
    medium?: string;
    campaign?: string;
    content?: string;
    term?: string;
  };
}

/**
 * Deliberately says nothing about whether the address was already on the
 * list: anyone can call this, about anyone's address.
 */
export interface JoinNewsletterResponse {
  ok: true;
  /** Send as the browser Pixel's `eventID`, so Meta counts one `Lead`. */
  eventId: string;
}

export type GetRecentNewsRequest = Record<string, never>;

/** One newsletter that went to the whole list. */
export interface NewsItem {
  /** The email's subject line. */
  title: string;
  /** Its public web version, on MailerLite. */
  url: string;
  /** ISO timestamp. */
  sentAt: string;
}

export interface GetRecentNewsResponse {
  /** Newest first. Empty when there is none, or MailerLite cannot say. */
  items: NewsItem[];
}
