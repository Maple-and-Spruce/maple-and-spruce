// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

type User = { uid: string } | null;
const auth = vi.hoisted(() => ({
  currentUser: null as { uid: string } | null,
  listeners: new Set<(user: { uid: string } | null) => void>(),
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, listener: (user: User) => void) => {
    auth.listeners.add(listener);
    return () => auth.listeners.delete(listener);
  },
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({ getMapleAuth: () => auth }));

import { DataProvider } from './DataProvider';

const load = vi.fn(async () => `loaded by ${auth.currentUser?.uid}`);
let cached: () => unknown;

function Screen() {
  const client = useQueryClient();
  cached = () => client.getQueryData(['thing']);
  const { data } = useQuery({ queryKey: ['thing'], queryFn: load });
  return <p>{data ?? 'loading'}</p>;
}

const signIn = (user: User) =>
  act(async () => {
    auth.currentUser = user;
    [...auth.listeners].forEach((listener) => listener(user));
  });

describe('DataProvider', () => {
  beforeEach(() => {
    load.mockClear();
    auth.listeners.clear();
    auth.currentUser = { uid: 'user-a' };
  });

  it('keeps the cache when the same user is reported again', async () => {
    render(<DataProvider><Screen /></DataProvider>);
    await screen.findByText('loaded by user-a');
    await signIn({ uid: 'user-a' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never shows one user data another user loaded', async () => {
    render(<DataProvider><Screen /></DataProvider>);
    await screen.findByText('loaded by user-a');
    await signIn({ uid: 'user-b' });
    expect(screen.queryByText('loaded by user-a')).toBeNull();
    await screen.findByText('loaded by user-b');
  });

  it('empties the cache on sign-out without sending a request', async () => {
    render(<DataProvider><Screen /></DataProvider>);
    await screen.findByText('loaded by user-a');
    await signIn(null);
    expect(cached()).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
