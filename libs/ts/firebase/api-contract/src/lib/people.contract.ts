import type {
  CreateStudentRequest,
  CreateStudentResponse,
  DeleteStudentRequest,
  DeleteStudentResponse,
  GetStudentRequest,
  GetStudentResponse,
  GetStudentsRequest,
  GetStudentsResponse,
  GetUsersRequest,
  GetUsersResponse,
  GrantAdminRoleRequest,
  GrantAdminRoleResponse,
  GrantRoleRequest,
  GrantRoleResponse,
  RevokeAdminRoleRequest,
  RevokeAdminRoleResponse,
  RevokeRoleRequest,
  RevokeRoleResponse,
  UpdateStudentRequest,
  UpdateStudentResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Students, and portal users with their roles. */
export const peopleApi = defineApi('people', {
  getStudents: route<GetStudentsRequest, GetStudentsResponse>(),
  getStudent: route<GetStudentRequest, GetStudentResponse>(),
  createStudent: route<CreateStudentRequest, CreateStudentResponse>(),
  updateStudent: route<UpdateStudentRequest, UpdateStudentResponse>(),
  deleteStudent: route<DeleteStudentRequest, DeleteStudentResponse>(),
  listUsers: route<GetUsersRequest, GetUsersResponse>(),
  grantAdminRole: route<GrantAdminRoleRequest, GrantAdminRoleResponse>(),
  revokeAdminRole: route<RevokeAdminRoleRequest, RevokeAdminRoleResponse>(),
  grantRole: route<GrantRoleRequest, GrantRoleResponse>(),
  revokeRole: route<RevokeRoleRequest, RevokeRoleResponse>(),
});
