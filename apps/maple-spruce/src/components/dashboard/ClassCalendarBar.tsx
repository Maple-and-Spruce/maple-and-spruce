'use client';

import { useMemo, useState } from 'react';
import NextLink from 'next/link';
import { Alert, Box, Button, Link, Skeleton, Typography } from '@mui/material';
import { borders, colors, radii, surfaces, text } from '@maple/react/theme';
import {
  MIN_CLASSES_PER_MONTH,
  classPlanHref,
  formatDateKey,
  monthPlanning,
  planningDayChoices,
  upcomingMonthCounts,
} from '@maple/ts/domain';
import type { Class, ClassMonthPlan, MonthPrompt, RequestState } from '@maple/ts/domain';
import { combinedStatus } from './dashboard-view';

export interface ClassCalendarBarProps {
  classesState: RequestState<Class[]>;
  plansState: RequestState<ClassMonthPlan[]>;
  now: Date;
  /** "Ask me again on this day", or "this is enough". Shared by the studio. */
  onSetPlan: (plan: { month: string; quietUntil?: string; settled?: boolean }) => void;
  saveError?: string | null;
}

/** Six dots, one per class a month needs, filled as they are listed. */
export function MonthDots({ filled, size = 7 }: { filled: number; size?: number }) {
  return (
    <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex', gap: '3px' }}>
      {Array.from({ length: MIN_CLASSES_PER_MONTH }, (_, i) => (
        <Box
          component="span"
          key={i}
          sx={{
            width: size,
            height: size,
            borderRadius: '50%',
            boxSizing: 'border-box',
            border: `1.5px solid ${colors.sageGreenDark}`,
            bgcolor: i < filled ? colors.sageGreenDark : 'transparent',
          }}
        />
      ))}
    </Box>
  );
}

function plural(n: number): string {
  return `${n} ${n === 1 ? 'class' : 'classes'}`;
}

/** The one question Home asks about the calendar. */
function PlanningCard({
  prompt,
  now,
  onSetPlan,
}: {
  prompt: MonthPrompt;
  now: Date;
  onSetPlan: ClassCalendarBarProps['onSetPlan'];
}) {
  const [choosing, setChoosing] = useState(false);
  const late = prompt.phase === 'late';
  const { month, name } = prompt;

  let title = `Time to plan ${name}`;
  let detail = `${prompt.listed === 0 ? 'Nothing is' : `${plural(prompt.listed)} ${prompt.listed === 1 ? 'is' : 'are'}`} listed. Listing the rest by ${formatDateKey(prompt.deadline)} gives them about five weeks to sell.`;
  if (late) {
    title = `${name} is ${plural(prompt.needed)} short`;
    detail = `Dates from ${formatDateKey(prompt.sellableFrom)} on still have time to sell. This is the last reminder for ${name}.`;
  } else if (choosing) {
    title = `When will you plan ${name}?`;
    detail = 'Home goes quiet about it for everyone until then.';
  }

  return (
    <Box
      component="section"
      aria-label="Class calendar"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 1.5,
        columnGap: 2.5,
        px: 2.5,
        py: 2,
        mb: 2.25,
        bgcolor: surfaces.paper,
        borderRadius: `${radii.lg}px`,
        border: `1px solid ${borders.subtle}`,
      }}
    >
      <Box sx={{ flex: '1 1 340px', minWidth: 0 }}>
        <Typography component="h2" sx={{ fontSize: 19, lineHeight: 1.35, color: text.primary }}>
          {title}
        </Typography>
        <Typography color="textSecondary" sx={{ fontSize: 14 }}>
          {detail}
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {choosing && !late ? (
          <>
            {planningDayChoices(prompt, now).map((day) => (
              <Button
                key={day}
                variant="outlined"
                onClick={() => onSetPlan({ month, quietUntil: day })}
              >
                {formatDateKey(day)}
              </Button>
            ))}
            <Button onClick={() => setChoosing(false)}>Back</Button>
          </>
        ) : (
          <>
            <Button variant="contained" component={NextLink} href={classPlanHref(month)}>
              {late ? `Add ${plural(prompt.needed)}` : `Plan ${name}`}
            </Button>
            {late ? (
              <Button variant="outlined" onClick={() => onSetPlan({ month, settled: true })}>
                {prompt.listed} is enough
              </Button>
            ) : (
              <Button variant="outlined" onClick={() => setChoosing(true)}>
                Choose a day
              </Button>
            )}
          </>
        )}
      </Box>
    </Box>
  );
}

/**
 * The class calendar on Home. On an ordinary day, one quiet line with how many
 * classes each month has. When it is time to plan a month, one question. The
 * day someone picks, or "this is enough", makes it quiet for everyone.
 */
export function ClassCalendarBar({
  classesState,
  plansState,
  now,
  onSetPlan,
  saveError,
}: ClassCalendarBarProps) {
  const status = combinedStatus([classesState, plansState]);
  const view = useMemo(() => {
    if (classesState.status !== 'success' || plansState.status !== 'success') return null;
    return {
      months: upcomingMonthCounts(classesState.data, now),
      ...monthPlanning(classesState.data, plansState.data, now),
    };
  }, [classesState, plansState, now]);

  if (status.status === 'error') {
    return (
      <Alert severity="error" sx={{ mb: 2.25 }}>
        Couldn&apos;t check the class calendar: {status.error}
      </Alert>
    );
  }
  if (!view) {
    return (
      <Box aria-busy="true" aria-label="Checking the class calendar" sx={{ mb: 2.25 }}>
        <Skeleton variant="text" width={320} sx={{ maxWidth: '100%', fontSize: 14 }} />
      </Box>
    );
  }

  return (
    <>
      {saveError && (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          {saveError}
        </Alert>
      )}
      {view.prompt ? (
        // A new question starts from its own first state.
        <PlanningCard
          key={`${view.prompt.month}-${view.prompt.phase}`}
          prompt={view.prompt}
          now={now}
          onSetPlan={onSetPlan}
        />
      ) : (
        <Box
          component="section"
          aria-label="Class calendar"
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: 2.75,
            rowGap: 0.5,
            mb: 2.25,
            fontSize: 14,
            color: text.primary,
          }}
        >
          <Link component={NextLink} href="/classes" color="inherit">
            Class calendar
          </Link>
          {view.months.map((m) => (
            <Box
              component="span"
              key={m.month}
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.875 }}
            >
              {m.name} <MonthDots filled={m.listed} />{' '}
              {m.listed >= MIN_CLASSES_PER_MONTH
                ? m.listed
                : `${m.listed} of ${MIN_CLASSES_PER_MONTH}`}
            </Box>
          ))}
          {view.waiting.map((w) => (
            <Box component="span" key={w.month}>
              Planning {w.name} on {formatDateKey(w.until)}{' '}
              <Link component={NextLink} href={classPlanHref(w.month)} color="inherit">
                Plan now
              </Link>
            </Box>
          ))}
        </Box>
      )}
    </>
  );
}
