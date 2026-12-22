'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Artist,
  CreateArtistInput,
  UpdateArtistInput,
} from '@maple/ts/domain';
import type {
  GetArtistsRequest,
  GetArtistsResponse,
  CreateArtistRequest,
  CreateArtistResponse,
  UpdateArtistRequest,
  UpdateArtistResponse,
  DeleteArtistRequest,
  DeleteArtistResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const ARTISTS_KEY = ['artists'];

/** Sorted here, not by whoever wrote last, so rows do not jump when a refresh lands. */
const sortByName = (artists: Artist[]): Artist[] =>
  [...artists].sort((a, b) => a.name.localeCompare(b.name));

/**
 * Artists and their create, update and delete calls.
 *
 * The list is shared: every component using this hook reads one cached copy,
 * and a write shows up in all of them.
 */
export function useArtists() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ARTISTS_KEY,
    queryFn: async () =>
      (await callRoute<GetArtistsRequest, GetArtistsResponse>('artists', 'getArtists', {}))
        .artists,
    select: sortByName,
  });

  /** Shows a saved change at once, then reloads so the list matches the server. */
  const applyWrite = (change: (artists: Artist[]) => Artist[]) => {
    queryClient.setQueryData<Artist[]>(ARTISTS_KEY, (artists) => artists && change(artists));
    void queryClient.invalidateQueries({ queryKey: ARTISTS_KEY });
  };

  const { mutateAsync: createArtist } = useMutation({
    mutationFn: async (input: CreateArtistInput) =>
      (await callRoute<CreateArtistRequest, CreateArtistResponse>('artists', 'createArtist', input))
        .artist,
    onSuccess: (created) => applyWrite((artists) => [...artists, created]),
  });

  const { mutateAsync: updateArtist } = useMutation({
    mutationFn: async (input: UpdateArtistInput) =>
      (await callRoute<UpdateArtistRequest, UpdateArtistResponse>('artists', 'updateArtist', input))
        .artist,
    onSuccess: (updated) =>
      applyWrite((artists) =>
        artists.map((a) => (a.id === updated.id ? updated : a))
      ),
  });

  const { mutateAsync: deleteArtist } = useMutation({
    mutationFn: async (id: string): Promise<void> => {
      await callRoute<DeleteArtistRequest, DeleteArtistResponse>('artists', 'deleteArtist', { id });
    },
    onSuccess: (_result, id) =>
      applyWrite((artists) => artists.filter((a) => a.id !== id)),
  });

  return {
    artistsState: useRequestState(query, 'Failed to fetch artists'),
    createArtist,
    updateArtist,
    deleteArtist,
  };
}
