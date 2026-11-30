/**
 * Monta a lista do card "Próximas Contas" da Home: faturas de cartão (a vencer ou
 * vencidas e ainda não pagas) e as próximas ocorrências de regras recorrentes que
 * ainda não foram geradas. Função pura, testada à parte.
 */
import { RecurringRuleWithCategory, TransactionType, UpcomingCardInvoice } from '@/types';
import { formatDateShortPtBR } from './date';
import { formatInvoiceMonthLabel, getInvoiceMonth } from './invoice';
import { computeOccurrences, formatYMD, parseYMD } from './recurring';

export const UPCOMING_WINDOW_DAYS = 30;
export const UPCOMING_MAX_ITEMS = 5;

export interface UpcomingBillItem {
  key: string;
  kind: 'invoice' | 'rule';
  date: string;
  type: TransactionType;
  amount_cents: number;
  title: string;
  /** Primeira linha de apoio (categoria e data, ou fatura e vencimento). */
  subtitle: string;
  /** Segunda linha de apoio, só nas ocorrências no cartão. */
  note: string | null;
  icon: string;
  color: string;
  /** Mostra o ícone de cartão em vez do ícone da categoria. */
  isCard: boolean;
  /** Fatura vencida e ainda com valor a pagar (marca "Vencida"). */
  overdue: boolean;
  /**
   * Só ocorrências da conta e receitas contam como previsão de caixa. Fatura e
   * ocorrência no cartão não contam como saída de caixa aqui: a fatura sai da conta
   * quando é paga, e a ocorrência só entra na fatura depois de gerada.
   */
  cashOutflow: boolean;
  invoice?: { cardId: string; invoiceMonth: string };
  ruleId?: string;
}

export function addDaysToToday(today: string, days: number): string {
  const { year, month, day } = parseYMD(today);
  const d = new Date(year, month - 1, day + days, 12, 0, 0);
  return formatYMD(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export interface BuildUpcomingInput {
  today: string;
  invoices: UpcomingCardInvoice[];
  rules: RecurringRuleWithCategory[];
  windowDays?: number;
  maxItems?: number;
}

export function buildUpcomingBills(input: BuildUpcomingInput): UpcomingBillItem[] {
  const { today, invoices, rules } = input;
  const windowEnd = addDaysToToday(today, input.windowDays ?? UPCOMING_WINDOW_DAYS);
  const items: UpcomingBillItem[] = [];

  for (const inv of invoices) {
    const label = formatInvoiceMonthLabel(inv.invoice_month);
    items.push({
      key: `invoice_${inv.card_id}_${inv.invoice_month}`,
      kind: 'invoice',
      date: inv.due_date,
      type: 'expense',
      amount_cents: inv.to_pay_cents,
      title: `Fatura ${inv.card_name}`,
      subtitle: `Fatura de ${label} • ${inv.overdue ? 'venceu em' : 'vence'} ${formatDateShortPtBR(inv.due_date)}`,
      note: null,
      icon: 'CreditCard',
      color: '#7A5CE0',
      isCard: true,
      overdue: inv.overdue,
      cashOutflow: false,
      invoice: { cardId: inv.card_id, invoiceMonth: inv.invoice_month },
    });
  }

  for (const rule of rules) {
    if (rule.is_active !== 1) continue;
    const onCard = Boolean(rule.card_id);
    // Cartão arquivado: a regra está pausada e não aparece
    if (onCard && rule.card_archived === 1) continue;

    const dates = computeOccurrences(rule, today, windowEnd).filter(
      // O que já foi gerado é uma transação de verdade (ou está dentro da fatura):
      // não aparece de novo como ocorrência calculada.
      (d) => !rule.last_occurrence_date || d > rule.last_occurrence_date
    );

    for (const d of dates) {
      let note: string | null = null;
      if (onCard) {
        const cardName = rule.card_name ?? 'cartão';
        const invoiceLabel =
          rule.card_closing_day != null
            ? formatInvoiceMonthLabel(getInvoiceMonth({ closing_day: rule.card_closing_day }, d))
            : null;
        note = invoiceLabel
          ? `No cartão ${cardName} · entra na fatura de ${invoiceLabel}`
          : `No cartão ${cardName}`;
      }
      items.push({
        key: `rule_${rule.id}_${d}`,
        kind: 'rule',
        date: d,
        type: rule.type,
        amount_cents: rule.amount_cents,
        title: rule.description || rule.category_name,
        subtitle: `${rule.category_name} • ${formatDateShortPtBR(d)}`,
        note,
        icon: rule.category_icon,
        color: rule.category_color,
        isCard: onCard,
        overdue: false,
        cashOutflow: !onCard && rule.type === 'expense',
        ruleId: rule.id,
      });
    }
  }

  items.sort((a, b) => a.date.localeCompare(b.date));
  return items.slice(0, input.maxItems ?? UPCOMING_MAX_ITEMS);
}
