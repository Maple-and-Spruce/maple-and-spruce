import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { GetGiftSeatResponse } from '@maple/ts/firebase/api-types';
import { PrintableGiftSeatView } from './PrintableGiftSeatView';

const seat: GetGiftSeatResponse = {
  recipientName: 'Olive',
  fromName: 'Robin Ashfield',
  message: 'Happy birthday! I will drive.',
  className: 'Stained Glass TryIt',
  classDate: 'Saturday, January 23',
  classTime: '1:00 PM',
  location: 'Maple & Spruce',
};

const meta = {
  component: PrintableGiftSeatView,
  title: 'Gift Cards/PrintableGiftSeatView',
  parameters: { layout: 'fullscreen' },
  args: { onPrint: fn() },
} satisfies Meta<typeof PrintableGiftSeatView>;

export default meta;
type Story = StoryObj<typeof PrintableGiftSeatView>;

/** Names, note and date, and no code: the seat is already booked. */
export const Seat: Story = {
  args: { seatState: { status: 'success', data: seat } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'A card for Olive' })).toBeVisible();
    const article = canvas.getByRole('article', { name: 'Saved seat for Olive' });
    const page = within(article);
    await expect(page.getByText('We saved you a seat, Olive')).toBeVisible();
    await expect(page.getByText('Stained Glass TryIt')).toBeVisible();
    await expect(page.getByText('Saturday, January 23')).toBeVisible();
    await expect(page.getByText('From Robin Ashfield')).toBeVisible();
    await expect(page.queryByText(/code|gift card|\$/i)).toBeNull();

    const box = article.getBoundingClientRect();
    await expect(Math.round(box.width)).toBe(816);
    await expect(Math.round(box.height)).toBe(1056);
    await expect(
      document.querySelectorAll('.gift-certificate-print-root article')
    ).toHaveLength(1);

    await userEvent.click(canvas.getByRole('button', { name: 'Print or save as PDF' }));
    await expect(args.onPrint).toHaveBeenCalledTimes(1);
  },
};

/** The fullest page still shows who it is from and how to reach us. */
export const EverythingLong: Story = {
  args: {
    seatState: {
      status: 'success',
      data: {
        ...seat,
        recipientName: 'Olive Thompson and her sister',
        message: 'For all the times you said you would love to try this. '.repeat(6).slice(0, 300),
        className: 'Stained Glass Studio Series: Panels and Suncatchers',
        classDate: 'Jan 5, Jan 12, Jan 19, Jan 26, Feb 2, Feb 9',
        whatToBring: 'Closed-toe shoes, an apron, and a picture of something you would like to make',
        imageUrl:
          'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200"><rect width="600" height="200" fill="%23546346"/></svg>',
      },
    },
  },
  play: async ({ canvasElement }) => {
    const article = within(canvasElement).getByRole('article');
    const from = within(article).getByText('From Robin Ashfield').getBoundingClientRect();
    const contact = within(article).getByText(/Need a different day/).getBoundingClientRect();
    await expect(from.bottom).toBeLessThanOrEqual(contact.top);
    await expect(contact.bottom).toBeLessThan(article.getBoundingClientRect().bottom);
  },
};

export const Loading: Story = {
  args: { seatState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Loading your card')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled();
    await expect(canvas.queryByRole('article')).toBeNull();
  },
};

/** A cancelled seat, or a bad link: says why, and prints nothing. */
export const NotBooked: Story = {
  args: {
    seatState: {
      status: 'error',
      error: 'This seat is not booked any more, so there is no card to print.',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('not booked any more');
    await expect(canvas.queryByRole('article')).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Print or save as PDF' })).toBeNull();
  },
};
