import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { Box } from '@mui/material';
import { BUILT_IN_ROOM, type Room } from '@maple/ts/domain';
import { RoomFormDialog } from './RoomFormDialog';
import { RoomList } from './RoomList';

const barn: Room = { ...BUILT_IN_ROOM, id: 'r-1', name: 'Barn' };
const attic: Room = { ...BUILT_IN_ROOM, id: 'r-2', name: 'Attic', active: false };

const meta = {
  component: RoomList,
  title: 'Rooms/RoomList',
  parameters: { layout: 'centered' },
  args: {
    roomsState: { status: 'success', data: [BUILT_IN_ROOM, attic, barn] },
    onRename: fn(),
    onSetActive: fn().mockResolvedValue(undefined),
  },
  render: (args) => (
    <Box sx={{ width: 640, maxWidth: '100%' }}>
      <RoomList {...args} />
    </Box>
  ),
} satisfies Meta<typeof RoomList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, args }) => {
    // The lesson default can be renamed but not retired.
    await expect(canvas.queryByRole('button', { name: 'Retire Spruce Room' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Rename Spruce Room' }));
    await expect(args.onRename).toHaveBeenCalledWith(BUILT_IN_ROOM);
    await userEvent.click(canvas.getByRole('button', { name: 'Retire Barn' }));
    await expect(args.onSetActive).toHaveBeenCalledWith(barn, false);
    await userEvent.click(canvas.getByRole('button', { name: 'Bring back Attic' }));
    await expect(args.onSetActive).toHaveBeenCalledWith(attic, true);
  },
};

/** The server's reason is shown when a room can't be retired. */
export const StillBooked: Story = {
  args: {
    onSetActive: async () => {
      throw new Error('Barn still has 2 upcoming bookings. Move or cancel them first.');
    },
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Retire Barn' }));
    await expect(await canvas.findByText(/2 upcoming bookings/)).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { roomsState: { status: 'loading' } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const FailedToLoad: Story = {
  args: { roomsState: { status: 'error', error: 'No connection' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Couldn't load the rooms/)).toBeInTheDocument();
  },
};

const submitName = fn();

/** Adding a room: a blank name is refused, then a good one is saved. */
export const AddRoom: Story = {
  render: () => <RoomFormDialog open onClose={fn()} onSubmit={submitName} />,
  play: async () => {
    submitName.mockClear().mockResolvedValue(undefined);
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Add room' }));
    await expect(dialog.getByText('Name is required')).toBeInTheDocument();
    await expect(submitName).not.toHaveBeenCalled();
    await userEvent.type(dialog.getByLabelText(/Room name/), ' Loft ');
    await userEvent.click(dialog.getByRole('button', { name: 'Add room' }));
    await waitFor(() => expect(submitName).toHaveBeenCalledWith('Loft'));
  },
};

/** Renaming to a name already taken shows why, and keeps the dialog open. */
export const RenameRefused: Story = {
  render: () => (
    <RoomFormDialog
      open
      room={barn}
      onClose={fn()}
      onSubmit={async () => {
        throw new Error('Room with name "Loft" already exists');
      }}
    />
  ),
  play: async () => {
    const dialog = within(await screen.findByRole('dialog'));
    await expect(dialog.getByLabelText(/Room name/)).toHaveValue('Barn');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await expect(await dialog.findByText(/already exists/)).toBeInTheDocument();
  },
};
