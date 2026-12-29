import type {
  CreateClassCategoryRequest,
  CreateClassCategoryResponse,
  CreateClassRequest,
  CreateClassResponse,
  DeleteClassCategoryRequest,
  DeleteClassCategoryResponse,
  DeleteClassRequest,
  DeleteClassResponse,
  DuplicateClassRequest,
  DuplicateClassResponse,
  GetClassCategoriesRequest,
  GetClassCategoriesResponse,
  GetClassMonthPlansRequest,
  GetClassMonthPlansResponse,
  GetClassRequest,
  GetClassResponse,
  GetClassesRequest,
  GetClassesResponse,
  ReorderClassCategoriesRequest,
  ReorderClassCategoriesResponse,
  SetClassMonthPlanRequest,
  SetClassMonthPlanResponse,
  UpdateClassCategoryRequest,
  UpdateClassCategoryResponse,
  UpdateClassRequest,
  UpdateClassResponse,
  UploadCategoryGalleryImageRequest,
  UploadCategoryGalleryImageResponse,
  UploadClassGalleryImageRequest,
  UploadClassGalleryImageResponse,
  UploadClassImageRequest,
  UploadClassImageResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Classes, their categories and their photos, for staff. The website's reads are on `publicSite`. */
export const classesApi = defineApi('classes', {
  getClasses: route<GetClassesRequest, GetClassesResponse>(),
  getClass: route<GetClassRequest, GetClassResponse>(),
  createClass: route<CreateClassRequest, CreateClassResponse>(),
  updateClass: route<UpdateClassRequest, UpdateClassResponse>(),
  deleteClass: route<DeleteClassRequest, DeleteClassResponse>(),
  duplicateClass: route<DuplicateClassRequest, DuplicateClassResponse>(),
  getClassMonthPlans: route<GetClassMonthPlansRequest, GetClassMonthPlansResponse>(),
  setClassMonthPlan: route<SetClassMonthPlanRequest, SetClassMonthPlanResponse>(),
  getClassCategories: route<GetClassCategoriesRequest, GetClassCategoriesResponse>(),
  createClassCategory: route<CreateClassCategoryRequest, CreateClassCategoryResponse>(),
  updateClassCategory: route<UpdateClassCategoryRequest, UpdateClassCategoryResponse>(),
  deleteClassCategory: route<DeleteClassCategoryRequest, DeleteClassCategoryResponse>(),
  reorderClassCategories: route<
    ReorderClassCategoriesRequest,
    ReorderClassCategoriesResponse
  >(),
  uploadClassImage: route<UploadClassImageRequest, UploadClassImageResponse>(),
  uploadClassGalleryImage: route<
    UploadClassGalleryImageRequest,
    UploadClassGalleryImageResponse
  >(),
  uploadCategoryGalleryImage: route<
    UploadCategoryGalleryImageRequest,
    UploadCategoryGalleryImageResponse
  >(),
});
