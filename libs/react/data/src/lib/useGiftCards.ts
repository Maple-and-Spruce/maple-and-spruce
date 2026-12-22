'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessageFor, type RequestState } from '@maple/ts/domain';
import type {
  GetCertificateBatchRequest,
  GetCertificateBatchResponse,
  GetGiftCardBuyerRequest,
  GetGiftCardBuyerResponse,
  GetGiftCardRequest,
  GetGiftCardResponse,
  GetGiftCardsRequest,
  GetGiftCardsResponse,
  GetPrintableGiftCardRequest,
  GetPrintableGiftCardResponse,
  IssueGiftCardRequest,
  IssueGiftCardResponse,
  MarkClassCertificateRequest,
  MarkClassCertificateResponse,
  PrintGiftCertificatesRequest,
  PrintGiftCertificatesResponse,
  ReplaceGiftCardRequest,
  CloseGiftCardRequest,
  CloseGiftCardResponse,
  ReplaceGiftCardResponse,
  RevealGiftCardCodeRequest,
  RevealGiftCardCodeResponse,
  SearchGiftCardsByCustomerRequest,
  SearchGiftCardsByCustomerResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useConfirmedRequestState, useLiveRequestState } from './use-request-state';

const GIFT_CARDS_KEY = ['giftCards'];

const call = <Req, Res>(route: string, request: Req): Promise<Res> =>
  callRoute<Req, Res>('giftCards', route, request);

/** Everything the page asks for or changes when told to. Nothing here is cached. */
const actions = {
  /** The card's full code. Each call is logged on the server. */
  revealGiftCardCode: async (id: string): Promise<string> =>
    (await call<RevealGiftCardCodeRequest, RevealGiftCardCodeResponse>('revealGiftCardCode', { id }))
      .code,

  /**
   * Make a register-sold card a class certificate (#310). Writes our record
   * only; nothing changes in Square.
   */
  markClassCertificate: (request: MarkClassCertificateRequest) =>
    call<MarkClassCertificateRequest, MarkClassCertificateResponse>(
      'markClassCertificate', request
    ),

  /** Give a free card (#310): makes and loads a card in Square. */
  issueGiftCard: (request: IssueGiftCardRequest) =>
    call<IssueGiftCardRequest, IssueGiftCardResponse>('issueGiftCard', request),

  /**
   * Print a batch of certificates (#314): makes and loads each card in Square.
   * A partial batch comes back with `error` set, not as a throw.
   */
  printGiftCertificates: (request: PrintGiftCertificatesRequest) =>
    call<PrintGiftCertificatesRequest, PrintGiftCertificatesResponse>(
      'printGiftCertificates', request
    ),

  /**
   * Who bought a card at the register (#332), read live from Square. Nothing
   * about the customer is stored.
   */
  fetchGiftCardBuyer: (id: string) =>
    call<GetGiftCardBuyerRequest, GetGiftCardBuyerResponse>('getGiftCardBuyer', { id }),

  /** Cards found by a customer's name, email or phone (#332). */
  searchGiftCardsByCustomer: (query: string) =>
    call<SearchGiftCardsByCustomerRequest, SearchGiftCardsByCustomerResponse>(
      'searchGiftCardsByCustomer', { query }
    ),

  /**
   * Replace a lost card (#332): moves its balance to a new card and turns the
   * lost one off. Retry with the same key to finish a half-done replacement.
   */
  replaceGiftCard: (request: ReplaceGiftCardRequest) =>
    call<ReplaceGiftCardRequest, ReplaceGiftCardResponse>('replaceGiftCard', request),

  /**
   * Refund a card bought online (left at $0), or turn any card off.
   * Retrying finishes a half-done one; the server keys every step by the card.
   */
  closeGiftCard: (request: CloseGiftCardRequest) =>
    call<CloseGiftCardRequest, CloseGiftCardResponse>('closeGiftCard', request),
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
    queryFn: () => call<GetGiftCardsRequest, GetGiftCardsResponse>('getGiftCards', {}),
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
    queryFn: () => call<GetGiftCardRequest, GetGiftCardResponse>('getGiftCard', { id: id as string }),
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
    queryFn: () =>
      call<GetCertificateBatchRequest, GetCertificateBatchResponse>('getCertificateBatch', {
        batchId,
      }),
    enabled: batchId !== '',
    staleTime: 0,
    gcTime: 0,
  });
  return { batchState: useConfirmedRequestState(query, 'Failed to load the certificates') };
}

/**
 * The card behind a buyer's printable certificate link (#371), with its code.
 * Public: the token (the part of the link after `#`) is the key. Undefined
 * means not read yet, so nothing is called.
 *
 * Not in the query cache: this page is outside the admin app, and the answer
 * holds a code that spends like cash.
 */
export function usePrintableGiftCard(token: string | undefined) {
  const [cardState, setCardState] = useState<
    RequestState<GetPrintableGiftCardResponse>
  >({ status: 'idle' });

  useEffect(() => {
    if (token === undefined) return;
    if (!token) {
      setCardState({
        status: 'error',
        error:
          'This gift card link is not complete. Open it again from your email, or copy the whole link.',
      });
      return;
    }
    let cancelled = false;
    setCardState({ status: 'loading' });
    callRoute<GetPrintableGiftCardRequest, GetPrintableGiftCardResponse>(
      'giftCards', 'getPrintableGiftCard', { token }
    )
      .then((data) => {
        if (!cancelled) setCardState({ status: 'success', data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCardState({
          status: 'error',
          error: errorMessageFor(error, 'We could not load your gift card. Please try again.'),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return { cardState };
}
