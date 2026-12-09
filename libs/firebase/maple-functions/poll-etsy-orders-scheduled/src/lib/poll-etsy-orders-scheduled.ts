/**
 * Poll Etsy Orders (scheduled)
 *
 * Runs `runPollEtsyOrders` every 15 minutes, so an Etsy sale reaches the admin
 * app and Square without anyone pressing a button. Before this, the poll was
 * an admin callable nothing called, and Etsy sales never left Etsy.
 *
 * Scheduled functions deploy to prod only (`tools/list-prod-only-functions.ts`).
 * In dev, run the same work with the `pollEtsyOrders` admin callable.
 *
 * 15 minutes keeps a piece sold online from being sold again in the shop for
 * long, at 96 receipt reads a day against Etsy's 10,000.
 */
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret, defineString } from 'firebase-functions/params';
import {
  runPollEtsyOrders,
  ETSY_SECRET_NAMES,
  ETSY_STRING_NAMES,
  type PollEtsySecrets,
  type PollEtsyStrings,
} from '@maple/firebase/maple-functions/poll-etsy-orders';

const etsySecretParams = ETSY_SECRET_NAMES.map((name) => defineSecret(name));
const etsyStringParams = ETSY_STRING_NAMES.map((name) => defineString(name));

export const pollEtsyOrdersScheduled = onSchedule(
  {
    schedule: 'every 15 minutes',
    timeZone: 'America/New_York',
    region: 'us-east4',
    secrets: etsySecretParams,
  },
  async () => {
    const secrets = Object.fromEntries(
      etsySecretParams.map((s) => [s.name, s.value()])
    ) as PollEtsySecrets;
    const strings = Object.fromEntries(
      etsyStringParams.map((s) => [s.name, s.value()])
    ) as PollEtsyStrings;

    const result = await runPollEtsyOrders(secrets, strings);
    if (result.errors.length > 0) {
      console.error('Etsy order poll finished with errors', result);
    } else {
      console.log('Etsy order poll', result);
    }
  }
);
