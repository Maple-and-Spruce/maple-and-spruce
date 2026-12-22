'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
import { cachedList } from './cached-list';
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

  const writes = useMemo(() => {
    const list = cachedList<Artist>(queryClient, ARTISTS_KEY);
    return {
      createArtist: async (input: CreateArtistInput): Promise<Artist> => {
        const { artist } = await callRoute<CreateArtistRequest, CreateArtistResponse>(
          'artists', 'createArtist', input
        );
        list.add(artist);
        return artist;
      },
      updateArtist: async (input: UpdateArtistInput): Promise<Artist> => {
        const { artist } = await callRoute<UpdateArtistRequest, UpdateArtistResponse>(
          'artists', 'updateArtist', input
        );
        list.replace(artist);
        return artist;
      },
      deleteArtist: async (id: string): Promise<void> => {
        await callRoute<DeleteArtistRequest, DeleteArtistResponse>('artists', 'deleteArtist', { id });
        list.remove(id);
      },
    };
  }, [queryClient]);

  return { artistsState: useRequestState(query, 'Failed to fetch artists'), ...writes };
}
