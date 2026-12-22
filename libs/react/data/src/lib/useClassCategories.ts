'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassCategory,
  CreateClassCategoryInput,
  UpdateClassCategoryInput,
} from '@maple/ts/domain';
import type {
  GetClassCategoriesRequest,
  GetClassCategoriesResponse,
  CreateClassCategoryRequest,
  CreateClassCategoryResponse,
  UpdateClassCategoryRequest,
  UpdateClassCategoryResponse,
  DeleteClassCategoryRequest,
  DeleteClassCategoryResponse,
  ReorderClassCategoriesRequest,
  ReorderClassCategoriesResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callFunction } from './call-route';
import { useRequestState } from './use-request-state';

const CLASS_CATEGORIES_KEY = ['classCategories'];

const sortByOrder = (categories: ClassCategory[]): ClassCategory[] =>
  [...categories].sort((a, b) => a.order - b.order);

/**
 * Class categories in their set order, and the calls that change them. They
 * organize classes and decide which agreements attach to a registration.
 */
export function useClassCategories() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: CLASS_CATEGORIES_KEY,
    queryFn: async () =>
      (
        await callFunction<GetClassCategoriesRequest, GetClassCategoriesResponse>(
          'getClassCategories', {}
        )
      ).categories,
    select: sortByOrder,
  });

  const writes = useMemo(() => {
    const list = cachedList<ClassCategory>(queryClient, CLASS_CATEGORIES_KEY);
    return {
      createClassCategory: async (input: CreateClassCategoryInput): Promise<ClassCategory> => {
        const { category } = await callFunction<
          CreateClassCategoryRequest,
          CreateClassCategoryResponse
        >('createClassCategory', input);
        list.add(category);
        return category;
      },
      updateClassCategory: async (input: UpdateClassCategoryInput): Promise<ClassCategory> => {
        const { category } = await callFunction<
          UpdateClassCategoryRequest,
          UpdateClassCategoryResponse
        >('updateClassCategory', input);
        list.replace(category);
        return category;
      },
      deleteClassCategory: async (id: string): Promise<void> => {
        await callFunction<DeleteClassCategoryRequest, DeleteClassCategoryResponse>(
          'deleteClassCategory', { id }
        );
        list.remove(id);
      },
      reorderClassCategories: async (categoryIds: string[]): Promise<ClassCategory[]> => {
        const { categories } = await callFunction<
          ReorderClassCategoriesRequest,
          ReorderClassCategoriesResponse
        >('reorderClassCategories', { categoryIds });
        list.replaceAll(categories);
        return categories;
      },
    };
  }, [queryClient]);

  return {
    categoriesState: useRequestState(query, 'Failed to fetch class categories'),
    ...writes,
  };
}
