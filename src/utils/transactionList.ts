/**
 * Lista da aba Transações: junta transações e pagamentos de fatura por dia.
 *
 * Funções puras. O pagamento de fatura aparece como uma linha própria, mas não é
 * despesa: ele só entra no movimento da conta (total do dia e resumo).
 */
import { CardPaymentWithCard, TransactionType, TransactionWithCategory } from '@/types';
import { normalizeCardName } from './cards';
import { formatInvoiceMonthLabel } from './invoice';
import { normalizeAmountRange } from './search';

export type ListEntry =
  | { kind: 'transaction'; id: string; date: string; createdAt: string; tx: TransactionWithCategory }
  | { kind: 'payment'; id: string; date: string; createdAt: string; payment: CardPaymentWithCard };

export interface ListDaySection {
  date: string;
  /** Movimento da conta no dia: receitas - despesas da conta - pagamentos de fatura. */
  totalDayCents: number;
  /** Há alguma linha que mexe na conta (compra no cartão sozinha não mexe). */
  hasAccountMovement: boolean;
  data: ListEntry[];
}

export interface ListFilters {
  type: 'all' | TransactionType;
  categoryId: string | null;
  search: string;
  /** Faixa de valor em centavos (opcional), a mesma aplicada às transações. */
  minCents?: number;
  maxCents?: number;
}

/**
 * Pagamentos só aparecem em "Todos" e sem categoria escolhida: não são receita,
 * nem despesa, nem têm categoria.
 */
export function shouldShowCardPayments(
  filters: Pick<ListFilters, 'type' | 'categoryId'>
): boolean {
  return filters.type === 'all' && !filters.categoryId;
}

/** Texto em que a busca procura num pagamento (sem acentos e em minúsculas). */
export function getPaymentSearchText(payment: CardPaymentWithCard): string {
  return normalizeCardName(
    `pagamento de fatura ${payment.card_name} fatura de ${formatInvoiceMonthLabel(
      payment.invoice_month
    )}`
  );
}

/** A busca encontra o pagamento pelo nome do cartão e pelas palavras pagamento e fatura. */
export function matchesPaymentSearch(payment: CardPaymentWithCard, search: string): boolean {
  const query = normalizeCardName(search ?? '');
  if (query === '') return true;
  return getPaymentSearchText(payment).includes(query);
}

/** Pagamentos que a lista deve mostrar para os filtros atuais. */
export function filterCardPayments(
  payments: CardPaymentWithCard[],
  filters: ListFilters
): CardPaymentWithCard[] {
  if (!shouldShowCardPayments(filters)) return [];
  const { minCents, maxCents } = normalizeAmountRange(filters.minCents, filters.maxCents);
  return payments.filter(
    (p) =>
      matchesPaymentSearch(p, filters.search) &&
      (minCents === undefined || p.amount_cents >= minCents) &&
      (maxCents === undefined || p.amount_cents <= maxCents)
  );
}

/** Movimento da conta de uma linha: receita soma, despesa da conta e pagamento subtraem; cartão não conta. */
export function getEntryAccountDelta(entry: ListEntry): number {
  if (entry.kind === 'payment') return -entry.payment.amount_cents;
  if (entry.tx.card_id) return 0;
  return entry.tx.type === 'income' ? entry.tx.amount_cents : -entry.tx.amount_cents;
}

function entryAffectsAccount(entry: ListEntry): boolean {
  return entry.kind === 'payment' || !entry.tx.card_id;
}

/** Agrupa transações e pagamentos por dia (do mais recente ao mais antigo). */
export function buildDaySections(
  transactions: TransactionWithCategory[],
  payments: CardPaymentWithCard[]
): ListDaySection[] {
  const entries: ListEntry[] = [
    ...transactions.map(
      (tx): ListEntry => ({
        kind: 'transaction',
        id: tx.id,
        date: tx.date,
        createdAt: tx.created_at,
        tx,
      })
    ),
    ...payments.map(
      (payment): ListEntry => ({
        kind: 'payment',
        id: payment.id,
        date: payment.paid_date,
        createdAt: payment.created_at,
        payment,
      })
    ),
  ];

  const byDate = new Map<string, ListEntry[]>();
  for (const entry of entries) {
    const list = byDate.get(entry.date) ?? [];
    list.push(entry);
    byDate.set(entry.date, list);
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, list]) => {
      const data = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        date,
        totalDayCents: data.reduce((acc, e) => acc + getEntryAccountDelta(e), 0),
        hasAccountMovement: data.some(entryAffectsAccount),
        data,
      };
    });
}

export interface ListTotals {
  incomeCents: number;
  expenseCents: number;
  /** Parte das despesas que foi no cartão (ainda não saiu da conta). */
  cardCents: number;
  /** Faturas pagas no período listado. */
  paymentsCents: number;
  /** Movimento da conta: receitas - despesas da conta - faturas pagas. */
  netCents: number;
}

/** Totais do resumo lateral: pagamentos descontam da conta, mas não são despesa. */
export function computeListTotals(
  transactions: TransactionWithCategory[],
  payments: CardPaymentWithCard[]
): ListTotals {
  let incomeCents = 0;
  let expenseCents = 0;
  let cardCents = 0;
  for (const tx of transactions) {
    if (tx.type === 'income') {
      incomeCents += tx.amount_cents;
    } else {
      expenseCents += tx.amount_cents;
      if (tx.card_id) cardCents += tx.amount_cents;
    }
  }
  const paymentsCents = payments.reduce((acc, p) => acc + p.amount_cents, 0);
  return {
    incomeCents,
    expenseCents,
    cardCents,
    paymentsCents,
    netCents: incomeCents - (expenseCents - cardCents) - paymentsCents,
  };
}

/** Subtítulo da linha de pagamento, ex.: "PiBank • fatura de nov/2026". */
export function formatPaymentSubtitle(payment: CardPaymentWithCard): string {
  return `${payment.card_name} • fatura de ${formatInvoiceMonthLabel(payment.invoice_month)}`;
}
