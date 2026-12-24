import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent } from 'storybook/test';
import {
  mockProductDraftIncomplete,
  mockProductDraftReadyToSell,
} from '@maple/react/storybook-fixtures';
import type { Product } from '@maple/ts/domain';
import { ProductNextStep, type PipelineActions } from './ProductNextStep';
import {
  candidateIncomplete,
  candidateReady,
  estimatedInStore,
  etsyNoProduct,
  inStoreProduct,
  onEtsyProduct,
  pipelineTemplates,
} from './pipeline.fixtures';

/** The Next step cell (#383): what each stage asks for next. */
const meta = {
  component: ProductNextStep,
  title: 'Inventory/ProductNextStep',
  parameters: { layout: 'centered', a11y: { disable: true } },
} satisfies Meta<typeof ProductNextStep>;

export default meta;
type Story = StoryObj<typeof ProductNextStep>;

const actions = (over: Partial<PipelineActions> = {}): PipelineActions => ({
  etsyTemplatesState: { status: 'success', data: pipelineTemplates },
  onSetEtsyIntent: fn(),
  onMarkCounted: fn(),
  onPushToEtsy: fn(),
  ...over,
});

const story = (product: Product, over: Partial<PipelineActions> = {}) => ({
  args: { product, actions: actions(over), artist: { defaultCommissionRate: 0.3 } },
});

export const DraftWithGaps: Story = {
  ...story(mockProductDraftIncomplete),
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByText(/^Needs /)).toBeInTheDocument();
  },
};

export const DraftReadyButEstimated: Story = {
  // The fixture's count is an estimate, so it is not "ready" until counted.
  ...story(mockProductDraftReadyToSell),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByText('Ready to sell')).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Mark counted' }));
    expect(args.actions.onMarkCounted).toHaveBeenCalledWith(mockProductDraftReadyToSell);
  },
};

/** An artist added before the split was agreed: their pieces wait for it. */
export const DraftArtistNoSplit: Story = {
  ...story({ ...mockProductDraftReadyToSell, countVerified: true }),
  args: {
    product: { ...mockProductDraftReadyToSell, countVerified: true },
    actions: actions(),
    artist: {},
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText("Needs the artist's commission split")).toBeInTheDocument();
    expect(canvas.queryByText('Ready to sell')).not.toBeInTheDocument();
  },
};

export const DraftReady: Story = {
  ...story({ ...mockProductDraftReadyToSell, countVerified: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Ready to sell')).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Mark counted' })).not.toBeInTheDocument();
  },
};

export const InStoreDecideEtsy: Story = {
  ...story(inStoreProduct),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Yes' }));
    expect(args.actions.onSetEtsyIntent).toHaveBeenCalledWith(inStoreProduct, 'yes');
    await userEvent.click(canvas.getByRole('button', { name: 'No' }));
    expect(args.actions.onSetEtsyIntent).toHaveBeenLastCalledWith(inStoreProduct, 'no');
  },
};

export const InStoreEstimatedCount: Story = {
  ...story(estimatedInStore),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: 'Yes' })).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Mark counted' })).toBeInTheDocument();
  },
};

export const CandidatePushDisabled: Story = {
  ...story(candidateIncomplete),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('Etsy checklist 5 of 7')).toBeInTheDocument();
    expect(canvas.getByText(/Needs a description of at least 160 characters, size/)).toBeInTheDocument();
    const push = canvas.getByRole('button', { name: 'Push to Etsy' });
    expect(push).toBeDisabled();
    await userEvent.hover(push.parentElement as HTMLElement);
    expect(
      await within(document.body).findByText('Finish the checklist before pushing to Etsy')
    ).toBeInTheDocument();
    expect(args.actions.onPushToEtsy).not.toHaveBeenCalled();
  },
};

export const CandidateReadyToPush: Story = {
  ...story(candidateReady),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('Etsy checklist 7 of 7')).toBeInTheDocument();
    const push = canvas.getByRole('button', { name: 'Push to Etsy' });
    expect(push).toBeEnabled();
    await userEvent.click(push);
    expect(args.actions.onPushToEtsy).toHaveBeenCalledWith(candidateReady);
  },
};

export const CandidateBusy: Story = {
  ...story(candidateReady, { busyIds: new Set([candidateReady.id]) }),
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('button', { name: 'Push to Etsy' })).toBeDisabled();
  },
};

export const CandidateTemplatesLoading: Story = {
  ...story(candidateReady, { etsyTemplatesState: { status: 'loading' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('Loading Etsy checklist')).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Push to Etsy' })).not.toBeInTheDocument();
  },
};

export const CandidateTemplatesError: Story = {
  ...story(candidateReady, { etsyTemplatesState: { status: 'error', error: 'offline' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Could not load the Etsy templates')).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Push to Etsy' })).not.toBeInTheDocument();
  },
};

export const OnEtsy: Story = {
  ...story(onEtsyProduct),
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('link', { name: /View listing/ })).toHaveAttribute(
      'href',
      'https://www.etsy.com/listing/123456'
    );
  },
};

export const EtsyNo: Story = {
  ...story(etsyNoProduct),
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Reconsider for Etsy' }));
    expect(args.actions.onSetEtsyIntent).toHaveBeenCalledWith(etsyNoProduct, 'undecided');
  },
};
