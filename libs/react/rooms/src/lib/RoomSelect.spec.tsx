// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BUILT_IN_ROOM, type RequestState, type Room } from '@maple/ts/domain';

const hook = vi.hoisted(() => ({ state: { status: 'loading' } as unknown }));
vi.mock('@maple/react/data/room-schedule', () => ({
  useRooms: () => ({ roomsState: hook.state }),
}));

import { RoomSelect } from './RoomSelect';
import { RoomName } from './useRoomName';

const barn: Room = { ...BUILT_IN_ROOM, id: 'r-1', name: 'Barn' };
const attic: Room = { ...BUILT_IN_ROOM, id: 'r-2', name: 'Attic', active: false };
const show = (state: RequestState<Room[]>) => {
  hook.state = state;
};
const open = () => fireEvent.mouseDown(screen.getByRole('combobox'));
const options = () => screen.getAllByRole('option').map((o) => o.textContent);

afterEach(cleanup);
beforeEach(() => show({ status: 'success', data: [BUILT_IN_ROOM, barn, attic] }));

describe('RoomSelect', () => {
  it('offers the rooms in use and reports the one picked', () => {
    const onChange = vi.fn();
    render(<RoomSelect value="spruce" onChange={onChange} />);
    open();
    expect(options()).toEqual(['Spruce Room', 'Barn']);
    fireEvent.click(screen.getByRole('option', { name: 'Barn' }));
    expect(onChange).toHaveBeenCalledWith('r-1');
  });

  it('keeps a retired room that is already chosen', () => {
    render(<RoomSelect value="r-2" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox').textContent).toBe('Attic (retired)');
  });

  it('offers no room where that is allowed', () => {
    const onChange = vi.fn();
    render(<RoomSelect value="spruce" onChange={onChange} noneLabel="No room" />);
    open();
    fireEvent.click(screen.getByRole('option', { name: 'No room' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('shows free text saved before rooms were a list', () => {
    render(<RoomSelect value="Upstairs" onChange={vi.fn()} noneLabel="None" />);
    expect(screen.getByRole('combobox').textContent).toBe('Upstairs');
  });

  it('keeps the choice while rooms load, and says when they fail', () => {
    show({ status: 'loading' });
    const { rerender } = render(<RoomSelect value="spruce" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox').textContent).toBe('Spruce Room');
    open();
    expect(options()).toEqual(['Spruce Room', 'Loading rooms…']);
    show({ status: 'error', error: 'offline' });
    rerender(<RoomSelect value="spruce" onChange={vi.fn()} helperText="Pick one" />);
    expect(screen.getByText("Couldn't load the other rooms.")).toBeTruthy();
  });
});

it('RoomName shows the stored name', () => {
  render(<RoomName room="r-1" />);
  expect(screen.getByText('Barn')).toBeTruthy();
});
