'use client';

import { useMemo, useState } from 'react';
import NextLink from 'next/link';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Link,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
import { borders, fonts, radii, surfaces, text } from '@maple/react/theme';
import {
  MIN_CLASSES_PER_MONTH,
  classEditHref,
  firstSessionOf,
  formatDateKey,
  planDeadline,
  planMonthName,
  zonedDateKey,
} from '@maple/ts/domain';
import type {
  Class,
  ClassIdea,
  Instructor,
  Registration,
  RequestState,
} from '@maple/ts/domain';
import { combinedStatus } from '../dashboard/dashboard-view';
import { MonthDots } from '../dashboard/ClassCalendarBar';
import {
  addedTeaching,
  buildPlanMonth,
  ideaReason,
  ideaTeacher,
  sessionInstant,
} from './plan-month-view';

export interface PlanMonthProps {
  /** `YYYY-MM` */
  month: string;
  classesState: RequestState<Class[]>;
  registrationsState: RequestState<Registration[]>;
  instructorsState: RequestState<Instructor[]>;
  now: Date;
  /** Make one dated draft from an earlier class. */
  onCreateDraft: (sourceClassId: string, name: string, date: Date) => Promise<void>;
  /** Called once drafts were saved: Home waits until the deadline to ask again. */
  onPlanned: () => Promise<unknown>;
}

const card = {
  bgcolor: surfaces.paper,
  borderRadius: `${radii.lg}px`,
  border: `1px solid ${borders.subtle}`,
  overflow: 'hidden',
} as const;

const rowSx = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 1.5,
  px: 2.5,
  py: 1.25,
  borderTop: `1px solid ${borders.subtle}`,
} as const;

function Heading({ children, note }: { children: string; note?: string }) {
  return (
    <Box sx={{ px: 2.5, pt: 2, pb: 1.25 }}>
      <Typography component="h2" sx={{ fontSize: 20, color: text.primary }}>
        {children}
      </Typography>
      {note && (
        <Typography color="textSecondary" sx={{ fontSize: 14 }}>
          {note}
        </Typography>
      )}
    </Box>
  );
}

function dateOf(cls: Class): string {
  const first = firstSessionOf(cls);
  return first ? formatDateKey(zonedDateKey(first)) : 'No date';
}

function PlanBody({
  month,
  classes,
  registrations,
  instructors,
  now,
  onCreateDraft,
  onPlanned,
}: Omit<PlanMonthProps, 'classesState' | 'registrationsState' | 'instructorsState'> & {
  classes: Class[];
  registrations: Registration[];
  instructors: Instructor[];
}) {
  const plan = useMemo(
    () => buildPlanMonth(classes, registrations, month, now),
    [classes, registrations, month, now]
  );
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [dates, setDates] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);

  const name = planMonthName(month);
  const dateFor = (idea: ClassIdea) => dates[idea.sourceClassId] ?? idea.date;
  const chosen = plan.ideas.filter((i) => picked.has(i.sourceClassId));
  const count = plan.listed.length + plan.drafts.length + chosen.length;
  const undated = chosen.some((i) => !dateFor(i));

  const toggle = (idea: ClassIdea) => {
    const id = idea.sourceClassId;
    setPicked((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    // Suggested dates move as classes are added; one that was ticked stays put.
    setDates((all) => ({ ...all, [id]: all[id] ?? idea.date }));
  };

  const save = async () => {
    setSaving(true);
    setFailed([]);
    let made = 0;
    const missed: string[] = [];
    // One at a time: a failure then names exactly the class to try again.
    for (const idea of chosen) {
      try {
        await onCreateDraft(
          idea.sourceClassId,
          idea.name,
          sessionInstant(dateFor(idea), idea.time)
        );
        made += 1;
        setPicked((ids) => new Set([...ids].filter((id) => id !== idea.sourceClassId)));
      } catch (error) {
        console.error('Failed to create a planned class:', error);
        missed.push(idea.name);
      }
    }
    if (made > 0) await onPlanned();
    setSaved(made);
    setFailed(missed);
    setSaving(false);
  };

  const deadline = planDeadline(month);
  const later =
    deadline > zonedDateKey(now)
      ? ` Home will ask about ${name} once more, on ${formatDateKey(deadline)}, only if it is still short.`
      : '';

  return (
    <>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
        <MonthDots filled={count} size={13} />
        <Typography aria-live="polite" sx={{ color: text.primary }}>
          {count} of {MIN_CLASSES_PER_MONTH}
          {plan.drafts.length + chosen.length > 0 ? ' with these' : ' listed'}
        </Typography>
      </Box>

      {plan.listed.length > 0 && (
        <Box component="section" sx={card}>
          <Heading>Already listed</Heading>
          {plan.listed.map((c) => (
            <Box key={c.id} sx={rowSx}>
              <Typography sx={{ flex: 1 }}>{c.name}</Typography>
              <Typography color="textSecondary" sx={{ fontSize: 14 }}>
                {dateOf(c)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}

      {plan.drafts.length > 0 && (
        <Box component="section" sx={card}>
          <Heading>Drafts to publish</Heading>
          {plan.drafts.map((c) => (
            <Box key={c.id} sx={rowSx}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography>{c.name}</Typography>
                <Typography color="textSecondary" sx={{ fontSize: 13 }}>
                  {dateOf(c)}
                </Typography>
              </Box>
              <Button
                size="small"
                variant="outlined"
                component={NextLink}
                href={classEditHref(c.id)}
                aria-label={`Open draft: ${c.name}`}
              >
                Open draft
              </Button>
            </Box>
          ))}
        </Box>
      )}

      <Box component="section" sx={card}>
        <Heading note="Classes that filled well before, on weekdays with no class yet. Check the dates against your own calendar.">
          Tick the ones you want
        </Heading>
        {plan.ideas.length === 0 && (
          <Typography color="textSecondary" sx={{ ...rowSx, display: 'block' }}>
            No earlier classes to suggest for {name}.
          </Typography>
        )}
        {plan.ideas.map((idea) => (
          <Box key={idea.sourceClassId} sx={rowSx}>
            <Box
              component="label"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flex: '1 1 300px',
                minWidth: 0,
                cursor: 'pointer',
              }}
            >
              <Checkbox
                checked={picked.has(idea.sourceClassId)}
                onChange={() => toggle(idea)}
                disabled={saving}
                slotProps={{ input: { 'aria-label': idea.name } }}
              />
              <Box sx={{ minWidth: 0 }}>
                <Typography>{idea.name}</Typography>
                <Typography color="textSecondary" sx={{ fontSize: 13 }}>
                  {ideaReason(idea)}
                </Typography>
              </Box>
            </Box>
            <Typography sx={{ fontFamily: fonts.button, fontSize: 13, color: text.primary }}>
              {ideaTeacher(idea, instructors)}
            </Typography>
            <TextField
              type="date"
              size="small"
              value={dateFor(idea)}
              onChange={(e) =>
                setDates((all) => ({ ...all, [idea.sourceClassId]: e.target.value }))
              }
              disabled={saving}
              slotProps={{
                htmlInput: {
                  'aria-label': `Date for ${idea.name}`,
                  min: `${month}-01`,
                  max: `${month}-31`,
                },
              }}
              sx={{ width: 160 }}
            />
          </Box>
        ))}
      </Box>

      {failed.length > 0 && (
        <Alert severity="error">
          Couldn&apos;t save {failed.join(', ')}. Still ticked, so you can try again.
        </Alert>
      )}
      {saved > 0 && (
        <Alert severity="success">
          {saved} {saved === 1 ? 'draft' : 'drafts'} saved. Open each one above to publish it.
          {later}
        </Alert>
      )}

      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
        }}
      >
        <Typography sx={{ fontSize: 15, color: text.primary }}>
          {chosen.length > 0 ? addedTeaching(chosen, instructors) : ''}
        </Typography>
        <Button
          variant="contained"
          onClick={save}
          disabled={saving || chosen.length === 0 || undated}
        >
          {saving ? 'Saving…' : 'Save as drafts'}
        </Button>
      </Box>
    </>
  );
}

/**
 * Plan one month's classes in one sitting: what is listed, which drafts to
 * publish, and classes that filled before with a date to try. Saving makes
 * drafts; nothing is published from here.
 */
export function PlanMonth({
  classesState,
  registrationsState,
  instructorsState,
  ...rest
}: PlanMonthProps) {
  const status = combinedStatus([classesState, registrationsState, instructorsState]);
  let body;
  if (status.status === 'error') {
    body = <Alert severity="error">Couldn&apos;t load the classes: {status.error}</Alert>;
  } else if (
    classesState.status !== 'success' ||
    registrationsState.status !== 'success' ||
    instructorsState.status !== 'success'
  ) {
    body = (
      <Box aria-busy="true" aria-label="Loading">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="rounded" height={96} sx={{ mb: 2 }} />
        ))}
      </Box>
    );
  } else {
    body = (
      <PlanBody
        {...rest}
        classes={classesState.data}
        registrations={registrationsState.data}
        instructors={instructorsState.data}
      />
    );
  }
  return (
    <Box sx={{ maxWidth: 860, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      <Box>
        <Link component={NextLink} href="/" color="inherit" sx={{ fontSize: 14 }}>
          Back to Home
        </Link>
        <Typography component="h1" sx={{ fontSize: 32, lineHeight: 1.2, color: text.primary }}>
          Plan {planMonthName(rest.month)}
        </Typography>
      </Box>
      {body}
    </Box>
  );
}
