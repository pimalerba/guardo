import { create } from 'zustand';
import { getCurrentMonthISO } from '@/utils/date';
import { TransactionType } from '@/types';

export type FilterTransactionType = 'all' | TransactionType;

interface UIStoreState {
  selectedMonth: string; // yyyy-MM
  filterType: FilterTransactionType;
  filterCategoryId: string | null;
  searchQuery: string;
  /** Faixa de valor em centavos (0 = sem limite). */
  filterMinCents: number;
  filterMaxCents: number;
  /** Período da busca (AAAA-MM-DD). Com algum preenchido, vale no lugar do mês. */
  filterStartDate: string | null;
  filterEndDate: string | null;
  setSelectedMonth: (month: string) => void;
  setFilterType: (type: FilterTransactionType) => void;
  setFilterCategoryId: (categoryId: string | null) => void;
  setSearchQuery: (query: string) => void;
  setFilterMinCents: (cents: number) => void;
  setFilterMaxCents: (cents: number) => void;
  setFilterStartDate: (date: string | null) => void;
  setFilterEndDate: (date: string | null) => void;
  /** Limpa só valor e período (a busca por texto, o tipo e a categoria ficam). */
  clearAdvancedFilters: () => void;
  resetTransactionFilters: () => void;
}

export const useUIStore = create<UIStoreState>((set) => ({
  selectedMonth: getCurrentMonthISO(),
  filterType: 'all',
  filterCategoryId: null,
  searchQuery: '',
  filterMinCents: 0,
  filterMaxCents: 0,
  filterStartDate: null,
  filterEndDate: null,
  setSelectedMonth: (selectedMonth) => set({ selectedMonth }),
  setFilterType: (filterType) => set({ filterType, filterCategoryId: null }),
  setFilterCategoryId: (filterCategoryId) => set({ filterCategoryId }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFilterMinCents: (filterMinCents) => set({ filterMinCents }),
  setFilterMaxCents: (filterMaxCents) => set({ filterMaxCents }),
  setFilterStartDate: (filterStartDate) => set({ filterStartDate }),
  setFilterEndDate: (filterEndDate) => set({ filterEndDate }),
  clearAdvancedFilters: () =>
    set({
      filterMinCents: 0,
      filterMaxCents: 0,
      filterStartDate: null,
      filterEndDate: null,
    }),
  resetTransactionFilters: () =>
    set({
      filterType: 'all',
      filterCategoryId: null,
      searchQuery: '',
      filterMinCents: 0,
      filterMaxCents: 0,
      filterStartDate: null,
      filterEndDate: null,
    }),
}));
