/**
 * Cálculos puros da fatura do cartão de crédito (sem banco e sem `Date` com fuso).
 *
 * Uma fatura é identificada por (cartão, mês de referência AAAA-MM), que é o mês
 * em que ela fecha. Ela não tem tabela própria: é calculada a partir das compras
 * (pela data, usando `getInvoiceMonth`) e dos pagamentos (`card_payments`).
 */
import {
  addMonthsToYearMonth,
  getDaysInMonth,
  getEffectiveClosingDay,
  getInvoiceMonth,
} from './invoice';

export type InvoiceStatus = 'empty' | 'open' | 'closed' | 'paid';

export interface InvoiceCardRules {
  closing_day: number;
  due_day: number;
}

export interface PurchaseLike {
  date: string; // AAAA-MM-DD
  amount_cents: number;
}

export interface PaymentLike {
  invoice_month: string; // AAAA-MM
  amount_cents: number;
}

export interface InvoiceTotals {
  totalCents: number;
  paidCents: number;
  toPayCents: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function splitYearMonth(yearMonth: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    throw new Error(`Mês inválido: "${yearMonth}". Use AAAA-MM.`);
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

/** Soma dias a uma data AAAA-MM-DD, sem depender do fuso horário. */
export function addDaysToYmd(ymd: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) {
    throw new Error(`Data inválida: "${ymd}". Use AAAA-MM-DD.`);
  }
  const moved = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days)
  );
  return `${String(moved.getUTCFullYear()).padStart(4, '0')}-${pad2(
    moved.getUTCMonth() + 1
  )}-${pad2(moved.getUTCDate())}`;
}

/** Data em que a fatura do mês de referência fecha (dia inexistente usa o último dia do mês). */
export function getClosingDate(
  card: Pick<InvoiceCardRules, 'closing_day'>,
  invoiceMonth: string
): string {
  const { year, month } = splitYearMonth(invoiceMonth);
  return `${invoiceMonth}-${pad2(
    getEffectiveClosingDay(year, month, card.closing_day)
  )}`;
}

/**
 * Data de vencimento da fatura. Se o dia de vencimento é maior que o de fechamento,
 * vence no mesmo mês em que fecha; caso contrário, no mês seguinte. Dia inexistente
 * no mês usa o último dia do mês.
 */
export function getDueDate(card: InvoiceCardRules, invoiceMonth: string): string {
  const dueMonth =
    card.due_day > card.closing_day
      ? invoiceMonth
      : addMonthsToYearMonth(invoiceMonth, 1);
  const { year, month } = splitYearMonth(dueMonth);
  return `${dueMonth}-${pad2(Math.min(card.due_day, getDaysInMonth(year, month)))}`;
}

/** Totais de uma fatura: compras que entram nela, o já pago e o saldo a pagar. */
export function computeInvoiceTotals(
  card: Pick<InvoiceCardRules, 'closing_day'>,
  purchases: PurchaseLike[],
  payments: PaymentLike[],
  invoiceMonth: string
): InvoiceTotals {
  let totalCents = 0;
  for (const p of purchases) {
    if (getInvoiceMonth(card, p.date) === invoiceMonth) {
      totalCents += p.amount_cents;
    }
  }
  let paidCents = 0;
  for (const pay of payments) {
    if (pay.invoice_month === invoiceMonth) paidCents += pay.amount_cents;
  }
  return {
    totalCents,
    paidCents,
    toPayCents: Math.max(0, totalCents - paidCents),
  };
}

/**
 * Estado da fatura:
 * - sem compras: `empty`;
 * - nada a pagar: `paid`;
 * - antes da data de fechamento: `open`;
 * - no dia do fechamento ou depois, com valor a pagar: `closed`.
 */
export function getInvoiceStatus(
  totals: InvoiceTotals,
  closingDate: string,
  today: string
): InvoiceStatus {
  if (totals.totalCents === 0) return 'empty';
  if (totals.toPayCents === 0) return 'paid';
  return today < closingDate ? 'open' : 'closed';
}

/** Totais de todas as faturas do cartão, por mês de referência. */
export function computeAllInvoiceTotals(
  card: Pick<InvoiceCardRules, 'closing_day'>,
  purchases: PurchaseLike[],
  payments: PaymentLike[]
): Map<string, InvoiceTotals> {
  const months = new Set<string>();
  for (const p of purchases) months.add(getInvoiceMonth(card, p.date));
  for (const pay of payments) months.add(pay.invoice_month);

  const result = new Map<string, InvoiceTotals>();
  for (const month of months) {
    result.set(month, computeInvoiceTotals(card, purchases, payments, month));
  }
  return result;
}

/** Tudo o que está em aberto no cartão: soma do a pagar de todas as faturas, inclusive futuras. */
export function computeOpenCents(totals: Map<string, InvoiceTotals>): number {
  let open = 0;
  for (const t of totals.values()) open += t.toPayCents;
  return open;
}

/** Limite disponível = limite menos o que está em aberto (pode ficar negativo). */
export function computeAvailableLimit(limitCents: number, openCents: number): number {
  return limitCents - openCents;
}

/** Percentual do limite em uso (0 a 100 ou mais). */
export function computeLimitUsagePercent(limitCents: number, openCents: number): number {
  if (limitCents <= 0) return 0;
  return Math.max(0, (openCents / limitCents) * 100);
}

/**
 * Fatura a destacar na lista de cartões: a mais antiga já fechada com valor a
 * pagar (a que exige atenção); se não houver, a fatura em que uma compra de hoje entraria.
 */
export function pickFocusInvoiceMonth(
  card: InvoiceCardRules,
  totals: Map<string, InvoiceTotals>,
  today: string
): string {
  const overdueOrClosed = [...totals.entries()]
    .filter(
      ([month, t]) => t.toPayCents > 0 && getClosingDate(card, month) <= today
    )
    .map(([month]) => month)
    .sort();
  return overdueOrClosed[0] ?? getInvoiceMonth(card, today);
}

export interface UpcomingInvoice {
  invoiceMonth: string;
  dueDate: string;
  toPayCents: number;
}

/** Faturas com valor a pagar que vencem entre hoje e hoje + `days` dias (inclusive). */
export function listInvoicesDueWithin(
  card: InvoiceCardRules,
  totals: Map<string, InvoiceTotals>,
  today: string,
  days: number
): UpcomingInvoice[] {
  const limit = addDaysToYmd(today, days);
  const items: UpcomingInvoice[] = [];
  for (const [month, t] of totals.entries()) {
    if (t.toPayCents <= 0) continue;
    const dueDate = getDueDate(card, month);
    if (dueDate >= today && dueDate <= limit) {
      items.push({ invoiceMonth: month, dueDate, toPayCents: t.toPayCents });
    }
  }
  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export interface UpcomingOrOverdueInvoice extends UpcomingInvoice {
  /** Já venceu e continua com valor a pagar. */
  overdue: boolean;
}

/**
 * Faturas com valor a pagar que vencem até hoje + `days` dias, incluindo as que já
 * venceram e não foram pagas (marcadas como vencidas). Some quando for paga.
 */
export function listInvoicesDueOrOverdue(
  card: InvoiceCardRules,
  totals: Map<string, InvoiceTotals>,
  today: string,
  days: number
): UpcomingOrOverdueInvoice[] {
  const limit = addDaysToYmd(today, days);
  const items: UpcomingOrOverdueInvoice[] = [];
  for (const [month, t] of totals.entries()) {
    if (t.toPayCents <= 0) continue;
    const dueDate = getDueDate(card, month);
    if (dueDate <= limit) {
      items.push({
        invoiceMonth: month,
        dueDate,
        toPayCents: t.toPayCents,
        overdue: dueDate < today,
      });
    }
  }
  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export interface LimitCheck {
  /** Limite disponível antes da compra (pode ser negativo). */
  availableCents: number;
  /** Quanto a compra passa do limite disponível (0 se couber). */
  overByCents: number;
  exceeds: boolean;
}

/** Confere se uma compra cabe no limite disponível do cartão (só avisa, nunca bloqueia). */
export function checkCardLimit(
  limitCents: number,
  openCents: number,
  purchaseCents: number
): LimitCheck {
  const availableCents = computeAvailableLimit(limitCents, openCents);
  const overByCents = Math.max(0, purchaseCents - Math.max(0, availableCents));
  return {
    availableCents,
    overByCents,
    exceeds: purchaseCents > 0 && purchaseCents > availableCents,
  };
}

export interface InstallmentPurchaseLike extends PurchaseLike {
  installment_group_id?: string | null;
}

/**
 * Valor comprometido em parcelas futuras: parcelas com data depois de hoje que
 * estão em faturas ainda não pagas por completo.
 */
export function computeCommittedInstallments(
  card: Pick<InvoiceCardRules, 'closing_day'>,
  purchases: InstallmentPurchaseLike[],
  payments: PaymentLike[],
  today: string
): number {
  const totals = computeAllInvoiceTotals(card, purchases, payments);
  let committed = 0;
  for (const p of purchases) {
    if (!p.installment_group_id || p.date <= today) continue;
    const t = totals.get(getInvoiceMonth(card, p.date));
    if (t && t.toPayCents > 0) committed += p.amount_cents;
  }
  return committed;
}

/** Meses de fatura (AAAA-MM) totalmente pagos: têm compras e nada a pagar. */
export function listFullyPaidInvoiceMonths(
  totals: Map<string, InvoiceTotals>
): Set<string> {
  const paid = new Set<string>();
  for (const [month, t] of totals.entries()) {
    if (t.totalCents > 0 && t.toPayCents === 0) paid.add(month);
  }
  return paid;
}

/** Texto curto do estado da fatura. */
export function getInvoiceStatusLabel(status: InvoiceStatus): string {
  switch (status) {
    case 'open':
      return 'Aberta';
    case 'closed':
      return 'Fechada';
    case 'paid':
      return 'Paga';
    default:
      return 'Sem compras';
  }
}
