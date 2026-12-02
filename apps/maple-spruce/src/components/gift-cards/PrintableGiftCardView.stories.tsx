import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { GetPrintableGiftCardResponse } from '@maple/ts/firebase/api-types';
import { PrintableGiftCardView } from './PrintableGiftCardView';

const dollarCard: GetPrintableGiftCardResponse = {
  design: 'stained-glass',
  kind: 'amount',
  valueCents: 5000,
  code: 'MAPLE2099517',
};

const meta = {
  component: PrintableGiftCardView,
  title: 'Gift Cards/PrintableGiftCardView',
  parameters: { layout: 'fullscreen' },
  args: { onPrint: fn() },
} satisfies Meta<typeof PrintableGiftCardView>;

export default meta;
type Story = StoryObj<typeof PrintableGiftCardView>;

/**
 * A $50 card bought online, opened from the buyer's email (#371): Katie's
 * shop certificate with the card's code, one Letter page, and a print button.
 */
export const DollarCard: Story = {
  args: { cardState: { status: 'success', data: dollarCard } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Your gift certificate' })).toBeVisible();

    const page = canvas.getByRole('article', { name: 'Gift certificate, $50' });
    const certificate = within(page);
    await expect(certificate.getByText('$50')).toBeVisible();
    await expect(certificate.getByText('Gift Card')).toBeVisible();
    await expect(certificate.getByText('MAPLE 2099 517')).toBeVisible();
    await expect(
      certificate.getByText('Never expires. Not redeemable for cash. Not valid for Music Together.')
    ).toBeVisible();

    // One US Letter page: 8.5 x 11 inches at 96px to the inch.
    const box = page.getBoundingClientRect();
    await expect(Math.round(box.width)).toBe(816);
    await expect(Math.round(box.height)).toBe(1056);

    // Only the certificate prints: its copy sits in <body>, hidden on screen.
    const printRoot = document.querySelector('.gift-certificate-print-root');
    await expect(printRoot?.querySelectorAll('article')).toHaveLength(1);
    await expect(getComputedStyle(printRoot as Element).display).toBe('none');

    await userEvent.click(canvas.getByRole('button', { name: 'Print or save as PDF' }));
    await expect(args.onPrint).toHaveBeenCalledTimes(1);
  },
};

/** A class card shows just the class type, the short headline the email uses. */
export const ClassCard: Story = {
  args: {
    cardState: {
      status: 'success',
      data: { ...dollarCard, kind: 'class', valueCents: 7000, className: 'Pottery' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = canvas.getByRole('article', { name: 'Gift certificate, Pottery' });
    await expect(within(page).getByText('Pottery')).toBeVisible();
    await expect(within(page).queryByText('$70')).toBeNull();
    await expect(within(page).queryByText('One Pottery class')).toBeNull();
  },
};

export const Loading: Story = {
  args: { cardState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Loading your gift certificate')).toHaveAttribute(
      'aria-busy',
      'true'
    );
    await expect(canvas.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled();
    await expect(canvas.queryByRole('article')).toBeNull();
  },
};

/** A wrong or old link: says so, points back to the email, and shows no card. */
export const BadLink: Story = {
  args: {
    cardState: {
      status: 'error',
      error:
        'This gift card link is not valid. Check that you copied the whole link from your email, or contact us.',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('This gift card link is not valid');
    await expect(canvas.getByRole('alert')).toHaveTextContent('also in your gift card email');
    await expect(canvas.queryByRole('article')).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Print or save as PDF' })).toBeNull();
  },
};
