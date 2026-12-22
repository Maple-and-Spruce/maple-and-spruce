'use client';

/**
 * The cards already on file in Square, for linking one to a student (#81).
 *
 * Read once per student page. The ranking that turns these into suggestions is
 * `rankCardsForStudent` in the domain, so the same rules run here and on the
 * server that validates the choice.
 */
import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SquareCardOnFile, Student } from '@maple/ts/domain';
import type {
  GetSquareCardCandidatesRequest,
  GetSquareCardCandidatesResponse,
  UpdateStudentSquareCardRequest,
  UpdateStudentSquareCardResponse,
} from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const CARDS_KEY = ['squareCardCandidates'];

export interface SquareCardCandidates {
  cards: SquareCardOnFile[];
  linkedTo: Record<string, { id: string; name: string }>;
}

export function useSquareCardCandidates() {
  const queryClient = useQueryClient();
  const [isSaving, setIsSaving] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: CARDS_KEY,
    queryFn: async (): Promise<SquareCardCandidates> => {
      const { cards, linkedTo } = await callRoute<
        GetSquareCardCandidatesRequest,
        GetSquareCardCandidatesResponse
      >('lessonPayments', 'getSquareCardCandidates', {});
      return { cards: cards ?? [], linkedTo: linkedTo ?? {} };
    },
    // Cards are saved in the Square app.
    staleTime: 0,
  });

  /** Attach a card, or pass null to detach. Returns the updated student. */
  const setStudentCard = useCallback(
    async (
      studentId: string,
      squareCardId: string | null
    ): Promise<Student | undefined> => {
      setIsSaving(true);
      setLinkError(null);
      try {
        const { student } = await callRoute<
          UpdateStudentSquareCardRequest,
          UpdateStudentSquareCardResponse
        >('lessonPayments', 'updateStudentSquareCard', { studentId, squareCardId });
        // Refresh so "already linked to" is right for the next student.
        await queryClient.invalidateQueries({ queryKey: CARDS_KEY });
        return student;
      } catch (error) {
        setLinkError(
          errorMessageFor(error, 'Could not link that card')
        );
        return undefined;
      } finally {
        setIsSaving(false);
      }
    },
    [queryClient]
  );

  return {
    // Confirmed: linking the wrong family's card charges the wrong family.
    cardsState: useConfirmedRequestState(query, 'Could not read the cards on file in Square'),
    isSaving,
    linkError,
    setStudentCard,
  };
}
