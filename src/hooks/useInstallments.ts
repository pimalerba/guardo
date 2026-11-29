import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CreateInstallmentsInput,
  DeleteInstallmentsInput,
  InstallmentRepository,
  UpdateInstallmentGroupInput,
} from '@/repositories';
import { invalidateCardDerived } from './useCardInvoices';
import { queryKeys } from './queryKeys';

function invalidateAfterInstallmentChange(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all });
  queryClient.invalidateQueries({ queryKey: queryKeys.budgets.all });
  queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
  queryClient.invalidateQueries({ queryKey: ['cards', 'installmentGroup'] });
  invalidateCardDerived(queryClient);
}

export function useInstallmentGroup(groupId?: string | null) {
  return useQuery({
    queryKey: queryKeys.cards.installmentGroup(groupId ?? ''),
    queryFn: () => InstallmentRepository.getGroup(groupId!),
    enabled: Boolean(groupId),
  });
}

export function useCreateInstallments() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInstallmentsInput) => InstallmentRepository.createGroup(input),
    onSuccess: () => invalidateAfterInstallmentChange(queryClient),
  });
}

export function useUpdateInstallmentGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateInstallmentGroupInput) => InstallmentRepository.updateGroup(input),
    onSuccess: () => invalidateAfterInstallmentChange(queryClient),
  });
}

export function useDeleteInstallments() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DeleteInstallmentsInput) => InstallmentRepository.deleteGroup(input),
    onSuccess: () => invalidateAfterInstallmentChange(queryClient),
  });
}
