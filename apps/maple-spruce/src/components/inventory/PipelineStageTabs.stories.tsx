import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent } from 'storybook/test';
import {
  mockArtists,
  mockCategories,
  mockProductDiscontinued,
} from '@maple/react/storybook-fixtures';
import {
  countByStage,
  getProductStage,
  type Product,
  type RequestState,
} from '@maple/ts/domain';
import { PipelineStageTabs, type StageTab } from './PipelineStageTabs';
import { ProductDataTable } from './ProductDataTable';
import { pipelineProducts, pipelineTemplates } from './pipeline.fixtures';

/**
 * The inventory pipeline (#383): stage tabs with counts over the product
 * table, as the inventory page wires them.
 */
function Pipeline({ productsState }: { productsState: RequestState<Product[]> }) {
  const [stage, setStage] = useState<StageTab>('all');
  const products = productsState.status === 'success' ? productsState.data : [];
  const countsState = useMemo<RequestState<ReturnType<typeof countByStage>>>(
    () =>
      productsState.status === 'success'
        ? { status: 'success', data: countByStage(products) }
        : productsState.status === 'error'
          ? { status: 'error', error: productsState.error }
          : { status: 'loading' },
    [productsState, products]
  );
  const shown =
    stage === 'all' ? products : products.filter((p) => getProductStage(p) === stage);

  return (
    <>
      <PipelineStageTabs
        value={stage}
        onChange={setStage}
        countsState={countsState}
        total={productsState.status === 'success' ? products.length : undefined}
      />
      <ProductDataTable
        productsState={productsState}
        artistMap={new Map(mockArtists.map((a) => [a.id, a]))}
        categoryMap={new Map(mockCategories.map((c) => [c.id, c]))}
        onEdit={fn()}
        onDelete={fn()}
        filteredProducts={shown}
        emptyMessage="No products in this stage."
        pipeline={{
          etsyTemplatesState: { status: 'success', data: pipelineTemplates },
          onSetEtsyIntent: fn(),
          onMarkCounted: fn(),
          onPushToEtsy: fn(),
        }}
      />
    </>
  );
}

const meta = {
  component: Pipeline,
  title: 'Inventory/Pipeline',
  parameters: { a11y: { disable: true } },
} satisfies Meta<typeof Pipeline>;

export default meta;
type Story = StoryObj<typeof Pipeline>;

const tab = (canvas: ReturnType<typeof within>, name: RegExp) =>
  canvas.getByRole('tab', { name });

export const EachTab: Story = {
  args: {
    productsState: {
      status: 'success',
      data: [...pipelineProducts, mockProductDiscontinued],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(tab(canvas, /^All \(9\)$/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(canvas, /^Draft \(2\)$/)).toBeInTheDocument();
    expect(tab(canvas, /^In store \(2\)$/)).toBeInTheDocument();
    expect(tab(canvas, /^Etsy candidates \(2\)$/)).toBeInTheDocument();
    expect(tab(canvas, /^On Etsy \(1\)$/)).toBeInTheDocument();
    expect(tab(canvas, /^Etsy: no \(1\)$/)).toBeInTheDocument();

    await userEvent.click(tab(canvas, /^Draft/));
    expect(await canvas.findByText('Crochet Pumpkin, Small')).toBeInTheDocument();
    expect(canvas.getByText('Striped Shawl')).toBeInTheDocument();
    expect(canvas.queryByText('Sage Vase')).not.toBeInTheDocument();

    await userEvent.click(tab(canvas, /^In store/));
    expect(await canvas.findByText('Sage Vase')).toBeInTheDocument();
    expect(canvas.getAllByRole('button', { name: 'Yes' })).toHaveLength(2);

    await userEvent.click(tab(canvas, /^Etsy candidates/));
    expect(await canvas.findByText('Speckled Mug')).toBeInTheDocument();
    const pushes = canvas.getAllByRole('button', { name: 'Push to Etsy' });
    expect(pushes.filter((b) => (b as HTMLButtonElement).disabled)).toHaveLength(1);

    await userEvent.click(tab(canvas, /^On Etsy/));
    expect(await canvas.findByText('Listed Bowl')).toBeInTheDocument();

    await userEvent.click(tab(canvas, /^Etsy: no/));
    expect(await canvas.findByText('Bulk Earrings')).toBeInTheDocument();
    expect(canvas.queryByText('Listed Bowl')).not.toBeInTheDocument();
  },
};

export const EmptyStage: Story = {
  args: {
    productsState: { status: 'success', data: pipelineProducts.filter((p) => getProductStage(p) !== 'onEtsy') },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(tab(canvas, /^On Etsy \(0\)$/));
    expect(await canvas.findByText('No products in this stage.')).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { productsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('tablist').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true');
    expect(canvas.getByLabelText('Loading counts')).toBeInTheDocument();
    expect(tab(canvas, /^Draft$/)).toBeInTheDocument();
    expect(canvas.queryByText('No products in this stage.')).not.toBeInTheDocument();
  },
};

export const LoadError: Story = {
  args: { productsState: { status: 'error', error: 'offline' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/Failed to load products/)).toBeInTheDocument();
    expect(canvas.queryByLabelText('Loading counts')).not.toBeInTheDocument();
  },
};
