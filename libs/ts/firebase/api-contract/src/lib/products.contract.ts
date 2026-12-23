import type {
  CreateCategoryRequest,
  CreateCategoryResponse,
  DeleteCategoryRequest,
  DeleteCategoryResponse,
  DeleteProductRequest,
  DeleteProductResponse,
  GetCategoriesRequest,
  GetCategoriesResponse,
  GetEtsyTemplatesRequest,
  GetEtsyTemplatesResponse,
  GetProductRequest,
  GetProductResponse,
  GetProductsRequest,
  GetProductsResponse,
  ImportProductsRequest,
  ImportProductsResponse,
  ListEtsyTemplatesRequest,
  ListEtsyTemplatesResponse,
  ReorderCategoriesRequest,
  ReorderCategoriesResponse,
  SaveEtsyArtistTemplateRequest,
  SaveEtsyArtistTemplateResponse,
  SaveEtsyCategoryTemplateRequest,
  SaveEtsyCategoryTemplateResponse,
  SplitProductRequest,
  SplitProductResponse,
  UpdateCategoryRequest,
  UpdateCategoryResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Shop products and their categories: everything that does not touch Square. */
export const productsApi = defineApi('products', {
  getProducts: route<GetProductsRequest, GetProductsResponse>(),
  getProduct: route<GetProductRequest, GetProductResponse>(),
  deleteProduct: route<DeleteProductRequest, DeleteProductResponse>(),
  importProducts: route<ImportProductsRequest, ImportProductsResponse>(),
  splitProduct: route<SplitProductRequest, SplitProductResponse>(),
  listEtsyTemplates: route<ListEtsyTemplatesRequest, ListEtsyTemplatesResponse>(),
  getEtsyTemplates: route<GetEtsyTemplatesRequest, GetEtsyTemplatesResponse>(),
  saveEtsyCategoryTemplate: route<
    SaveEtsyCategoryTemplateRequest,
    SaveEtsyCategoryTemplateResponse
  >(),
  saveEtsyArtistTemplate: route<
    SaveEtsyArtistTemplateRequest,
    SaveEtsyArtistTemplateResponse
  >(),
  getCategories: route<GetCategoriesRequest, GetCategoriesResponse>(),
  createCategory: route<CreateCategoryRequest, CreateCategoryResponse>(),
  updateCategory: route<UpdateCategoryRequest, UpdateCategoryResponse>(),
  reorderCategories: route<ReorderCategoriesRequest, ReorderCategoriesResponse>(),
  deleteCategory: route<DeleteCategoryRequest, DeleteCategoryResponse>(),
});
