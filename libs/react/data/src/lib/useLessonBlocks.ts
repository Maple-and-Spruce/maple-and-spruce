'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  LessonBlock,
  CreateLessonBlockInput,
  UpdateLessonBlockInput,
} from '@maple/ts/domain';
import type {
  GetLessonBlocksRequest,
  GetLessonBlocksResponse,
  CreateLessonBlockRequest,
  CreateLessonBlockResponse,
  UpdateLessonBlockRequest,
  UpdateLessonBlockResponse,
  DeleteLessonBlockRequest,
  DeleteLessonBlockResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { LESSON_BLOCKS_KEY } from './lesson-keys';
import { useRequestState } from './use-request-state';

/** Coerce ISO timestamps from the callable back to Date. */
function hydrateBlock(block: LessonBlock): LessonBlock {
  return {
    ...block,
    createdAt: new Date(block.createdAt),
    updatedAt: new Date(block.updatedAt),
  };
}

/** Weekday-then-start ordering for stable listing. */
function byWeekdayThenStart(a: LessonBlock, b: LessonBlock): number {
  return a.dayOfWeek - b.dayOfWeek || a.startMinutes - b.startMinutes;
}

const sortByDay = (blocks: LessonBlock[]): LessonBlock[] =>
  [...blocks].sort(byWeekdayThenStart);

export interface UseLessonBlocksOptions {
  /** Scope the fetch to one teacher; omit for all blocks. */
  teacherId?: string;
}

/**
 * Lesson blocks and the calls that change them (legacy #686/#689). Blocks are
 * the weekly constraint windows lessons must fall inside. Create/update/delete
 * are admin-only server-side; this hook just calls the callables.
 */
export function useLessonBlocks({ teacherId }: UseLessonBlocksOptions = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...LESSON_BLOCKS_KEY, { teacherId }],
    queryFn: async () =>
      (
        await callRoute<GetLessonBlocksRequest, GetLessonBlocksResponse>(
          'lessons', 'getLessonBlocks', { teacherId }
        )
      ).blocks.map(hydrateBlock),
    select: sortByDay,
    // Booking a lesson outside every block can add one on the server.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const list = cachedList<LessonBlock>(
      queryClient,
      [...LESSON_BLOCKS_KEY, { teacherId }],
      LESSON_BLOCKS_KEY
    );
    return {
      createLessonBlock: async (input: CreateLessonBlockInput): Promise<LessonBlock> => {
        const result = await callRoute<CreateLessonBlockRequest, CreateLessonBlockResponse>(
          'lessons', 'createLessonBlock', input
        );
        const block = hydrateBlock(result.block);
        list.add(block);
        return block;
      },
      updateLessonBlock: async (input: UpdateLessonBlockInput): Promise<LessonBlock> => {
        const result = await callRoute<UpdateLessonBlockRequest, UpdateLessonBlockResponse>(
          'lessons', 'updateLessonBlock', input
        );
        const block = hydrateBlock(result.block);
        list.replace(block);
        return block;
      },
      deleteLessonBlock: async (id: string): Promise<void> => {
        await callRoute<DeleteLessonBlockRequest, DeleteLessonBlockResponse>(
          'lessons', 'deleteLessonBlock', { id }
        );
        list.remove(id);
      },
    };
  }, [queryClient, teacherId]);

  return {
    lessonBlocksState: useRequestState(query, 'Failed to fetch lesson blocks'),
    ...writes,
  };
}
