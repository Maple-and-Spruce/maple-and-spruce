import type {
  AssignRegisterCodesRequest,
  AssignRegisterCodesResponse,
  CreateProductRequest,
  CreateProductResponse,
  GetSalesSummaryRequest,
  GetSalesSummaryResponse,
  MakeProductSellableRequest,
  MakeProductSellableResponse,
  MakeProductsSellableRequest,
  MakeProductsSellableResponse,
  RemoveProductPhotoRequest,
  RemoveProductPhotoResponse,
  SyncInventoryToSquareRequest,
  SyncInventoryToSquareResponse,
  UpdateProductRequest,
  UpdateProductResponse,
  UploadProductImageRequest,
  UploadProductImageResponse,
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Shop product writes that go through Square, and the sales Square took. */
export const productCatalogApi = defineApi('productCatalog', {
  createProduct: route<CreateProductRequest, CreateProductResponse>(),
  updateProduct: route<UpdateProductRequest, UpdateProductResponse>(),
  makeProductSellable: route<MakeProductSellableRequest, MakeProductSellableResponse>(),
  assignRegisterCodes: route<AssignRegisterCodesRequest, AssignRegisterCodesResponse>(),
  makeProductsSellable: route<
    MakeProductsSellableRequest,
    MakeProductsSellableResponse
  >(),
  syncInventoryToSquare: route<
    SyncInventoryToSquareRequest,
    SyncInventoryToSquareResponse
  >(),
  uploadProductImage: route<UploadProductImageRequest, UploadProductImageResponse>(),
  uploadProductPhoto: route<UploadProductPhotoRequest, UploadProductPhotoResponse>(),
  removeProductPhoto: route<RemoveProductPhotoRequest, RemoveProductPhotoResponse>(),
  getSalesSummary: route<GetSalesSummaryRequest, GetSalesSummaryResponse>(),
});
