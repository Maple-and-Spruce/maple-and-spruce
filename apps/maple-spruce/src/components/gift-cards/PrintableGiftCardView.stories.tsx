import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { GetPrintableGiftCardResponse } from '@maple/ts/firebase/api-types';
import { PrintableGiftCardView } from './PrintableGiftCardView';

const dollarCard: GetPrintableGiftCardResponse = {
  design: 'stained-glass',
  kind: 'amount',
  valueCents: 5000,
  recipientName: 'Olive Thompson',
  fromName: 'Robin Ashfield',
  message: 'Happy birthday! Pick something you love.',
  code: 'MAPLE2099517',
};

const CLASS_PICTURE =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 240" preserveAspectRatio="xMidYMid slice"><path fill="%23546346" d="M0 0h300L200 240H0z"/><path fill="%23C99B3B" d="M300 0h300v120L200 240z"/><path fill="%237A2E3A" d="M600 120v120H200z"/></svg>';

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
    await expect(canvas.getByRole('heading', { name: 'Your gift card' })).toBeVisible();

    const page = canvas.getByRole('article', { name: 'Gift card, $50' });
    const certificate = within(page);
    await expect(certificate.getByText('$50')).toBeVisible();
    await expect(certificate.getByText('Gift Card')).toBeVisible();
    await expect(certificate.getByText('MAPLE 2099 517')).toBeVisible();
    await expect(
      certificate.getByText('Never expires. Not redeemable for cash. Not valid for Music Together.')
    ).toBeVisible();

    await expect(certificate.getByText('To Olive Thompson, from Robin Ashfield')).toBeVisible();
    await expect(certificate.getByText('Happy birthday! Pick something you love.')).toBeVisible();

    // The barcode sits in the middle of the page.
    const middle = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    };
    const barcode = certificate.getByRole('img', { name: 'Barcode for the register' });
    await expect(Math.abs(middle(barcode) - middle(page))).toBeLessThan(2);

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

/** A class voucher names the class and never says "gift card" or shows a price. */
export const ClassCard: Story = {
  args: {
    cardState: {
      status: 'success',
      data: {
        ...dollarCard,
        kind: 'class',
        valueCents: 7000,
        className: 'Stained Glass Studio Series',
        imageUrl: CLASS_PICTURE,
        imageAlt: 'A stained glass panel',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = canvas.getByRole('article', { name: 'Class voucher, Stained Glass Studio Series' });
    await expect(canvas.getByRole('heading', { name: 'Your class voucher' })).toBeVisible();
    await expect(within(page).getByText('Stained Glass Studio Series')).toBeVisible();
    await expect(within(page).getByAltText('A stained glass panel')).toBeVisible();
    await expect(within(page).queryByText(/gift card/i)).toBeNull();
    await expect(within(page).queryByText('$70')).toBeNull();
  },
};

export const Loading: Story = {
  args: { cardState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Loading your gift')).toHaveAttribute(
      'aria-busy',
      'true'
    );
    await expect(canvas.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled();
    await expect(canvas.queryByRole('article')).toBeNull();
  },
};

/** The longest note, with line breaks, still leaves the code and footer on the page. */
export const LongNoteNoPicture: Story = {
  args: {
    cardState: {
      status: 'success',
      data: {
        ...dollarCard,
        kind: 'class',
        className: 'Stained Glass Studio Series',
        message: `For all the times you said you would love to try this.\n${'So now you can. '.repeat(15)}`.slice(0, 300),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement).getByRole('article');
    const bottom = page.getBoundingClientRect().bottom;
    const inside = (el: Element) => el.getBoundingClientRect().bottom <= bottom;
    await expect(inside(within(page).getByText('MAPLE 2099 517'))).toBe(true);
    await expect(inside(within(page).getByText(/Never expires/))).toBe(true);
    // Without a class picture it falls back to the gift card's artwork.
    await expect(within(page).getByAltText(/stained glass leaves/)).toBeVisible();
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
    await expect(canvas.getByRole('alert')).toHaveTextContent('also in the email we sent you');
    await expect(canvas.queryByRole('article')).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Print or save as PDF' })).toBeNull();
  },
};
