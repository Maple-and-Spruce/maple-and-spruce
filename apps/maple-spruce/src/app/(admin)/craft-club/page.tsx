'use client';

import { useState, useCallback, useMemo } from 'react';
import {
  Box,
  Typography,
  TextField,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Chip,
  Stack,
  Alert,
  CircularProgress,
  Paper,
} from '@mui/material';
import type {
  CraftClubMember,
  CraftClubMemberStatus,
} from '@maple/ts/domain';
import { CRAFT_CLUB_MONTHLY_PRICE_CENTS, errorMessageFor } from '@maple/ts/domain';
import { CopyActiveEmailsButton } from '../../../components/craft-club/CopyActiveEmailsButton';
import { useCraftClubMembers } from '../../../hooks';

const STATUS_LABELS: Record<CraftClubMemberStatus, string> = {
  requested: 'Requested',
  approved: 'Approved',
  active: 'Active',
  past_due: 'Past due',
  paused: 'Paused',
  cancelled: 'Cancelled',
};

const STATUS_COLORS: Record<
  CraftClubMemberStatus,
  'default' | 'info' | 'success' | 'warning' | 'error'
> = {
  requested: 'warning',
  approved: 'info',
  active: 'success',
  past_due: 'error',
  paused: 'default',
  cancelled: 'default',
};

function formatDate(date?: Date): string {
  if (!date) return '—';
  return new Date(date).toLocaleDateString();
}

export default function CraftClubPage() {
  const [statusFilter, setStatusFilter] = useState<
    CraftClubMemberStatus | ''
  >('');

  const filters = useMemo(
    () => ({ status: statusFilter || undefined }),
    [statusFilter]
  );

  const { membersState, approveMember, updateMember, subscriptionAction } =
    useCraftClubMembers(filters);
  // The same list, and no second request, until a filter is picked.
  const { membersState: allMembersState } = useCraftClubMembers();

  // Approve-by-email form
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  /** Runs one member's action. A failure has to be seen: they may still be charged. */
  const runForMember = useCallback(
    async (member: CraftClubMember, doing: string, action: () => Promise<unknown>) => {
      setRowBusyId(member.id);
      setRowError(null);
      try {
        await action();
      } catch (err) {
        setRowError(
          `Could not ${doing} ${member.email}: ${errorMessageFor(err, 'it may not have gone through. Reload the page to check.')}`
        );
      } finally {
        setRowBusyId(null);
      }
    },
    []
  );

  const monthlyPrice = (CRAFT_CLUB_MONTHLY_PRICE_CENTS / 100).toFixed(2);

  const handleApprove = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      setSubmitting(true);
      try {
        await approveMember({
          email: email.trim(),
          name: name.trim() || undefined,
        });
        setEmail('');
        setName('');
      } catch (err) {
        setFormError(
          errorMessageFor(err, 'Failed to approve email')
        );
      } finally {
        setSubmitting(false);
      }
    },
    [approveMember, email, name]
  );

  const handlePromoteRequest = (member: CraftClubMember) =>
    runForMember(member, 'approve', () => approveMember({ email: member.email }));

  const handleRevoke = (member: CraftClubMember) =>
    runForMember(member, 'revoke', () => updateMember({ id: member.id, status: 'cancelled' }));

  const handleSubscriptionAction = async (
    action: 'pause' | 'resume' | 'cancel',
    member: CraftClubMember
  ) => {
    if (action === 'cancel') {
      const ok = window.confirm(
        `Cancel ${member.email}'s Craft Club membership? They keep access through the current period.`
      );
      if (!ok) return;
    }
    await runForMember(member, action, () => subscriptionAction(action, member.id));
  };

  const members =
    membersState.status === 'success' ? membersState.data : [];

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1">
          Craft Club
        </Typography>
        <Typography variant="body2" color="textSecondary">
          Members pay ${monthlyPrice}/month for scheduled studio access.
          Materials are charged separately at the POS.
        </Typography>
      </Box>

      {/* Pre-approve an email */}
      <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Pre-approve an email
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          Only approved emails can attach a payment method and subscribe.
        </Typography>
        <Box component="form" onSubmit={handleApprove}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Email"
              type="email"
              size="small"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              sx={{ minWidth: 260 }}
            />
            <TextField
              label="Name (optional)"
              size="small"
              value={name}
              onChange={(e) => setName(e.target.value)}
              sx={{ minWidth: 200 }}
            />
            <Button
              type="submit"
              variant="contained"
              disabled={submitting || !email.trim()}
            >
              {submitting ? 'Approving…' : 'Approve'}
            </Button>
          </Stack>
          {formError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {formError}
            </Alert>
          )}
        </Box>
      </Paper>

      {/* Filter */}
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          mb: 2,
        }}
      >
        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel>Filter by Status</InputLabel>
          <Select
            value={statusFilter}
            label="Filter by Status"
            onChange={(e) =>
              setStatusFilter(
                (e.target.value as CraftClubMemberStatus) || ''
              )
            }
          >
            <MenuItem value="">
              <em>All Statuses</em>
            </MenuItem>
            {(
              Object.keys(STATUS_LABELS) as CraftClubMemberStatus[]
            ).map((s) => (
              <MenuItem key={s} value={s}>
                {STATUS_LABELS[s]}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <CopyActiveEmailsButton allMembersState={allMembersState} />
      </Box>

      {rowError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setRowError(null)}>
          {rowError}
        </Alert>
      )}

      {membersState.status === 'loading' && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress />
        </Box>
      )}

      {membersState.status === 'error' && (
        <Alert severity="error">{membersState.error}</Alert>
      )}

      {membersState.status === 'success' && (
        <Paper variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Email</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Approved</TableCell>
                <TableCell>Subscribed</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {members.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} align="center">
                    <Typography
                      variant="body2"
                      color="textSecondary"
                      sx={{ py: 2 }}
                    >
                      No members yet.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {members.map((member) => (
                <TableRow key={member.id}>
                  <TableCell>{member.email}</TableCell>
                  <TableCell>{member.name ?? '—'}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={STATUS_LABELS[member.status]}
                      color={STATUS_COLORS[member.status]}
                    />
                  </TableCell>
                  <TableCell>{formatDate(member.approvedAt)}</TableCell>
                  <TableCell>{formatDate(member.subscribedAt)}</TableCell>
                  <TableCell align="right">
                    {member.status === 'requested' && (
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={rowBusyId === member.id}
                        onClick={() => handlePromoteRequest(member)}
                      >
                        Approve
                      </Button>
                    )}
                    {member.status === 'approved' && (
                      <Button
                        size="small"
                        color="error"
                        disabled={rowBusyId === member.id}
                        onClick={() => handleRevoke(member)}
                      >
                        Revoke
                      </Button>
                    )}
                    {(member.status === 'active' ||
                      member.status === 'past_due') && (
                      <>
                        <Button
                          size="small"
                          disabled={rowBusyId === member.id}
                          onClick={() =>
                            handleSubscriptionAction('pause', member)
                          }
                        >
                          Pause
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          disabled={rowBusyId === member.id}
                          onClick={() =>
                            handleSubscriptionAction('cancel', member)
                          }
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                    {member.status === 'paused' && (
                      <>
                        <Button
                          size="small"
                          variant="outlined"
                          disabled={rowBusyId === member.id}
                          onClick={() =>
                            handleSubscriptionAction('resume', member)
                          }
                        >
                          Resume
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          disabled={rowBusyId === member.id}
                          onClick={() =>
                            handleSubscriptionAction('cancel', member)
                          }
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}
    </>
  );
}
