import type {
  CreateInstructorRequest,
  CreateInstructorResponse,
  DeleteInstructorRequest,
  DeleteInstructorResponse,
  GetInstructorRequest,
  GetInstructorResponse,
  GetInstructorsRequest,
  GetInstructorsResponse,
  UpdateInstructorRequest,
  UpdateInstructorResponse,
  UploadInstructorImageRequest,
  UploadInstructorImageResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Instructors, for staff. The website's list is on `publicSite`. */
export const instructorsApi = defineApi('instructors', {
  getInstructors: route<GetInstructorsRequest, GetInstructorsResponse>(),
  getInstructor: route<GetInstructorRequest, GetInstructorResponse>(),
  createInstructor: route<CreateInstructorRequest, CreateInstructorResponse>(),
  updateInstructor: route<UpdateInstructorRequest, UpdateInstructorResponse>(),
  deleteInstructor: route<DeleteInstructorRequest, DeleteInstructorResponse>(),
  uploadInstructorImage: route<
    UploadInstructorImageRequest,
    UploadInstructorImageResponse
  >(),
});
