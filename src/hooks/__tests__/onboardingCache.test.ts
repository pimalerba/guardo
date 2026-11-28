import { QueryClient } from '@tanstack/react-query';
import { markOnboardingCompletedInCache } from '@/hooks/onboardingCache';
import { queryKeys } from '@/hooks/queryKeys';

describe('Conclusão do onboarding', () => {
  it('troca o cache de false para true na hora, sem esperar refetch', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 30_000 } },
    });
    // Banco novo: Home leu "não concluído".
    queryClient.setQueryData(queryKeys.onboarding, false);

    markOnboardingCompletedInCache(queryClient);

    // A Home, ao reaparecer, lê true e não redireciona de volta.
    expect(queryClient.getQueryData(queryKeys.onboarding)).toBe(true);
    expect(queryClient.getQueryState(queryKeys.onboarding)?.isInvalidated).toBe(
      false
    );
  });
});
