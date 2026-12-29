'use client';

import { useMemo } from 'react';
import { Alert, Box, Skeleton, Typography } from '@mui/material';
import { borders, colors, fonts, radii, surfaces, text } from '@maple/react/theme';
import type {
  Class,
  Registration,
  RequestState,
  WaitlistFollowUp,
} from '@maple/ts/domain';
import { DashboardActionLink, dashboardColors } from './DashboardCard';
import { buildClassAdvice, type ClassAdviceLine } from './class-advice-view';
import { combinedStatus } from './dashboard-view';

export interface ClassAdviceStripProps {
  classesState: RequestState<Class[]>;
  registrationsState: RequestState<Registration[]>;
  /** People waiting per class. The strip does without it if it fails. */
  waitlistCountsState: RequestState<Record<string, number>>;
  /** Who can be emailed about open classes; idle unless a class is slow. */
  followUpsState: RequestState<WaitlistFollowUp[]>;
  now: Date;
}

function AdviceRow({ line }: { line: ClassAdviceLine }) {
  return (
    <Box
      component="li"
      data-urgent={line.urgent ? 'true' : undefined}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 2.5,
        py: 1.25,
        borderTop: `1px solid ${borders.subtle}`,
        '@container (max-width: 580px)': { flexWrap: 'wrap' },
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          flexShrink: 0,
          bgcolor: line.urgent ? dashboardColors.clay : dashboardColors.ochre,
        }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 16, color: colors.brownDark }}>
          {line.title}
        </Typography>
        <Typography color="textSecondary" sx={{ fontSize: 13 }}>
          {line.detail}
        </Typography>
      </Box>
      <DashboardActionLink href={line.href}>{line.actionLabel}</DashboardActionLink>
    </Box>
  );
}

/**
 * Across the top of Home: when the class calendar is getting thin and what to
 * do about it, at most one line per rule. Gone when nothing is needed.
 */
export function ClassAdviceStrip({
  classesState,
  registrationsState,
  waitlistCountsState,
  followUpsState,
  now,
}: ClassAdviceStripProps) {
  const status = combinedStatus([classesState, registrationsState]);
  const lines = useMemo(() => {
    if (classesState.status !== 'success') return null;
    if (registrationsState.status !== 'success') return null;
    return buildClassAdvice({
      classes: classesState.data,
      registrations: registrationsState.data,
      waitlistCounts:
        waitlistCountsState.status === 'success' ? waitlistCountsState.data : null,
      followUps: followUpsState.status === 'success' ? followUpsState.data : null,
      now,
    });
  }, [classesState, registrationsState, waitlistCountsState, followUpsState, now]);

  if (status.status === 'error') {
    return (
      <Alert severity="error" sx={{ mb: 2.25 }}>
        Couldn&apos;t check the class calendar: {status.error}
      </Alert>
    );
  }
  if (!lines) {
    return (
      <Box aria-busy="true" aria-label="Checking the class calendar" sx={{ mb: 2.25 }}>
        <Skeleton variant="rounded" height={56} />
      </Box>
    );
  }
  const waitlistsFailed =
    waitlistCountsState.status === 'error' || followUpsState.status === 'error';
  if (lines.length === 0 && !waitlistsFailed) return null;

  return (
    <Box sx={{ containerType: 'inline-size', mb: 2.25 }}>
      <Box
        component="section"
        aria-labelledby="class-advice-heading"
        sx={{
          bgcolor: surfaces.paper,
          borderRadius: `${radii.lg}px`,
          border: `1px solid ${borders.subtle}`,
          overflow: 'hidden',
        }}
      >
        <Typography
          id="class-advice-heading"
          component="h2"
          sx={{
            fontFamily: fonts.heading,
            fontSize: 22,
            lineHeight: 1.2,
            color: text.primary,
            px: 2.5,
            pt: 2,
            pb: 1.25,
          }}
        >
          Class calendar
        </Typography>
        {lines.length > 0 && (
          <Box
            component="ul"
            aria-label="Class calendar advice"
            sx={{ listStyle: 'none', m: 0, p: 0 }}
          >
            {lines.map((line) => (
              <AdviceRow key={line.kind} line={line} />
            ))}
          </Box>
        )}
        {waitlistsFailed && (
          <Typography color="textSecondary" sx={{ fontSize: 13, px: 2.5, pb: 1.5, pt: 0.5 }}>
            Couldn&apos;t check the class waitlists.
          </Typography>
        )}
      </Box>
    </Box>
  );
}
