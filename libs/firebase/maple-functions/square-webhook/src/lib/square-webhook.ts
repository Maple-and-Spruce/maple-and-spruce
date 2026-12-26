/**
 * Square Webhook Handler
 *
 * Handles incoming webhooks from Square for:
 * - catalog.version.updated: a catalog edit happened in Square. The
 *   actual catalog re-sync runs asynchronously in
 *   `processCatalogSyncRequest`; this handler just records a request
 *   and returns 200 well within Square's 10-second delivery timeout.
 *   See `CatalogSyncRequestRepository`.
 * - inventory.count.updated: targeted per-variation update; fast
 *   enough to run inline.
 * - invoice.payment_made: single-record status flip; inline.
 * - refund.created / refund.updated: a refund made in the Square dashboard
 *   reaches the class registration it paid for; one transaction, inline.
 *
 * With separate Firebase projects, each project has its own webhook signature key:
 * - maple-and-spruce-dev: sandbox webhook signature key
 * - maple-and-spruce: production webhook signature key
 *
 * @see https://developer.squareup.com/docs/webhooks/overview
 */
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { createHmac } from 'crypto';
import {
  CatalogSyncRequestRepository,
  CraftClubMemberRepository,
  InvoiceRepository,
  PosSaleRequestRepository,
  ProductRepository,
  RegistrationActivityRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import { FirebaseProject } from '@maple/firebase/functions';
import {
  findVariantBySquareId,
  isMovedAway,
  isSquareRefundRecorded,
  isSquareRefundUnambiguous,
  squareAlsoPaidMessage,
  wasPaidOnSquareInvoice,
  type CraftClubMemberStatus,
  type UpdateCraftClubMemberInput,
} from '@maple/ts/domain';

// Webhook event types we handle
type WebhookEventType =
  | 'catalog.version.updated'
  | 'inventory.count.updated'
  | 'invoice.payment_made'
  | 'payment.created'
  | 'payment.updated'
  | 'refund.created'
  | 'refund.updated'
  | 'subscription.created'
  | 'subscription.updated';

interface WebhookEvent {
  merchant_id: string;
  type: WebhookEventType;
  event_id: string;
  created_at: string;
  data: {
    type: string;
    id: string;
    object?: Record<string, unknown>;
  };
}

/**
 * Verify Square webhook signature
 *
 * @see https://developer.squareup.com/docs/webhooks/step3validate
 */
function verifySignature(
  body: string,
  signature: string | undefined,
  signatureKey: string,
  webhookUrl: string
): boolean {
  if (!signature) {
    console.warn('No signature provided in webhook request');
    return false;
  }

  // Square signature format: webhookUrl + body, HMAC-SHA256, base64
  const stringToSign = webhookUrl + body;
  const expectedSignature = createHmac('sha256', signatureKey)
    .update(stringToSign)
    .digest('base64');

  return signature === expectedSignature;
}

/**
 * Handle catalog.version.updated webhook
 *
 * Square sends this every time the catalog version changes — for bulk
 * POS or Dashboard edits, that's a burst of events in seconds. The
 * actual re-sync is O(catalog size) and far exceeds Square's 10-second
 * delivery deadline, so we defer: bump the singleton request doc and
 * let the Firestore-triggered processor coalesce + run the work.
 */
export async function handleCatalogUpdate(): Promise<{
  action: string;
  details: string;
}> {
  await CatalogSyncRequestRepository.requestRefresh();
  return {
    action: 'enqueued',
    details:
      'catalogSyncRequests/pending bumped; processCatalogSyncRequest will run the sync',
  };
}

/**
 * Handle inventory.count.updated webhook
 *
 * Fired when inventory quantity changes in Square (an in-person sale, a
 * dashboard adjustment, or our own write from an Etsy sale). Each count names
 * a variation; the product is found by any of its variants
 * (`findBySquareVariationId`, one indexed query per count) and THAT variant's
 * quantity is set to Square's count. Square is the source of truth for counts
 * (ADR-010).
 *
 * The write is what carries a shop sale on to Etsy: `syncProductInventoryToEtsy`
 * fires on the product's quantity change and pushes it to the linked listing.
 *
 * Echo guard: a count equal to the stored quantity writes nothing. That is
 * what ends the loop when the count is Square echoing a change we made (an
 * Etsy sale decremented Square, and Firestore already holds the new number),
 * so no product write happens and nothing is pushed to Etsy again.
 *
 * Only IN_STOCK counts are quantities. Square also reports other states (SOLD,
 * WASTE...) for the same variation, which are not what is on the shelf.
 *
 * Payload structure:
 * {
 *   "data": {
 *     "object": {
 *       "inventory_counts": [
 *         { "catalog_object_id": "...", "quantity": "9", "location_id": "...", "state": "IN_STOCK" }
 *       ]
 *     }
 *   }
 * }
 */
export async function handleInventoryUpdate(
  event: WebhookEvent
): Promise<{ action: string; details: string }> {
  // The inventory counts are nested inside object.inventory_counts array
  const inventoryData = event.data.object as {
    inventory_counts?: Array<{
      catalog_object_id?: string;
      quantity?: string;
      location_id?: string;
      state?: string;
    }>;
  } | undefined;

  const inventoryCounts = inventoryData?.inventory_counts;

  if (!inventoryCounts || inventoryCounts.length === 0) {
    return {
      action: 'skipped',
      details: 'No inventory_counts in event',
    };
  }

  const results: string[] = [];
  let updated = 0;

  for (const count of inventoryCounts) {
    const variationId = count.catalog_object_id;
    if (!variationId) {
      results.push('skipped (no catalog_object_id)');
      continue;
    }

    if (count.state && count.state !== 'IN_STOCK') {
      results.push(`skipped variation ${variationId} (state ${count.state})`);
      continue;
    }

    const newQuantity = parseInt(count.quantity || '0', 10);
    if (!Number.isFinite(newQuantity)) {
      results.push(`skipped variation ${variationId} (quantity ${count.quantity})`);
      continue;
    }

    const product = await ProductRepository.findBySquareVariationId(variationId);
    if (!product) {
      results.push(`skipped variation ${variationId} (not tracked)`);
      continue;
    }

    if (
      product.squareLocationId &&
      count.location_id &&
      product.squareLocationId !== count.location_id
    ) {
      results.push(
        `skipped variation ${variationId} (location ${count.location_id})`
      );
      continue;
    }

    // A legacy doc found by its top-level id may predate per-variant ids;
    // then the first variant is the one it named.
    const variant =
      findVariantBySquareId(product, variationId) ??
      (product.squareVariationId === variationId
        ? product.variants[0]
        : undefined);
    if (!variant) {
      results.push(`skipped variation ${variationId} (no variant on ${product.id})`);
      continue;
    }

    if (variant.quantity === newQuantity) {
      results.push(`${product.id}/${variant.id}: already ${newQuantity}`);
      continue;
    }

    await ProductRepository.updateVariantQuantity(
      product.id,
      variant.id,
      newQuantity
    );
    updated++;
    results.push(`${product.id}/${variant.id}: ${variant.quantity} -> ${newQuantity}`);
  }

  return {
    action: updated > 0 ? 'updated' : 'skipped',
    details: `Inventory updates: ${results.join(', ')}`,
  };
}

/**
 * Handle invoice.payment_made webhook
 *
 * Fired when a customer completes payment on a Square invoice we sent.
 * Match by squareInvoiceId and flip our Firestore invoice to paid with
 * paymentRecord { source: 'square-webhook', squarePaymentId }.
 *
 * If the invoice was already settled another way (Venmo, cash, a register
 * sale), the family has now paid twice. The first payment's record stays and
 * the invoice is flagged for Katie instead (#104).
 *
 * Payload shape (per Square docs):
 *   data.object.invoice.id                                → Square invoice id
 *   data.object.invoice.payment_requests[0]
 *     .completed_payment_ids[0]                           → Square payment id
 */
export async function handleInvoicePaymentMade(
  event: WebhookEvent
): Promise<{ action: string; details: string }> {
  const payload = event.data.object as
    | {
        invoice?: {
          id?: string;
          payment_requests?: Array<{
            completed_payment_ids?: string[];
          }>;
        };
      }
    | undefined;

  const squareInvoiceId = payload?.invoice?.id ?? event.data.id;
  const squarePaymentId =
    payload?.invoice?.payment_requests?.[0]?.completed_payment_ids?.[0] ??
    'unknown';

  if (!squareInvoiceId) {
    return {
      action: 'skipped',
      details: 'No invoice id in invoice.payment_made payload',
    };
  }

  const invoice = await InvoiceRepository.findBySquareInvoiceId(
    squareInvoiceId
  );

  if (!invoice) {
    return {
      action: 'skipped',
      details: `No Firestore invoice with squareInvoiceId ${squareInvoiceId}`,
    };
  }

  if (invoice.paymentRecord && !wasPaidOnSquareInvoice(invoice.paymentRecord)) {
    const message = squareAlsoPaidMessage(invoice);
    if (invoice.squareSyncError !== message) {
      await InvoiceRepository.recordSquareSyncError({
        id: invoice.id,
        error: message,
      });
    }
    return {
      action: 'flagged',
      details: `Invoice ${invoice.id} was already ${invoice.status} via ${invoice.paymentRecord.source}; Square payment ${squarePaymentId} needs review`,
    };
  }

  // Idempotent: already paid by a prior event (and perhaps voided since).
  if (invoice.status === 'paid' || invoice.paymentRecord) {
    return {
      action: 'skipped',
      details: `Invoice ${invoice.id} already paid (idempotent)`,
    };
  }

  await InvoiceRepository.markPaidBySquareWebhook({
    id: invoice.id,
    squarePaymentId,
  });

  return {
    action: 'paid',
    details: `Invoice ${invoice.id} → paid (squarePaymentId=${squarePaymentId})`,
  };
}

/**
 * Handle payment.created / payment.updated webhooks (lean enqueue).
 *
 * An in-person Square POS class sale surfaces here as a payment event. Turning
 * it into a Firestore registration needs the Square SDK (fetch order +
 * customer) — too heavy for the webhook path, which must ack within Square's
 * 10-second timeout and must NOT pull the Square SDK into this codebase (that
 * would regress cold starts for every webhook event). So this handler stays
 * lean: on a COMPLETED payment it enqueues a `posSaleRequests/{paymentId}`
 * doc and returns. The `processPosSale` Firestore trigger does the real work.
 *
 * Payload shape (snake_case from Square's webhook envelope):
 *   data.object.payment.{ id, order_id, status }
 * We tolerate camelCase (`orderId`) too in case the envelope differs.
 */
export async function handlePaymentUpsert(
  event: WebhookEvent
): Promise<{ action: string; details: string }> {
  const payment = (
    event.data.object as
      | {
          payment?: {
            id?: string;
            order_id?: string;
            orderId?: string;
            status?: string;
          };
        }
      | undefined
  )?.payment;

  const paymentId = payment?.id ?? event.data.id;
  if (!paymentId) {
    return { action: 'skipped', details: 'No payment id in payload' };
  }

  // Only COMPLETED payments represent a settled sale worth registering. Square
  // fires payment.created/updated for many intermediate states (APPROVED,
  // PENDING, etc.) — ignore those; a later payment.updated will arrive as
  // COMPLETED.
  if (payment?.status !== 'COMPLETED') {
    return {
      action: 'skipped',
      details: `payment not completed (status=${payment?.status ?? 'unknown'})`,
    };
  }

  await PosSaleRequestRepository.enqueue(paymentId, {
    orderId: payment.order_id ?? payment.orderId,
  });

  return { action: 'enqueued', details: paymentId };
}

/**
 * Handle refund.created / refund.updated webhooks (#144).
 *
 * A refund issued straight from the Square dashboard never passes through
 * `cancelRegistration`, so without this the registration it paid for keeps
 * reading as paid, and instructor payouts count a seat nobody paid for.
 *
 * Only a COMPLETED refund counts: Square sends `refund.created` while it is
 * PENDING and a `refund.updated` when it completes. Registrations are found by
 * payment id, falling back to order id. No match is normal: Music Together,
 * lesson and shop sales refund through here too, and they are not class
 * registrations.
 *
 * Square's refund carries an amount and no itemization, so it is applied only
 * when it can be for one thing (`isSquareRefundUnambiguous`): a single web
 * registration. `applySquareRefund` is then idempotent and cumulative (see
 * `applySquareRefundToRegistration`); a partial refund is recorded and leaves
 * the student enrolled, surfacing on the Home Inbox. The `refunded` status's
 * side effects (spots, Square inventory, waitlist) are the Firestore triggers
 * on `registrations/{id}`.
 *
 * A POS sale is ambiguous: it writes one registration per class line on the
 * same payment and may include shop items, so a refund on it may not be for
 * the class at all. Every matched registration is flagged for review instead
 * (`refund-review` on the Inbox) and nothing else changes; if it was the
 * class, the registration is cancelled as "already refunded in Square".
 *
 * A refund any match already records (made by `cancelRegistration`, or an
 * earlier delivery) changes nothing.
 *
 * Payload shape:
 *   data.object.refund.{ id, payment_id, order_id?, amount_money: { amount,
 *   currency }, status, updated_at? }
 */
export async function handleRefundEvent(
  event: WebhookEvent
): Promise<{ action: string; details: string }> {
  const refund = (
    event.data.object as
      | {
          refund?: {
            id?: string;
            payment_id?: string;
            order_id?: string;
            amount_money?: { amount?: number; currency?: string };
            status?: string;
            updated_at?: string;
          };
        }
      | undefined
  )?.refund;

  const refundId = refund?.id ?? event.data.id;
  if (!refundId) {
    return { action: 'skipped', details: 'No refund id in payload' };
  }

  if (refund?.status !== 'COMPLETED') {
    return {
      action: 'skipped',
      details: `refund ${refundId} not completed (status=${refund?.status ?? 'unknown'})`,
    };
  }

  const amountCents = Number(refund.amount_money?.amount ?? 0);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return { action: 'skipped', details: `refund ${refundId} has no amount` };
  }

  const byPayment = refund.payment_id
    ? await RegistrationRepository.findAllBySquarePaymentId(refund.payment_id)
    : [];
  const matches =
    byPayment.length > 0 || !refund.order_id
      ? byPayment
      : await RegistrationRepository.findAllBySquareOrderId(refund.order_id);

  if (matches.length === 0) {
    return {
      action: 'skipped',
      details: `refund ${refundId}: no class registration for payment ${refund.payment_id ?? 'none'} / order ${refund.order_id ?? 'none'}`,
    };
  }

  // Made in the app (cancelRegistration records its id) or already handled:
  // checked across every match, so an in-app refund of one POS class does not
  // flag its siblings on the same sale.
  if (isSquareRefundRecorded(matches, refundId)) {
    return {
      action: 'skipped',
      details: `refund ${refundId} already recorded on ${matches.map((r) => r.id).join(', ')} (idempotent)`,
    };
  }

  const parsedAt = refund.updated_at ? new Date(refund.updated_at) : new Date();
  const input = {
    refundId,
    amountCents,
    at: Number.isNaN(parsedAt.getTime()) ? new Date() : parsedAt,
  };

  // A registration moved to another class leaves its original on the same
  // payment. The money belongs to the new one, so the original is not a match.
  const holding = matches.filter((r) => !isMovedAway(r));
  const owners = holding.length > 0 ? holding : matches;

  if (!isSquareRefundUnambiguous(owners)) {
    const flagged: string[] = [];
    for (const registration of owners) {
      const result = await RegistrationRepository.flagSquareRefundForReview(
        registration.id,
        input
      );
      if (result?.outcome === 'flagged') flagged.push(registration.id);
    }
    if (flagged.length === 0) {
      return {
        action: 'skipped',
        details: `refund ${refundId} already flagged (idempotent)`,
      };
    }
    return {
      action: 'flagged',
      details: `refund ${refundId} of ${amountCents} cents on a payment with ${owners.length} registration(s) (${owners.map((r) => r.source).join(', ')}); flagged for review: ${flagged.join(', ')}`,
    };
  }

  const [registration] = owners;
  const result = await RegistrationRepository.applySquareRefund(
    registration.id,
    input
  );

  if (!result) {
    return {
      action: 'skipped',
      details: `refund ${refundId}: registration ${registration.id} vanished`,
    };
  }

  const { outcome, registration: updated } = result;
  if (outcome === 'duplicate') {
    return {
      action: 'skipped',
      details: `refund ${refundId} already counted on ${registration.id} (idempotent)`,
    };
  }

  await RegistrationActivityRepository.record(registration.id, {
    type: 'refunded-in-square',
    at: input.at,
    fromStatus: registration.status,
    toStatus: updated.status,
    amountCents,
    squareRefundIds: [refundId],
  });

  return {
    action: outcome === 'full' ? 'refunded' : 'partially-refunded',
    details: `${registration.id}: ${updated.refundedAmountCents ?? 0} of ${updated.pricePaidCents} cents refunded (refund ${refundId})`,
  };
}

/**
 * Map a Square subscription status to our member status. Square statuses that
 * end billing (CANCELED/DEACTIVATED) collapse to `cancelled`.
 */
const SQUARE_TO_MEMBER_STATUS: Record<string, CraftClubMemberStatus> = {
  ACTIVE: 'active',
  PAUSED: 'paused',
  CANCELED: 'cancelled',
  DEACTIVATED: 'cancelled',
};

/**
 * Handle subscription.created / subscription.updated webhooks.
 *
 * Square owns the billing lifecycle; this reconciles our mirrored member record
 * to the subscription's current status and paid-through date. Idempotent —
 * duplicate/retried deliveries that carry no change are skipped, so we never
 * thrash the member doc.
 *
 * Payload shape:
 *   data.object.subscription.{ id, status, charged_through_date }
 */
export async function handleSubscriptionEvent(
  event: WebhookEvent
): Promise<{ action: string; details: string }> {
  const subscription = (
    event.data.object as
      | {
          subscription?: {
            id?: string;
            status?: string;
            charged_through_date?: string;
          };
        }
      | undefined
  )?.subscription;

  const subscriptionId = subscription?.id ?? event.data.id;
  if (!subscriptionId) {
    return { action: 'skipped', details: 'No subscription id in payload' };
  }

  const member = await CraftClubMemberRepository.findBySubscriptionId(
    subscriptionId
  );
  if (!member) {
    return {
      action: 'skipped',
      details: `No Craft Club member for subscription ${subscriptionId}`,
    };
  }

  const mappedStatus = subscription?.status
    ? SQUARE_TO_MEMBER_STATUS[subscription.status]
    : undefined;
  const periodEnd = subscription?.charged_through_date
    ? new Date(subscription.charged_through_date)
    : undefined;

  const updates: UpdateCraftClubMemberInput = { id: member.id };
  let changed = false;

  if (mappedStatus && mappedStatus !== member.status) {
    updates.status = mappedStatus;
    if (mappedStatus === 'cancelled' && !member.cancelledAt) {
      updates.cancelledAt = new Date();
    }
    changed = true;
  }
  if (
    periodEnd &&
    periodEnd.getTime() !== member.currentPeriodEndsAt?.getTime()
  ) {
    updates.currentPeriodEndsAt = periodEnd;
    changed = true;
  }

  if (!changed) {
    return {
      action: 'skipped',
      details: `Subscription ${subscriptionId} already in sync (idempotent)`,
    };
  }

  await CraftClubMemberRepository.update(updates);
  return {
    action: 'updated',
    details: `Member ${member.id} → ${updates.status ?? member.status}`,
  };
}

// Webhook signature key is the only secret we need here. Catalog sync
// (which needs full Square credentials) runs in processCatalogSyncRequest.
const webhookSignatureKey = defineSecret('SQUARE_WEBHOOK_SIGNATURE_KEY');

/**
 * Square webhook endpoint
 *
 * Receives webhook events from Square and processes them.
 * Must be deployed and registered in Square Dashboard.
 *
 * Each Firebase project has its own webhook registered with Square:
 * - maple-and-spruce-dev: sandbox webhook
 * - maple-and-spruce: production webhook
 */
export const squareWebhook = onRequest(
  {
    region: 'us-east4',
    memory: '512MiB',
    concurrency: 10,
    secrets: [webhookSignatureKey],
  },
  async (request, response) => {
    // Only accept POST
    if (request.method !== 'POST') {
      response.status(405).send('Method not allowed');
      return;
    }

    try {
      // Get raw body for signature verification
      const rawBody = JSON.stringify(request.body);
      const signature = request.headers['x-square-hmacsha256-signature'] as string | undefined;

      // Get the webhook signature key - accessed at runtime, not cold start
      const signatureKey = webhookSignatureKey.value();

      // Get the webhook URL (needed for signature verification)
      // Use the notification URL exactly as registered in Square Dashboard
      const webhookUrl = FirebaseProject.functionUrl('squareWebhook');

      console.log('Signature verification:', {
        receivedSignature: signature,
        webhookUrl,
        bodyLength: rawBody.length,
        projectId: FirebaseProject.projectId,
      });

      // Verify signature
      if (!verifySignature(rawBody, signature, signatureKey, webhookUrl)) {
        console.error('Webhook signature verification failed');
        response.status(401).send('Invalid signature');
        return;
      }

      const event = request.body as WebhookEvent;
      console.log(`Received Square webhook: ${event.type} (${event.event_id})`);

      // Handle the event based on type
      let result: { action: string; details: string };

      switch (event.type) {
        case 'catalog.version.updated':
          result = await handleCatalogUpdate();
          break;

        case 'inventory.count.updated':
          result = await handleInventoryUpdate(event);
          break;

        case 'invoice.payment_made':
          result = await handleInvoicePaymentMade(event);
          break;

        case 'payment.created':
        case 'payment.updated':
          result = await handlePaymentUpsert(event);
          break;

        case 'refund.created':
        case 'refund.updated':
          result = await handleRefundEvent(event);
          break;

        case 'subscription.created':
        case 'subscription.updated':
          result = await handleSubscriptionEvent(event);
          break;

        default:
          result = {
            action: 'skipped',
            details: `Unhandled event type: ${event.type}`,
          };
      }

      console.log(`Webhook result: ${result.action} - ${result.details}`);

      // Always return 200 to acknowledge receipt (even for skipped events)
      // Square will retry if we return an error
      response.status(200).json({
        received: true,
        event_id: event.event_id,
        ...result,
      });
    } catch (error) {
      console.error('Webhook processing error:', error);

      // Return 500 so Square will retry
      response.status(500).json({
        error: error instanceof Error ? error.message : 'Internal error',
      });
    }
  }
);
