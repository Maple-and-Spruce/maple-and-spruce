/**
 * Staff hours: typed in on `/hours` with a PIN, or by an admin, and turned
 * into a Square timecard only when an admin approves them.
 */
import { createHash } from 'node:crypto';
import {
  WorkShiftRepository,
  WorkShiftSettingsRepository,
  type WorkShiftRefusal,
} from '@maple/firebase/database';
import {
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
  throwValidationError,
  type FunctionContext,
} from '@maple/firebase/functions';
import {
  Square,
  TimecardRefusedError,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import {
  addDaysToDateKey,
  findOverlappingWorkShift,
  formatWorkShiftTime,
  payPeriodFor,
  studioDateTime,
  studioNow,
  type StaffWorkShift,
  type WorkShift,
  type WorkShiftInput,
} from '@maple/ts/domain';
import type {
  ApproveWorkShiftRequest,
  ApproveWorkShiftResponse,
  DeleteMyWorkShiftRequest,
  DeleteMyWorkShiftResponse,
  DeleteWorkShiftRequest,
  DeleteWorkShiftResponse,
  GetMyWorkShiftsRequest,
  GetMyWorkShiftsResponse,
  GetWorkShiftSettingsRequest,
  GetWorkShiftSettingsResponse,
  GetWorkShiftsRequest,
  GetWorkShiftsResponse,
  SaveMyWorkShiftRequest,
  SaveMyWorkShiftResponse,
  SaveWorkShiftRequest,
  SaveWorkShiftResponse,
  SaveWorkShiftSettingsRequest,
  SaveWorkShiftSettingsResponse,
} from '@maple/ts/firebase/api-types';
import { workShiftSettingsValidation, workShiftValidation } from '@maple/ts/validation';
import { requirePin } from './pin-gate';

/** The start of the pay period before this one. */
function listStart(): string {
  const current = payPeriodFor(studioNow(new Date()).date);
  return payPeriodFor(addDaysToDateKey(current.start, -1)).start;
}

/** Picked field by field, so pay and Square ids never reach the public page. */
function toStaffShift(shift: WorkShift): StaffWorkShift {
  return {
    id: shift.id,
    date: shift.date,
    startTime: shift.startTime,
    endTime: shift.endTime,
    kind: shift.kind,
    ...(shift.note ? { note: shift.note } : {}),
    status: shift.status,
  };
}

function refuse(reason: WorkShiftRefusal, id: string): never {
  switch (reason) {
    case 'not-found':
      return throwNotFound('Shift', id);
    case 'locked':
      return throwFailedPrecondition('This shift is already approved, so it cannot be changed here.');
    case 'changed':
      return throwFailedPrecondition(
        'This shift changed after you opened the page. Check it and approve it again.'
      );
    case 'no-rate':
      return throwFailedPrecondition(
        'This kind of work has no pay rate yet. Set it in Settings, under Staff hours.'
      );
  }
}

async function saveShift(id: string | undefined, input: WorkShiftInput): Promise<WorkShift> {
  const result = workShiftValidation(input ?? {}, new Date());
  if (result.hasErrors()) throwValidationError(result.getErrors());

  const overlap = findOverlappingWorkShift(
    input,
    await WorkShiftRepository.findByDate(input.date),
    id
  );
  if (overlap) {
    throwInvalidArgument(
      `These hours overlap a shift from ${formatWorkShiftTime(overlap.startTime)} to ${formatWorkShiftTime(overlap.endTime)}.`
    );
  }

  if (!id) return WorkShiftRepository.create(input);
  const change = await WorkShiftRepository.update(id, input);
  return change.ok ? change.shift : refuse(change.reason, id);
}

async function deleteShift(id: string): Promise<{ success: boolean }> {
  if (!id) throwInvalidArgument('Shift id is required');
  const refusal = await WorkShiftRepository.delete(id);
  if (refusal) refuse(refusal, id);
  return { success: true };
}

export async function getMyWorkShifts(
  data: GetMyWorkShiftsRequest,
  context: FunctionContext
): Promise<GetMyWorkShiftsResponse> {
  await requirePin(data?.pin, context);
  const shifts = await WorkShiftRepository.findSince(listStart());
  return { shifts: shifts.map(toStaffShift) };
}

export async function saveMyWorkShift(
  data: SaveMyWorkShiftRequest,
  context: FunctionContext
): Promise<SaveMyWorkShiftResponse> {
  await requirePin(data?.pin, context);
  return { shift: toStaffShift(await saveShift(data.id, data.shift)) };
}

export async function deleteMyWorkShift(
  data: DeleteMyWorkShiftRequest,
  context: FunctionContext
): Promise<DeleteMyWorkShiftResponse> {
  await requirePin(data?.pin, context);
  return deleteShift(data.id);
}

export async function getWorkShifts(_data: GetWorkShiftsRequest): Promise<GetWorkShiftsResponse> {
  const [shifts, { settings }] = await Promise.all([
    WorkShiftRepository.findSince(listStart()),
    WorkShiftSettingsRepository.get(),
  ]);
  return settings ? { shifts, rateCents: settings.rateCents } : { shifts };
}

export async function saveWorkShift(data: SaveWorkShiftRequest): Promise<SaveWorkShiftResponse> {
  return { shift: await saveShift(data.id, data.shift) };
}

export async function deleteWorkShift(
  data: DeleteWorkShiftRequest
): Promise<DeleteWorkShiftResponse> {
  return deleteShift(data?.id);
}

/** The same shift at the same pay always has the same key. */
function timecardKey(shift: WorkShift): string {
  const contents = [
    shift.date,
    shift.startTime,
    shift.endTime,
    shift.teamMemberId,
    shift.hourlyRateCents,
  ].join('|');
  return `shift-${shift.id}-${createHash('sha256').update(contents).digest('hex').slice(0, 16)}`;
}

export async function approveWorkShift(
  data: ApproveWorkShiftRequest,
  context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<ApproveWorkShiftResponse> {
  const seenUpdatedAt = new Date(data?.updatedAt);
  if (!data?.id || Number.isNaN(seenUpdatedAt.getTime())) {
    throwInvalidArgument('Shift id and version are required');
  }
  const { settings } = await WorkShiftSettingsRepository.get();
  if (!settings) {
    throwFailedPrecondition('Set the pay rates in Settings, under Staff hours, first.');
  }
  const square = new Square(secrets, strings);

  const started = await WorkShiftRepository.startApproval(data.id, seenUpdatedAt, settings);
  if (!started.ok) refuse(started.reason, data.id);
  const { shift } = started;

  let timecardId: string;
  try {
    timecardId = await square.laborService.createTimecard({
      idempotencyKey: timecardKey(shift),
      locationId: square.locationId,
      teamMemberId: shift.teamMemberId as string,
      startAt: studioDateTime(shift.date, shift.startTime),
      endAt: studioDateTime(shift.date, shift.endTime),
      hourlyRateCents: shift.hourlyRateCents as number,
    });
  } catch (error) {
    if (error instanceof TimecardRefusedError) {
      await WorkShiftRepository.cancelApproval(shift.id);
      throwFailedPrecondition(`Square did not accept this shift: ${error.message}`);
    }
    // It may or may not exist in Square. The shift stays locked, and approving
    // it again repeats this exact request.
    console.error('[approveWorkShift] no clear answer from Square', shift.id, error);
    throwFailedPrecondition('Square did not answer. Approve this shift again to finish it.');
  }
  return {
    shift: await WorkShiftRepository.finishApproval(shift.id, timecardId, context.uid),
  };
}

export async function getWorkShiftSettings(
  _data: GetWorkShiftSettingsRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<GetWorkShiftSettingsResponse> {
  const [stored, teamMembers] = await Promise.all([
    WorkShiftSettingsRepository.get(),
    new Square(secrets, strings).laborService.listTeamMembers(),
  ]);
  return { ...stored, teamMembers };
}

export async function saveWorkShiftSettings(
  data: SaveWorkShiftSettingsRequest,
  context: FunctionContext
): Promise<SaveWorkShiftSettingsResponse> {
  const result = workShiftSettingsValidation(data ?? {});
  if (result.hasErrors()) throwValidationError(result.getErrors());

  const settings = { teamMemberId: data.teamMemberId, rateCents: data.rateCents };
  const { hasPin } = await WorkShiftSettingsRepository.set(settings, data.pin, context.uid);
  return { hasPin, settings };
}
