import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BackupRepository } from '@/repositories';
import { GuardoBackupPayload } from '@/types';
import { markOnboardingCompletedInCache } from './onboardingCache';
import { queryKeys } from './queryKeys';

export function useOnboardingStatus() {
  return useQuery({
    queryKey: queryKeys.onboarding,
    queryFn: () => BackupRepository.isOnboardingCompleted(),
  });
}

export function useCompleteOnboarding() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => BackupRepository.completeOnboarding(),
    onSuccess: () => {
      markOnboardingCompletedInCache(queryClient);
    },
  });
}

export function useExportBackup() {
  return useMutation({
    mutationFn: () => BackupRepository.exportBackupData(),
  });
}

export function useImportBackup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: GuardoBackupPayload) =>
      BackupRepository.importBackupData(payload),
    onSuccess: () => {
      // Todos os dados mudaram (inclusive cartões e faturas): atualiza também as
      // telas que estão abertas por baixo (Home, Transações, Cartões, fatura...).
      return queryClient.invalidateQueries({ refetchType: 'all' });
    },
  });
}

export function useClearAllData() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => BackupRepository.clearAllData(),
    onSuccess: () => {
      return queryClient.invalidateQueries({ refetchType: 'all' });
    },
  });
}
