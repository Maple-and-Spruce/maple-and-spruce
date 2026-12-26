'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessageFor, type RequestState } from '@maple/ts/domain';
import type {
  GetGiftSeatRequest,
  GetGiftSeatResponse,
  GetPrintableGiftCardResponse,
  IssueGiftCardRequest,
  MarkClassCertificateRequest,
  PrintGiftCertificatesRequest,
  ReplaceGiftCardRequest,
  CloseGiftCardRequest,
} from '@maple/ts/firebase/api-types';
import { createClient, giftCardsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState, useLiveRequestState } from './use-request-state';

const api = createClient(giftCardsApi, callRoute);

const GIFT_CARDS_KEY = ['giftCards'];

/** Everything the page asks for or changes when told to. Nothing here is cached. */
const actions = {
  /** The card's full code. Each call is logged on the server. */
  revealGiftCardCode: async (id: string): Promise<string> =>
    (await api.revealGiftCardCode({ id })).code,

  /**
   * Make a register-sold card a class voucher (#310). Writes our record
   * only; nothing changes in Square.
   */
  markClassCertificate: (request: MarkClassCertificateRequest) => api.markClassCertificate(request),

  /** Give a free card (#310): makes and loads a card in Square. */
  issueGiftCard: (request: IssueGiftCardRequest) => api.issueGiftCard(request),

  /**
   * Print a batch of certificates (#314): makes and loads each card in Square.
   * A partial batch comes back with `error` set, not as a throw.
   */
  printGiftCertificates: (request: PrintGiftCertificatesRequest) => api.printGiftCertificates(request),

  /**
   * Who bought a card at the register (#332), read live from Square. Nothing
   * about the customer is stored.
   */
  fetchGiftCardBuyer: (id: string) => api.getGiftCardBuyer({ id }),

  /** Cards found by a customer's name, email or phone (#332). */
  searchGiftCardsByCustomer: (query: string) => api.searchGiftCardsByCustomer({ query }),

  /**
   * Replace a lost card (#332): moves its balance to a new card and turns the
   * lost one off. Retry with the same key to finish a half-done replacement.
   */
  replaceGiftCard: (request: ReplaceGiftCardRequest) => api.replaceGiftCard(request),

  /**
   * Refund a card bought online (left at $0), or turn any card off.
   * Retrying finishes a half-done one; the server keys every step by the card.
   */
  closeGiftCard: (request: CloseGiftCardRequest) => api.closeGiftCard(request),
};

/**
 * The admin Gift Cards page (#297), served by the `giftCards` router. Square
 * owns every card; these calls read it back live, so a refresh shows as
 * loading rather than leaving old balances up.
 */
export function useGiftCards() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...GIFT_CARDS_KEY, 'list'],
    queryFn: () => api.getGiftCards({}),
    staleTime: 0,
  });
  return {
    giftCardsState: useLiveRequestState(query, 'Failed to load gift cards'),
    fetchGiftCards: useCallback(
      () => queryClient.invalidateQueries({ queryKey: [...GIFT_CARDS_KEY, 'list'] }),
      [queryClient]
    ),
    ...actions,
  };
}

/**
 * One card and its history; `null` loads nothing.
 *
 * Keyed by the card, so a slow answer about one card can never appear under
 * another, and dropped as soon as the card is closed.
 */
export function useGiftCard(id: string | null) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...GIFT_CARDS_KEY, 'card', id],
    queryFn: () => api.getGiftCard({ id: id as string }),
    enabled: id !== null,
    staleTime: 0,
    gcTime: 0,
  });
  return {
    giftCardState: useLiveRequestState(query, 'Failed to load card'),
    /** Reloads it if it is open. */
    reloadGiftCard: useCallback(
      (cardId: string) =>
        queryClient.invalidateQueries({ queryKey: [...GIFT_CARDS_KEY, 'card', cardId] }),
      [queryClient]
    ),
  };
}

/**
 * One printed batch with every full code, for the print view only (#314).
 * Each read is logged on the server with who asked. The codes spend like
 * cash, so they are dropped when the page closes.
 */
export function useCertificateBatch(batchId: string) {
  const query = useQuery({
    queryKey: [...GIFT_CARDS_KEY, 'batch', batchId],
    queryFn: () => api.getCertificateBatch({ batchId }),
    enabled: batchId !== '',
    staleTime: 0,
    gcTime: 0,
  });
  return { batchState: useConfirmedRequestState(query, 'Failed to load the certificates') };
}

/**
 * Something behind the secret part of an emailed link, read once. Undefined
 * means the link is not read yet, so nothing is called.
 *
 * Not in the query cache: these pages are outside the admin app.
 */
function useLinkedItem<T>(
  token: string | undefined,
  fetchItem: (token: string) => Promise<T>,
  messages: { incomplete: string; failed: string }
): RequestState<T> {
  const [state, setState] = useState<RequestState<T>>({ status: 'idle' });
  const { incomplete, failed } = messages;

  useEffect(() => {
    if (token === undefined) return;
    if (!token) {
      setState({ status: 'error', error: incomplete });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    fetchItem(token)
      .then((data) => {
        if (!cancelled) setState({ status: 'success', data });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', error: errorMessageFor(error, failed) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, fetchItem, incomplete, failed]);

  return state;
}

const fetchPrintableGiftCard = (token: string) => api.getPrintableGiftCard({ token });

/**
 * The gift card or class voucher behind a buyer's print link (#371), with its
 * code. Public: the token (the part of the link after `#`) is the key.
 */
export function usePrintableGiftCard(token: string | undefined) {
  const cardState = useLinkedItem<GetPrintableGiftCardResponse>(token, fetchPrintableGiftCard, {
    incomplete:
      'This gift card link is not complete. Open it again from your email, or copy the whole link.',
    failed: 'We could not load your gift card. Please try again.',
  });
  return { cardState };
}

const fetchGiftSeat = (token: string) =>
  callRoute<GetGiftSeatRequest, GetGiftSeatResponse>('publicSite', 'getGiftSeat', { token });

/** The class seat behind the link in a gift's confirmation email. Public too. */
export function useGiftSeat(token: string | undefined) {
  const seatState = useLinkedItem<GetGiftSeatResponse>(token, fetchGiftSeat, {
    incomplete:
      'This link is not complete. Open it again from your email, or copy the whole link.',
    failed: 'We could not load your card. Please try again.',
  });
  return { seatState };
}
