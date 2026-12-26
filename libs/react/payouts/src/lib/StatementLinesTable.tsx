'use client';

import {
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { ClassSeatBreakdown, StatementAdjustment, StatementClassLine } from '@maple/ts/domain';
import { formatMoney, formatRate, formatSessionDate } from './payout-format';

export interface StatementLinesTableProps {
  classes: StatementClassLine[];
  adjustments: StatementAdjustment[];
  payRate: number | undefined;
  grossCents: number;
  totalOwedCents: number;
  /** Heading for the total row. */
  totalLabel?: string;
  /** On a preview: how each class's roster becomes its paid seats, by class id. */
  seatsByClass?: Record<string, ClassSeatBreakdown>;
}

function seats(n: number): string {
  return `${n} ${n === 1 ? 'seat' : 'seats'}`;
}

/** "8 seats counted: $520.00 × 75% = $390.00", then which seats are in and out. */
function SeatNotes({
  line,
  breakdown,
  payRate,
}: {
  line: StatementClassLine;
  breakdown: ClassSeatBreakdown;
  payRate: number | undefined;
}) {
  const counted = [
    breakdown.cancelledKept > 0 && `${breakdown.cancelledKept} cancelled without a refund`,
    breakdown.free > 0 && `${breakdown.free} at no charge`,
  ].filter(Boolean);
  const leftOut = [
    breakdown.refunded > 0 && `${breakdown.refunded} refunded`,
    breakdown.neverPaid > 0 && `${breakdown.neverPaid} never paid`,
    breakdown.moved > 0 && `${breakdown.moved} moved to another class`,
    breakdown.cancelled > 0 && `${breakdown.cancelled} cancelled`,
    breakdown.onAnotherStatement > 0 &&
      `${breakdown.onAnotherStatement} on another statement`,
  ].filter(Boolean);
  return (
    <Typography variant="body2" color="textSecondary" component="div">
      <div>
        {seats(line.headcount)} counted
        {counted.length > 0 && ` (includes ${counted.join(', ')})`}
        {payRate !== undefined &&
          `: ${formatMoney(line.grossCents)} × ${formatRate(payRate)} = ${formatMoney(line.shareCents)}`}
      </div>
      {leftOut.length > 0 && <div>Left out: {leftOut.join(', ')}</div>}
    </Typography>
  );
}

function sessionsLabel(line: StatementClassLine): string {
  const dates = line.sessions.map((s) => formatSessionDate(s.at)).join(', ');
  return line.totalSessions > 1
    ? `${dates} (${line.sessions.length} of ${line.totalSessions} sessions)`
    : dates;
}

/**
 * The classes and adjustments on a statement or a preview: sessions, headcount,
 * what students paid (pre-tax, after discount), and the instructor's share.
 */
export function StatementLinesTable({
  classes,
  adjustments,
  payRate,
  grossCents,
  totalOwedCents,
  totalLabel = 'Total owed',
  seatsByClass,
}: StatementLinesTableProps) {
  return (
    <TableContainer>
      <Table size="small" aria-label="Statement lines">
        <TableHead>
          <TableRow>
            <TableCell>Class</TableCell>
            <TableCell>Sessions</TableCell>
            <TableCell align="right">Students</TableCell>
            <TableCell align="right">Paid by students</TableCell>
            <TableCell align="right">Share ({formatRate(payRate)})</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {classes.map((line) => [
            <TableRow key={line.classId}>
              <TableCell>
                {line.className}
                {line.includesEarlierMonths && (
                  <Chip size="small" label="Includes earlier month" variant="outlined" sx={{ ml: 1 }} />
                )}
              </TableCell>
              <TableCell>{sessionsLabel(line)}</TableCell>
              <TableCell align="right">{line.headcount}</TableCell>
              <TableCell align="right">{formatMoney(line.grossCents)}</TableCell>
              <TableCell align="right">{formatMoney(line.shareCents)}</TableCell>
            </TableRow>,
            seatsByClass?.[line.classId] && (
              // Its own row, so the sentence has the table's width on a phone.
              <TableRow key={`${line.classId}-seats`}>
                <TableCell colSpan={5} sx={{ pt: 0 }}>
                  <SeatNotes
                    line={line}
                    breakdown={seatsByClass[line.classId]}
                    payRate={payRate}
                  />
                </TableCell>
              </TableRow>
            ),
          ])}
          {adjustments.map((adjustment) => (
            <TableRow key={adjustment.registrationId}>
              <TableCell colSpan={4}>
                <Typography variant="body2">
                  {adjustment.kind === 'moved' ? 'Moved to another class' : 'Refund'} after payout:{' '}
                  {adjustment.className}
                  {adjustment.refundedAt &&
                    ` (refunded ${formatSessionDate(adjustment.refundedAt)})`}
                  {adjustment.movedAt && ` (moved ${formatSessionDate(adjustment.movedAt)})`}
                </Typography>
              </TableCell>
              <TableCell align="right">{formatMoney(adjustment.shareCents)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3}>
              <Typography variant="subtitle2" component="span">
                {totalLabel}
              </Typography>
            </TableCell>
            <TableCell align="right">
              <Typography variant="body2" component="span">
                {formatMoney(grossCents)}
              </Typography>
            </TableCell>
            <TableCell align="right">
              <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700 }}>
                {formatMoney(totalOwedCents)}
              </Typography>
            </TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </TableContainer>
  );
}
