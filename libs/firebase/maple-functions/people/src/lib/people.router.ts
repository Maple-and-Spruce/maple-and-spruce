/**
 * people — students and portal users, as one Cloud Function (ADR-029, #65).
 *
 * Students are gated `[Admin, LessonTeacher]`, with a lesson teacher narrowed
 * to their own students inside each handler (`students.ts`). Users and roles
 * are admin-only (`users.ts`).
 *
 * Deliberately not here:
 * - `getMyRoles` decides what every admin page shows, on first paint. It stays
 *   its own function so the portal's gate never waits on, or shares a crash
 *   with, the student and user routes.
 * - `getSquareCardCandidates` / `updateStudentSquareCard` live in the
 *   `maple-square` codebase with Square secrets; a router is per codebase.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { peopleApi } from '@maple/ts/firebase/api-contract';
import {
  createStudent,
  deleteStudent,
  getStudent,
  getStudents,
  updateStudent,
} from './students';
import {
  grantAdminRole,
  grantRole,
  listUsers,
  revokeAdminRole,
  revokeRole,
} from './users';

export const people = Functions.router(peopleApi, {
  getStudents: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(getStudents),

  getStudent: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(getStudent),

  createStudent: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(createStudent),

  updateStudent: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(updateStudent),

  deleteStudent: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(deleteStudent),

  listUsers: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(listUsers),

  grantAdminRole: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(grantAdminRole),

  revokeAdminRole: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(revokeAdminRole),

  grantRole: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(grantRole),

  revokeRole: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(revokeRole),
});
