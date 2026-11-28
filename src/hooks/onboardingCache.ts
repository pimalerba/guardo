import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './queryKeys';

/**
 * Atualiza imediatamente o cache de "onboarding concluído".
 * Evita que a Home, ainda montada sob o onboarding, leia o valor antigo (false)
 * e redirecione de volta para a introdução antes do refetch terminar.
 */
export function markOnboardingCompletedInCache(queryClient: QueryClient) {
  queryClient.setQueryData<boolean>(queryKeys.onboarding, true);
}
