/**
 * `publicSite/getGiftSeat`: the printable card for a class seat given as a gift.
 *
 * The buyer opens it from their confirmation email. They have no login: the
 * link's secret is the key. The class is read on every open, so a card printed
 * after the seat moved to another date shows the new one. Every bad link gets
 * the same answer.
 */
import {
  giftSeatTokenMatches,
  parseGiftSeatToken,
  throwFailedPrecondition,
  throwInvalidArgument,
} from '@maple/firebase/functions';
import { ClassRepository, RegistrationRepository } from '@maple/firebase/database';
import { formatSessions, type Class, type Registration } from '@maple/ts/domain';
import type {
  GetGiftSeatRequest,
  GetGiftSeatResponse,
} from '@maple/ts/firebase/api-types';

const TIME_ZONE = 'America/New_York';
/** More moves than a seat ever makes; stops a loop in bad data. */
const MAX_MOVES = 10;

export const GIFT_SEAT_LINK_INVALID_MESSAGE =
  'This link is not valid. Check that you copied the whole link from your email, or contact us.';
export const GIFT_SEAT_NOT_BOOKED_MESSAGE =
  'This seat is not booked any more, so there is no card to print. Please contact us if that looks wrong.';

/** One date in full, or a series as its dates. */
export function giftSeatDate(
  sessions: Class['sessions']
): Pick<GetGiftSeatResponse, 'classDate' | 'classTime'> {
  const { dateDisplay, timeDisplay, sharedTime } = formatSessions(sessions, TIME_ZONE);
  const classDate =
    sessions.length === 1
      ? new Date(sessions[0].dateTime).toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          timeZone: TIME_ZONE,
        })
      : dateDisplay;
  return { classDate, ...(sharedTime && timeDisplay ? { classTime: timeDisplay } : {}) };
}

export async function getGiftSeat(data: GetGiftSeatRequest): Promise<GetGiftSeatResponse> {
  const link = parseGiftSeatToken(data?.token);
  if (!link) throwInvalidArgument(GIFT_SEAT_LINK_INVALID_MESSAGE);

  const booked = await RegistrationRepository.findById(link.registrationId);
  if (!booked?.gift || !giftSeatTokenMatches(link.printToken, booked.gift.printToken)) {
    console.warn(JSON.stringify({ event: 'gift_seat_link_rejected' }));
    throwInvalidArgument(GIFT_SEAT_LINK_INVALID_MESSAGE);
  }

  // Staff can move a seat to another class: follow it to where it is now.
  let current: Registration | undefined = booked;
  for (let i = 0; i < MAX_MOVES && current?.movedToRegistrationId; i++) {
    current = await RegistrationRepository.findById(current.movedToRegistrationId);
  }
  const classEntity =
    current?.status === 'confirmed'
      ? await ClassRepository.findById(current.classId)
      : undefined;
  if (!classEntity || classEntity.status === 'cancelled') {
    throwFailedPrecondition(GIFT_SEAT_NOT_BOOKED_MESSAGE);
  }

  return {
    recipientName: booked.gift.recipientName,
    fromName: booked.customerName,
    ...(booked.gift.message ? { message: booked.gift.message } : {}),
    className: classEntity.name,
    ...giftSeatDate(classEntity.sessions),
    location: classEntity.location || 'Maple & Spruce',
    ...(classEntity.whatToBring ? { whatToBring: classEntity.whatToBring } : {}),
    ...(classEntity.imageUrl ? { imageUrl: classEntity.imageUrl } : {}),
  };
}
