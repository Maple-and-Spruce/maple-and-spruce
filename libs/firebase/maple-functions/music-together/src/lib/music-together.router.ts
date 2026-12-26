/**
 * musicTogether: Music Together semesters, sections, demo classes and families,
 * for staff, as one Cloud Function in `maple-core` (ADR-029, #75). Admins and the
 * Music Together teacher can use every route.
 *
 * Refunds need Music Together's own Square account, so they are on
 * `musicTogetherPayments`. What the website calls (registering, demo RSVPs, the
 * waitlist, the interest list, changing a card) is still functions of its own,
 * and its reads are on `publicSite`.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import {
  musicTogetherDemoValidation,
  musicTogetherSectionValidation,
  musicTogetherSemesterValidation,
} from '@maple/ts/validation';
import { musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { createMusicTogetherDemo } from './create-music-together-demo';
import { createMusicTogetherSection } from './create-music-together-section';
import { createMusicTogetherSemester } from './create-music-together-semester';
import { deleteMusicTogetherDemo } from './delete-music-together-demo';
import { duplicateMusicTogetherSection } from './duplicate-music-together-section';
import { getMusicTogetherDemoRsvps } from './get-music-together-demo-rsvps';
import { getMusicTogetherDemos } from './get-music-together-demos';
import { getMusicTogetherInterest } from './get-music-together-interest';
import { getMusicTogetherRoster } from './get-music-together-roster';
import { getMusicTogetherSections } from './get-music-together-sections';
import { getMusicTogetherSemesters } from './get-music-together-semesters';
import { updateMusicTogetherDemo } from './update-music-together-demo';
import { updateMusicTogetherSection } from './update-music-together-section';
import { updateMusicTogetherSemester } from './update-music-together-semester';
import { waiveMusicTogetherInstallment } from './waive-music-together-installment';

export const musicTogether = Functions.router(musicTogetherApi, {
  getMusicTogetherSemesters: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(getMusicTogetherSemesters),

  createMusicTogetherSemester: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .validating(musicTogetherSemesterValidation)
    .asRoute(createMusicTogetherSemester),

  updateMusicTogetherSemester: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(updateMusicTogetherSemester),

  /** Sections, optionally of one semester, with how many families and children are in each. */
  getMusicTogetherSections: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(getMusicTogetherSections),

  createMusicTogetherSection: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .validating(musicTogetherSectionValidation)
    .asRoute(createMusicTogetherSection),

  updateMusicTogetherSection: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(updateMusicTogetherSection),

  /** A copy to edit for another term. */
  duplicateMusicTogetherSection: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(duplicateMusicTogetherSection),

  /** Demo classes, with how many are coming to each. */
  getMusicTogetherDemos: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(getMusicTogetherDemos),

  createMusicTogetherDemo: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .validating(musicTogetherDemoValidation)
    .asRoute(createMusicTogetherDemo),

  updateMusicTogetherDemo: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(updateMusicTogetherDemo),

  deleteMusicTogetherDemo: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(deleteMusicTogetherDemo),

  /** Who is coming to each demo, and who is waiting. */
  getMusicTogetherDemoRsvps: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(getMusicTogetherDemoRsvps),

  /** Families who asked to hear about classes, and which sections they want. */
  getMusicTogetherInterest: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(getMusicTogetherInterest),

  /** A section's families, what each still owes, and its waitlist. */
  getMusicTogetherRoster: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(getMusicTogetherRoster),

  /** Forgives one scheduled payment. The family keeps its place. */
  waiveMusicTogetherInstallment: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(waiveMusicTogetherInstallment),
});
