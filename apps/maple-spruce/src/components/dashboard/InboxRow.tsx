'use client';

import { Box, IconButton, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { borders, colors, fonts, text } from '@maple/react/theme';
import type { InboxItem } from '@maple/ts/domain';
import { DashboardActionLink, dashboardColors, ellipsis } from './DashboardCard';
import {
  inboxAgeText,
  inboxDoneLabel,
  inboxGroupAction,
  inboxGroupDetail,
  inboxGroupTitle,
  inboxKindLabel,
  inboxTone,
  type InboxGroup,
  type InboxTone,
} from './inbox-view';

const TONES: Record<InboxTone, { dot: string; ink: string }> = {
  inquiry: { dot: colors.sageGreen, ink: colors.sageGreenDark },
  failure: { dot: dashboardColors.clay, ink: dashboardColors.clayInk },
  deadline: { dot: dashboardColors.ochre, ink: dashboardColors.ochreInk },
  quiet: { dot: dashboardColors.quietDot, ink: text.primary },
};

/** One item: what it is, where it is resolved, and "Mark done". */
export function InboxRow({
  item,
  now,
  onDismiss,
  wrap = false,
}: {
  item: InboxItem;
  now: Date;
  onDismiss: (key: string) => void;
  /** Let long text wrap, where the row is not in a fixed-height card. */
  wrap?: boolean;
}) {
  const tone = TONES[inboxTone(item.kind)];
  return (
    <Box
      component="li"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        pl: 2.5,
        pr: 1.25,
        py: 1.25,
        borderTop: `1px solid ${borders.subtle}`,
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          flexShrink: 0,
          bgcolor: tone.dot,
        }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {/* The age never truncates; a long kind label gives way instead. */}
        <Box
          sx={{
            display: 'flex',
            minWidth: 0,
            flexWrap: wrap ? 'wrap' : 'nowrap',
            whiteSpace: 'nowrap',
            fontFamily: fonts.button,
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: tone.ink,
          }}
        >
          <Box component="span" sx={{ ...(!wrap && ellipsis), flex: '0 1 auto' }}>
            {inboxKindLabel(item.kind)}
          </Box>
          <Box
            component="span"
            sx={{
              flexShrink: 0,
              color: item.urgent ? dashboardColors.clay : text.secondary,
            }}
          >
            <Box component="span" sx={{ color: tone.ink, px: 0.5 }}>
              ·
            </Box>
            {inboxAgeText(item, now)}
          </Box>
        </Box>
        <Typography
          sx={{ ...(!wrap && ellipsis), fontSize: 16, color: colors.brownDark, mt: 0.25 }}
        >
          {item.title}
        </Typography>
        {item.detail && (
          <Typography color="textSecondary" sx={{ ...(!wrap && ellipsis), fontSize: 13 }}>
            {item.detail}
          </Typography>
        )}
      </Box>
      <DashboardActionLink href={item.href}>{item.actionLabel}</DashboardActionLink>
      <IconButton
        aria-label={inboxDoneLabel(item)}
        title="Mark done"
        onClick={() => onDismiss(item.key)}
        sx={{ width: 32, height: 32, flexShrink: 0, color: text.secondary }}
      >
        <CheckIcon sx={{ fontSize: 18 }} />
      </IconButton>
    </Box>
  );
}

/** Several items of one kind on one row, for the Home card. */
export function InboxGroupRow({ group, now }: { group: InboxGroup; now: Date }) {
  const action = inboxGroupAction(group);
  return (
    <Box
      component="li"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        pl: 2.5,
        pr: 2.5,
        py: 1.5,
        borderTop: `1px solid ${borders.subtle}`,
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          flexShrink: 0,
          bgcolor: TONES[inboxTone(group.kind)].dot,
        }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ ...ellipsis, fontSize: 16, color: colors.brownDark }}>
          {inboxGroupTitle(group)}
        </Typography>
        <Typography color="textSecondary" sx={{ ...ellipsis, fontSize: 13 }}>
          {inboxGroupDetail(group, now)}
        </Typography>
      </Box>
      <DashboardActionLink href={action.href}>{action.label}</DashboardActionLink>
    </Box>
  );
}
