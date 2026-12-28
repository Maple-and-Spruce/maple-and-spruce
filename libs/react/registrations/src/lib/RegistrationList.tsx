'use client';

import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  IconButton,
  Link,
  Skeleton,
  Alert,
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import type {
  Registration,
  RegistrationSource,
  RequestState,
  Class,
} from '@maple/ts/domain';
import { formatPrivateHourStart, registrationAttendeeName } from '@maple/ts/domain';
import { RegistrationNoteLine } from './RegistrationNoteLine';
import { classRosterHref, registrationStatusChip } from './registration-status';

interface RegistrationListProps {
  registrationsState: RequestState<Registration[]>;
  classes?: Class[];
  onViewDetail: (registration: Registration) => void;
  /** Link each class name to its roster. Off on the roster itself. */
  linkClasses?: boolean;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDate(date: Date | string): string {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getSourceLabel(source: RegistrationSource): string {
  return source === 'pos' ? 'POS' : 'Web';
}

/** "to Wheel Pottery" for one moved away, "moved from …" for the one it became. */
function moveCaption(
  registration: Registration,
  classNames: ReadonlyMap<string, string>
): string {
  const { movedToClassId, movedFromClassId } = registration;
  return movedToClassId
    ? `to ${classNames.get(movedToClassId) ?? 'another class'}`
    : `moved from ${classNames.get(movedFromClassId ?? '') ?? 'another class'}`;
}

export function RegistrationList({
  registrationsState,
  classes = [],
  onViewDetail,
  linkClasses = false,
}: RegistrationListProps) {
  if (
    registrationsState.status === 'loading' ||
    registrationsState.status === 'idle'
  ) {
    return (
      <Box sx={{ mt: 2 }}>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} height={60} sx={{ mb: 1 }} />
        ))}
      </Box>
    );
  }

  if (registrationsState.status === 'error') {
    return (
      <Alert severity="error" sx={{ mt: 2 }}>
        Failed to load registrations: {registrationsState.error}
      </Alert>
    );
  }

  const registrations = registrationsState.data;

  if (registrations.length === 0) {
    return (
      <Box sx={{ textAlign: 'center', py: 8, color: 'text.secondary' }}>
        <Typography variant="h6">No registrations found</Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>
          Registrations will appear here as customers sign up for classes.
        </Typography>
      </Box>
    );
  }

  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  return (
    <TableContainer component={Paper} sx={{ mt: 2 }}>
      <Table>
        <TableHead>
          <TableRow>
            <TableCell>Customer</TableCell>
            <TableCell>Class</TableCell>
            <TableCell>Qty</TableCell>
            <TableCell>Amount</TableCell>
            <TableCell>Status</TableCell>
            <TableCell>Source</TableCell>
            <TableCell>Date</TableCell>
            <TableCell align="right">Actions</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {registrations.map((registration) => (
            <TableRow key={registration.id} hover>
              <TableCell>
                <Typography variant="body2" sx={{
                  fontWeight: 500
                }}>
                  {registrationAttendeeName(registration)}
                </Typography>
                {registration.gift && (
                  <Typography variant="caption" color="textSecondary" component="div">
                    Gift from {registration.customerName}
                  </Typography>
                )}
                <Typography variant="caption" color="textSecondary">
                  {registration.customerEmail}
                </Typography>
                <RegistrationNoteLine notes={registration.notes} />
              </TableCell>
              <TableCell>
                {linkClasses ? (
                  <Link href={classRosterHref(registration.classId)}>
                    {classMap.get(registration.classId) || registration.classId}
                  </Link>
                ) : (
                  classMap.get(registration.classId) || registration.classId
                )}
                {registration.slotStart && (
                  <Typography variant="caption" color="textSecondary" component="div">
                    {formatPrivateHourStart(registration.slotStart)}
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                {registration.slotStart
                  ? `Group of ~${registration.groupSize ?? '?'}`
                  : registration.quantity}
              </TableCell>
              <TableCell>{formatCents(registration.pricePaidCents)}</TableCell>
              <TableCell>
                <Chip size="small" {...registrationStatusChip(registration)} />
                {(registration.movedToClassId ||
                  registration.movedFromClassId) && (
                  <Typography
                    variant="caption"
                    color="textSecondary"
                    component="div"
                  >
                    {moveCaption(registration, classMap)}
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                <Chip
                  label={getSourceLabel(registration.source)}
                  size="small"
                  variant="outlined"
                  color={registration.source === 'pos' ? 'primary' : 'default'}
                />
              </TableCell>
              <TableCell>
                <Typography variant="caption">
                  {formatDate(registration.createdAt)}
                </Typography>
              </TableCell>
              <TableCell align="right">
                <IconButton
                  size="small"
                  aria-label={`View ${registrationAttendeeName(registration)}`}
                  onClick={() => onViewDetail(registration)}
                >
                  <VisibilityIcon fontSize="small" />
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
