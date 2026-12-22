'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Category,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '@maple/ts/domain';
import type {
  GetCategoriesRequest,
  GetCategoriesResponse,
  CreateCategoryRequest,
  CreateCategoryResponse,
  UpdateCategoryRequest,
  UpdateCategoryResponse,
  DeleteCategoryRequest,
  DeleteCategoryResponse,
  ReorderCategoriesRequest,
  ReorderCategoriesResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const CATEGORIES_KEY = ['categories'];

const sortByOrder = (categories: Category[]): Category[] =>
  [...categories].sort((a, b) => a.order - b.order);

/** Product categories in their set order, and the calls that change them. */
export function useCategories() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: async () =>
      (
        await callRoute<GetCategoriesRequest, GetCategoriesResponse>(
          'products', 'getCategories', {}
        )
      ).categories,
    select: sortByOrder,
  });

  const writes = useMemo(() => {
    const list = cachedList<Category>(queryClient, CATEGORIES_KEY);
    return {
      createCategory: async (input: CreateCategoryInput): Promise<Category> => {
        const { category } = await callRoute<CreateCategoryRequest, CreateCategoryResponse>(
          'products', 'createCategory', input
        );
        list.add(category);
        return category;
      },
      updateCategory: async (input: UpdateCategoryInput): Promise<Category> => {
        const { category } = await callRoute<UpdateCategoryRequest, UpdateCategoryResponse>(
          'products', 'updateCategory', input
        );
        list.replace(category);
        return category;
      },
      deleteCategory: async (id: string): Promise<void> => {
        await callRoute<DeleteCategoryRequest, DeleteCategoryResponse>(
          'products', 'deleteCategory', { id }
        );
        list.remove(id);
      },
      /** Takes every category id in its new order; the server sets them all at once. */
      reorderCategories: async (categoryIds: string[]): Promise<Category[]> => {
        const { categories } = await callRoute<ReorderCategoriesRequest, ReorderCategoriesResponse>(
          'products', 'reorderCategories', { categoryIds }
        );
        list.replaceAll(categories);
        return categories;
      },
    };
  }, [queryClient]);

  return {
    categoriesState: useRequestState(query, 'Failed to fetch categories'),
    ...writes,
  };
}
