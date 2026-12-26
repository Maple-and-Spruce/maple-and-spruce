'use client';

/**
 * One invoice or card charge, as a lesson's row shows it.
 *
 * A record covering several lessons is written out on one of them, with its
 * amount. The others say which lesson that is, and never repeat the amount:
 * four lessons paid together must not read as four payments (#84).
 */
import { useState } from 'react';
import { Box, Button, Chip, Menu, MenuItem, Typography } from '@mui/material';
import type {
  BillingRecord,
  Invoice,
  InvoicePaymentSource,
  InvoiceStatus,
  Lesson,
  LessonChargeStatus,
  ManualInvoicePaymentSource,
  StudentRecordEntry,
} from '@maple/ts/domain';
import {
  BILLING_RECORD_KIND_LABELS,
  SCHEDULE_TIME_ZONE,
  chargeStatusDetail,
} from '@maple/ts/domain';
import { formatCents } from '@maple/react/lessons';
import type { BillingHandlers } from './billing-actions';

type ChipColor = 'default' | 'warning' | 'success' | 'info' | 'error';

const INVOICE_CHIPS: Record<InvoiceStatus, { label: string; color: ChipColor }> = {
  draft: { label: 'Draft invoice', color: 'default' },
  sent: { label: 'Invoice sent', color: 'info' },
  paid: { label: 'Paid', color: 'success' },
  void: { label: 'Invoice voided', color: 'default' },
};

const CHARGE_CHIPS: Record<
  LessonChargeStatus,
  { label: string; color: ChipColor }
> = {
  scheduled: { label: 'Charge scheduled', color: 'info' },
  charging: { label: 'Being charged now', color: 'warning' },
  paid: { label: 'Paid', color: 'success' },
  failed: { label: 'Charge failed', color: 'error' },
  cancelled: { label: 'Charge cancelled', color: 'default' },
  waived: { label: 'Waived', color: 'default' },
};

/** "Oct 6", in the studio's timezone. */
export function shortDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    timeZone: SCHEDULE_TIME_ZONE,
    month: 'short',
    day: 'numeric',
  });
}

function paidHow(source: InvoicePaymentSource | undefined, on: string): string {
  switch (source) {
    case undefined:
      return `paid ${on}`;
    case 'square-webhook':
      return `paid ${on} via Square`;
    case 'venmo-manual':
    case 'venmo-import':
      return `paid ${on} via Venmo`;
    case 'square-pos':
      return `paid ${on} in person`;
    case 'square-manual':
      return `paid ${on} by card in Square`;
    case 'admin-manual':
      return `marked paid ${on}`;
  }
}

/** "sent Mar 21, paid Mar 25 via Square". Kept after a void (#106). */
function invoiceHistory(invoice: Invoice): string {
  const parts = [
    invoice.issuedAt
      ? `sent ${shortDate(invoice.issuedAt)}`
      : `drafted ${shortDate(invoice.createdAt)}`,
  ];
  if (invoice.paidAt) {
    parts.push(paidHow(invoice.paymentRecord?.source, shortDate(invoice.paidAt)));
  }
  const note = invoice.paymentRecord?.note;
  return parts.join(', ') + (note ? ` (${note})` : '');
}

function history(record: BillingRecord): string {
  if (record.kind === 'invoice') return invoiceHistory(record.invoice);
  const verb = record.charge.status === 'paid' ? 'charged' : 'due';
  return `${verb} ${shortDate(record.date)}`;
}

/**
 * What the money is for: "4 lessons, Oct 6 to Oct 27 + Violin strings". Empty
 * when it is just the lesson on this row.
 */
function covers(record: BillingRecord, lessonsById: Map<string, Lesson>): string {
  const ids = [...new Set(record.lessonIds)];
  const dates = ids
    .map((id) => lessonsById.get(id)?.scheduledAt)
    .filter((d): d is Date => d !== undefined)
    .sort((a, b) => a.getTime() - b.getTime());
  const extras =
    record.kind === 'invoice'
      ? record.invoice.lineItems
          .filter((line) => !line.lessonId)
          .map((line) => line.description)
      : [];

  let lessons = '';
  const deleted = ids.length - dates.length;
  if (ids.length > 1 || deleted > 0 || (ids.length > 0 && extras.length > 0)) {
    lessons = `${ids.length} lesson${ids.length === 1 ? '' : 's'}`;
    if (dates.length > 1) {
      lessons += `, ${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}`;
    }
    if (deleted > 0) lessons += ` (${deleted} deleted)`;
  }
  return [lessons, ...extras].filter(Boolean).join(' + ');
}

function NextStep({
  record,
  handlers,
  disabled,
}: {
  record: BillingRecord;
  handlers: BillingHandlers;
  disabled: boolean;
}) {
  const [payMenu, setPayMenu] = useState<HTMLElement | null>(null);

  if (record.kind !== 'invoice') {
    const { charge } = record;
    const { onRetryCharge } = handlers;
    if (charge.status !== 'failed' || !onRetryCharge) return null;
    return (
      <Button
        size="small"
        variant="outlined"
        disabled={disabled}
        onClick={() => onRetryCharge(charge.id)}
      >
        Try again
      </Button>
    );
  }

  const { invoice } = record;
  if (invoice.status === 'draft') {
    return (
      <Button
        size="small"
        variant="outlined"
        disabled={disabled}
        onClick={() => handlers.onSendInvoice(invoice)}
      >
        Send invoice
      </Button>
    );
  }
  if (invoice.status !== 'sent') return null;

  const pay = (source: ManualInvoicePaymentSource) => () => {
    setPayMenu(null);
    handlers.onRecordPayment(invoice, source);
  };
  return (
    <>
      <Button
        size="small"
        variant="outlined"
        disabled={disabled}
        aria-haspopup="menu"
        onClick={(e) => setPayMenu(e.currentTarget)}
      >
        Mark paid
      </Button>
      <Menu
        anchorEl={payMenu}
        open={payMenu !== null}
        onClose={() => setPayMenu(null)}
      >
        <MenuItem onClick={pay('venmo-manual')}>Paid via Venmo</MenuItem>
        <MenuItem onClick={pay('admin-manual')}>Cash, check, or other</MenuItem>
        <MenuItem onClick={pay('square-manual')}>
          Paid by card in Square
        </MenuItem>
      </Menu>
    </>
  );
}

export function BillingEntry({
  entry: { record, lead },
  lesson,
  lessonsById,
  handlers,
  disabled,
}: {
  entry: StudentRecordEntry;
  /** The lesson whose row this is on, if it is on one. */
  lesson?: Lesson;
  lessonsById: Map<string, Lesson>;
  /** Left out where billing is only shown, as for a Hope student. */
  handlers?: BillingHandlers;
  disabled: boolean;
}) {
  const { label, color } =
    record.kind === 'invoice'
      ? INVOICE_CHIPS[record.invoice.status]
      : CHARGE_CHIPS[record.charge.status];
  const chip = <Chip label={label} size="small" color={color} variant="outlined" />;

  if (lead && lead.id !== lesson?.id) {
    const kind = record.kind === 'invoice' ? 'invoice' : 'charge';
    return (
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        {chip}
        <Typography variant="body2" color="textSecondary">
          {`Same ${kind} as ${shortDate(lead.scheduledAt)}`}
        </Typography>
      </Box>
    );
  }

  const what = covers(record, lessonsById);
  const problem =
    record.kind === 'invoice'
      ? record.invoice.squareSyncError &&
        `Square sync failed: ${record.invoice.squareSyncError}`
      : chargeStatusDetail(record.charge);
  const isProblem = record.kind === 'invoice' || record.charge.status === 'failed';
  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        {chip}
        <Typography
          variant="body2"
          sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatCents(record.amountCents)}
        </Typography>
        {handlers && (
          <NextStep record={record} handlers={handlers} disabled={disabled} />
        )}
      </Box>
      {what && <Typography variant="body2">{`For ${what}`}</Typography>}
      <Typography variant="caption" color="textSecondary" component="div">
        {`${BILLING_RECORD_KIND_LABELS[record.kind]}, ${history(record)}`}
      </Typography>
      {problem && (
        <Typography
          variant="caption"
          color={isProblem ? 'error' : 'textSecondary'}
          component="div"
        >
          {problem}
        </Typography>
      )}
    </Box>
  );
}
