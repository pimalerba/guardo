export const queryKeys = {
  categories: {
    all: ['categories'] as const,
    byType: (type?: string) => ['categories', type ?? 'all'] as const,
  },
  transactions: {
    all: ['transactions'] as const,
    list: (filters: Record<string, unknown>) => ['transactions', 'list', filters] as const,
    detail: (id: string) => ['transactions', 'detail', id] as const,
  },
  budgets: {
    all: ['budgets'] as const,
    byMonth: (month: string) => ['budgets', month] as const,
  },
  goals: {
    all: ['goals'] as const,
    detail: (id: string) => ['goals', 'detail', id] as const,
    contributions: (id: string) => ['goals', 'contributions', id] as const,
  },
  reports: {
    all: ['reports'] as const,
    summary: (month: string) => ['reports', 'summary', month] as const,
    availableBalance: ['reports', 'availableBalance'] as const,
    expensesByCategory: (month: string) =>
      ['reports', 'expensesByCategory', month] as const,
    cashflow: (endMonth: string) => ['reports', 'cashflow', endMonth] as const,
  },
  recurring: {
    all: ['recurring'] as const,
    list: ['recurring', 'list'] as const,
    detail: (id: string) => ['recurring', 'detail', id] as const,
  },
  cards: {
    all: ['cards'] as const,
    list: ['cards', 'list'] as const,
    detail: (id: string) => ['cards', 'detail', id] as const,
    overviews: ['cards', 'overviews'] as const,
    invoice: (cardId: string, month: string) =>
      ['cards', 'invoice', cardId, month] as const,
    upcoming: ['cards', 'upcoming'] as const,
    purchaseLock: (transactionId: string) =>
      ['cards', 'purchaseLock', transactionId] as const,
    openCents: (cardId: string) => ['cards', 'openCents', cardId] as const,
    payments: (month: string) => ['cards', 'payments', month] as const,
    paymentsRange: (startDate: string, endDate: string) =>
      ['cards', 'payments', 'range', startDate, endDate] as const,
    installmentGroup: (groupId: string) =>
      ['cards', 'installmentGroup', groupId] as const,
  },
  onboarding: ['onboarding'] as const,
};
