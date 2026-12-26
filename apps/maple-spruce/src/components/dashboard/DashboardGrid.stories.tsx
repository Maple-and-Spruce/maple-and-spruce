import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, within } from 'storybook/test';
import { DashboardGrid } from './DashboardGrid';
import { TodayCard } from './TodayCard';
import { RecentRegistrationsCard } from './RecentRegistrationsCard';
import { ClassesThisWeekCard } from './ClassesThisWeekCard';
import { InboxCard } from './InboxCard';
import { SalesCard } from './SalesCard';
import { DASHBOARD_CARD_HEIGHT } from './DashboardCard';
import {
  FIXTURE_NOW,
  fixtureClasses,
  fixtureInboxItems,
  fixtureRegistrations,
  fixtureSales,
  fixtureStudioDay,
} from './dashboard-fixtures';

const classesState = { status: 'success', data: fixtureClasses } as const;
const registrationsState = { status: 'success', data: fixtureRegistrations } as const;

/** The admin Home grid (#235) as an admin sees it. All people are invented. */
const meta = {
  component: DashboardGrid,
  title: 'Dashboard/DashboardGrid',
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
  args: {
    children: (
      <>
        <TodayCard
          lessonsState={{ status: 'success', data: fixtureStudioDay }}
          classesState={classesState}
          registrationsState={registrationsState}
          now={FIXTURE_NOW}
        />
        <RecentRegistrationsCard
          registrationsState={registrationsState}
          classesState={classesState}
          now={FIXTURE_NOW}
        />
        <InboxCard
          inboxState={{ status: 'success', data: fixtureInboxItems }}
          now={FIXTURE_NOW}
          onDismiss={() => undefined}
        />
        <SalesCard salesState={{ status: 'success', data: fixtureSales }} />
        <ClassesThisWeekCard
          classesState={classesState}
          registrationsState={registrationsState}
          now={FIXTURE_NOW}
        />
      </>
    ),
  },
} satisfies Meta<typeof DashboardGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Storybook's test browser is narrow, so each width is set by a frame. */
const atWidth =
  (width: number): NonNullable<Story['decorators']> =>
  (Story) => (
    <Box sx={{ width }}>
      <Story />
    </Box>
  );

function cards(canvasElement: HTMLElement): Record<string, DOMRect> {
  const headings = within(canvasElement).getAllByRole('heading', { level: 2 });
  return Object.fromEntries(
    headings.map((h) => [
      h.textContent,
      (h.closest('section') as HTMLElement).getBoundingClientRect(),
    ])
  );
}

/** Nothing in the Sales card may be cut off by its fixed height or its edges. */
async function expectSalesFits(canvasElement: HTMLElement) {
  const heading = within(canvasElement).getByRole('heading', { name: 'Sales' });
  const card = heading.closest('section') as HTMLElement;
  await expect(card.scrollHeight).toBeLessThanOrEqual(card.clientHeight);
  const edge = card.getBoundingClientRect();
  const tiles = within(card).getByText('Average sale').getBoundingClientRect();
  const chart = within(card).getByRole('img').getBoundingClientRect();
  await expect(chart.right).toBeLessThanOrEqual(edge.right);
  await expect(chart.height).toBeGreaterThanOrEqual(120);
  await expect(chart.bottom).toBeLessThan(tiles.top);
}

export const ThreeColumns: Story = {
  decorators: atWidth(1280),
  play: async ({ canvasElement }) => {
    const rects = cards(canvasElement);
    await expect(Object.keys(rects)).toEqual([
      'Today',
      'Recent registrations',
      'Inbox',
      'Sales',
      'Classes this week',
    ]);
    // Every card is the same fixed height.
    for (const rect of Object.values(rects)) {
      await expect(rect.height).toBe(DASHBOARD_CARD_HEIGHT);
    }
    // Sales sits under the first two, with Classes this week beside it.
    await expect(rects['Sales'].left).toBe(rects['Today'].left);
    await expect(rects['Sales'].right).toBe(rects['Recent registrations'].right);
    await expect(rects['Classes this week'].top).toBe(rects['Sales'].top);
    await expectSalesFits(canvasElement);
  },
};

export const TwoColumns: Story = {
  decorators: atWidth(760),
  play: async ({ canvasElement }) => {
    const rects = cards(canvasElement);
    await expect(rects['Sales'].left).toBe(rects['Today'].left);
    await expect(rects['Sales'].right).toBe(rects['Recent registrations'].right);
    await expect(rects['Sales'].height).toBe(DASHBOARD_CARD_HEIGHT);
    // The hole beside the Inbox is filled.
    await expect(rects['Classes this week'].top).toBe(rects['Inbox'].top);
    await expectSalesFits(canvasElement);
  },
};

export const OneColumn: Story = {
  decorators: atWidth(360),
  play: async ({ canvasElement }) => {
    const rects = cards(canvasElement);
    await expect(rects['Sales'].width).toBe(rects['Today'].width);
    await expect(rects['Today'].height).toBe(DASHBOARD_CARD_HEIGHT);
    // Its two halves stack, so it grows rather than cutting the chart off.
    await expect(rects['Sales'].height).toBeGreaterThan(DASHBOARD_CARD_HEIGHT);
    await expectSalesFits(canvasElement);
  },
};
