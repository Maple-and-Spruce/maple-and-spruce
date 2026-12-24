import type {
  CloseGiftCardRequest,
  CloseGiftCardResponse,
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
  PreviewGiftCardForClassRequest,
  PreviewGiftCardForClassResponse,
  PrintGiftCertificatesRequest,
  PrintGiftCertificatesResponse,
  PurchaseGiftCardRequest,
  PurchaseGiftCardResponse,
  ReplaceGiftCardRequest,
  ReplaceGiftCardResponse,
  RevealGiftCardCodeRequest,
  RevealGiftCardCodeResponse,
  SearchGiftCardsByCustomerRequest,
  SearchGiftCardsByCustomerResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Gift cards and certificates. The website also calls three of these, without the contract. */
export const giftCardsApi = defineApi('giftCards', {
  getGiftCards: route<GetGiftCardsRequest, GetGiftCardsResponse>(),
  getGiftCard: route<GetGiftCardRequest, GetGiftCardResponse>(),
  revealGiftCardCode: route<RevealGiftCardCodeRequest, RevealGiftCardCodeResponse>(),
  markClassCertificate: route<
    MarkClassCertificateRequest,
    MarkClassCertificateResponse
  >(),
  issueGiftCard: route<IssueGiftCardRequest, IssueGiftCardResponse>(),
  printGiftCertificates: route<
    PrintGiftCertificatesRequest,
    PrintGiftCertificatesResponse
  >(),
  getCertificateBatch: route<GetCertificateBatchRequest, GetCertificateBatchResponse>(),
  getGiftCardBuyer: route<GetGiftCardBuyerRequest, GetGiftCardBuyerResponse>(),
  searchGiftCardsByCustomer: route<
    SearchGiftCardsByCustomerRequest,
    SearchGiftCardsByCustomerResponse
  >(),
  replaceGiftCard: route<ReplaceGiftCardRequest, ReplaceGiftCardResponse>(),
  closeGiftCard: route<CloseGiftCardRequest, CloseGiftCardResponse>(),
  previewGiftCardForClass: route<
    PreviewGiftCardForClassRequest,
    PreviewGiftCardForClassResponse
  >(),
  purchaseGiftCard: route<PurchaseGiftCardRequest, PurchaseGiftCardResponse>(),
  getPrintableGiftCard: route<
    GetPrintableGiftCardRequest,
    GetPrintableGiftCardResponse
  >(),
});
