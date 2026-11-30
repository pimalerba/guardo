import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  CardRepository,
  CreateCardInput,
  RecurringRepository,
  UpdateCardInput,
} from '@/repositories';
import { CreditCard } from '@/types';
import { CardsList, removeCardFromList, upsertCardInList } from '@/utils/cards';
import { getTodayISO } from '@/utils/date';
import { invalidateCardDerived } from './useCardInvoices';
import { queryKeys } from './queryKeys';

/**
 * Atualiza o cache direto com o cartão devolvido pelo banco, sem esperar um novo
 * carregamento: a lista e a tela de edição já mostram o valor novo ao voltar.
 */
export function putCardInCache(queryClient: QueryClient, card: CreditCard) {
  queryClient.setQueryData<CardsList>(queryKeys.cards.list, (old) =>
    upsertCardInList(old, card)
  );
  queryClient.setQueryData<CreditCard | null>(queryKeys.cards.detail(card.id), card);
}

export function dropCardFromCache(queryClient: QueryClient, id: string) {
  queryClient.setQueryData<CardsList>(queryKeys.cards.list, (old) =>
    removeCardFromList(old, id)
  );
  queryClient.removeQueries({ queryKey: queryKeys.cards.detail(id), exact: true });
}

export function useCards() {
  return useQuery({
    queryKey: queryKeys.cards.list,
    queryFn: () => CardRepository.list(),
  });
}

export function useCardDetail(id?: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.cards.detail(id ?? ''),
    queryFn: () => (id ? CardRepository.getById(id) : Promise.resolve(null)),
    enabled: Boolean(id),
    initialData: () => {
      if (!id) return undefined;
      const list = queryClient.getQueryData<CardsList>(queryKeys.cards.list);
      return (
        list?.active.find((c) => c.id === id) ??
        list?.archived.find((c) => c.id === id) ??
        undefined
      );
    },
  });
}

export function useCreateCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCardInput) => CardRepository.create(input),
    onSuccess: (card) => putCardInCache(queryClient, card),
  });
}

export function useUpdateCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateCardInput) => CardRepository.update(input),
    onSuccess: (card) => putCardInCache(queryClient, card),
  });
}

export function useArchiveCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => CardRepository.archive(id),
    onSuccess: (card) => {
      putCardInCache(queryClient, card);
      // As regras deste cartão passam a aparecer como pausadas.
      queryClient.invalidateQueries({ queryKey: queryKeys.recurring.all });
    },
  });
}

export function useUnarchiveCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const card = await CardRepository.unarchive(id);
      // As regras do cartão voltam a gerar: o atraso (até 24 por regra) entra agora.
      await RecurringRepository.generateDue(getTodayISO());
      return card;
    },
    onSuccess: (card) => {
      putCardInCache(queryClient, card);
      queryClient.invalidateQueries({ queryKey: queryKeys.recurring.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.budgets.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
      invalidateCardDerived(queryClient);
    },
  });
}

export function useDeleteCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => CardRepository.delete(id),
    onSuccess: (_, id) => dropCardFromCache(queryClient, id),
  });
}
