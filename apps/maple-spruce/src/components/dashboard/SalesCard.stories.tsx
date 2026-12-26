import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { DashboardGrid } from './DashboardGrid';
import { SalesCard } from './SalesCard';
import { fixtureNoSales, fixtureSales } from './dashboard-fixtures';

/** Sales (#235), at the width of two columns. Invented sales. */
const meta = {
  component: SalesCard,
  title: 'Dashboard/SalesCard',
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
  decorators: [
    (Story) => (
      <Box sx={{ width: 760 }}>
        <DashboardGrid>
          <Story />
        </DashboardGrid>
      </Box>
    ),
  ],
  args: { salesState: { status: 'success', data: fixtureSales } },
} satisfies Meta<typeof SalesCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const NO_SALES = /^No sales/;

export const Month: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'This month' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(canvas.getByTestId('net-sales')).toHaveTextContent('$1,459.00');
    // To 3:10 PM on Sep 14, which leaves out that evening's $500.
    await expect(canvas.getByText('vs Sep 1 to Sep 14')).toBeInTheDocument();
    await expect(
      canvas.getByRole('img', {
        name: 'Net sales by day, this month: $1,459.00, against $935.00 for Sep 1 to Sep 14',
      })
    ).toBeInTheDocument();

    const split = within(canvas.getByRole('list', { name: 'Net sales by area' }));
    await expect(split.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Shop$324.00',
      'Classes$935.00',
      'Lessons$165.00',
      'Other$35.00',
    ]);
    await expect(
      canvas.getByText('$68.90 also refunded, not taken out of net sales')
    ).toBeInTheDocument();
    await expect(canvas.getByText(/Music Together is not included/)).toBeInTheDocument();
    await expect(canvas.getByText('As of 3:10 PM')).toBeInTheDocument();

    // The figures behind the bars, for a screen reader.
    const row = canvas.getByRole('row', { name: /Mon, Oct 5/ });
    await expect(row).toHaveTextContent('$540.00');
  },
};

export const SwitchPeriod: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '7 days' }));
    await expect(canvas.getByText('Net sales, last 7 days')).toBeInTheDocument();
    await expect(canvas.getByTestId('net-sales')).toHaveTextContent('$709.00');
    await expect(canvas.getAllByTestId('sales-bar')).toHaveLength(7);

    await userEvent.click(canvas.getByRole('button', { name: 'Today' }));
    await expect(canvas.getByTestId('net-sales')).toHaveTextContent('$119.00');
    await expect(canvas.getByText('vs Wed, Oct 7 by 3:10 PM')).toBeInTheDocument();
    // Nothing unplaced today, so no Other row.
    await expect(canvas.queryByText('Other')).not.toBeInTheDocument();

    // Pressing the chosen period again leaves it chosen.
    await userEvent.click(canvas.getByRole('button', { name: 'Today' }));
    await expect(canvas.getByText('Net sales today')).toBeInTheDocument();
  },
};

export const BarTooltip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.hover(canvas.getAllByTestId('sales-bar')[4]);
    const page = within(canvasElement.ownerDocument.body);
    await waitFor(async () => {
      const tip = page.getByRole('tooltip');
      await expect(tip).toHaveTextContent('Mon, Oct 5: $540.00');
      await expect(tip).toHaveTextContent('Sat, Sep 5: $0.00');
    });
  },
};

export const Empty: Story = {
  args: { salesState: { status: 'success', data: fixtureNoSales } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No sales this month')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Today' }));
    await expect(canvas.getByText('No sales today')).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { salesState: { status: 'idle' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(canvas.queryByText(NO_SALES)).not.toBeInTheDocument();
    await expect(canvas.queryByText('$0.00')).not.toBeInTheDocument();
  },
};

export const LoadError: Story = {
  name: 'Error',
  args: { salesState: { status: 'error', error: 'Square is down' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      "Couldn't load sales: Square is down"
    );
    await expect(canvas.queryByText(NO_SALES)).not.toBeInTheDocument();
  },
};
