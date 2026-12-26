import type { Decorator, Meta, StoryObj } from '@storybook/react';
import { useQueryClient } from '@tanstack/react-query';
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test';
import { Box } from '@mui/material';
import { BUILT_IN_ROOM } from '@maple/ts/domain';
import { BookRoomForm } from './BookRoomForm';

/** Rooms already loaded, so the form works without a server. */
const withRooms: Decorator = (Story) => {
  const queryClient = useQueryClient();
  queryClient.setQueryDefaults(['rooms'], { staleTime: Infinity });
  queryClient.setQueryData(
    ['rooms'],
    [
      BUILT_IN_ROOM,
      { ...BUILT_IN_ROOM, id: 'r-1', name: 'Barn' },
      { ...BUILT_IN_ROOM, id: 'r-2', name: 'Attic', active: false },
    ]
  );
  return (
    <Box sx={{ width: 560, maxWidth: '100%' }}>
      <Story />
    </Box>
  );
};

const meta = {
  component: BookRoomForm,
  title: 'Events/BookRoomForm',
  parameters: { layout: 'centered' },
  decorators: [withRooms],
  args: {
    // A save takes a moment, as it does against the server.
    onSubmit: fn(() => new Promise<void>((resolve) => setTimeout(resolve, 200))),
  },
} satisfies Meta<typeof BookRoomForm>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Pick another room and book it. Retired rooms aren't offered. */
export const Default: Story = {
  play: async ({ canvas, args }) => {
    await userEvent.type(canvas.getByLabelText(/What's the booking/), 'Private rental');
    await userEvent.click(canvas.getByRole('combobox', { name: 'Room' }));
    await expect(screen.queryByRole('option', { name: /Attic/ })).toBeNull();
    await userEvent.click(await screen.findByRole('option', { name: 'Barn' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Book the room' }));
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Private rental', room: 'r-1', location: 'Barn' })
      )
    );
    // Ready for the next booking: the title is cleared, without an error.
    await waitFor(() => expect(canvas.getByLabelText(/What's the booking/)).toHaveValue(''));
    await expect(canvas.queryByText('Title is required')).toBeNull();
  },
};
