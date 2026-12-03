/**
 * Lógica pura dos lembretes de contas (notificações locais agendadas no aparelho).
 * Sem React nem módulos nativos: tudo aqui é testável no Jest.
 *
 * O que é "uma conta a pagar" vem de `buildUpcomingBills`, a mesma montagem do card
 * "Próximas Contas" da Home. Aqui só se decide quando avisar e o que escrever.
 */
import { RecurringRuleWithCategory, UpcomingCardInvoice } from '@/types';
import { formatCentsToBRL } from './currency';
import { formatInvoiceMonthLabel } from './invoice';
import { parseYMD, formatYMD } from './recurring';
import { addDaysToToday, buildUpcomingBills, UpcomingBillItem } from './upcomingBills';

export type ReminderLeadDays = 0 | 1 | 3;

export const REMINDER_LEAD_OPTIONS: { value: ReminderLeadDays; label: string }[] = [
  { value: 0, label: 'No dia do vencimento' },
  { value: 1, label: '1 dia antes' },
  { value: 3, label: '3 dias antes' },
];

export interface ReminderPrefs {
  enabled: boolean;
  leadDays: ReminderLeadDays;
  /** Horário do aviso, HH:MM no fuso do aparelho. */
  time: string;
  /** O aviso aparece na tela bloqueada: por padrão o valor fica de fora. */
  showAmounts: boolean;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  enabled: false,
  leadDays: 1,
  time: '09:00',
  showAmounts: false,
};

/** Chave na área de configurações locais (kv-store). Nunca entra no backup. */
export const REMINDER_STORAGE_KEY = 'guardo_bill_reminders';

/** Só os avisos com este prefixo são do Guardô (e são cancelados ao reagendar). */
export const REMINDER_ID_PREFIX = 'guardo-bill:';

export const REMINDER_WINDOW_DAYS = 60;
/** O iOS guarda no máximo 64 avisos pendentes; ficamos abaixo disso. */
export const REMINDER_MAX_ITEMS = 50;

const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidReminderTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_REGEX.test(value);
}

export function formatReminderTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function parseReminderTime(time: string): { hour: number; minute: number } {
  const match = TIME_REGEX.exec(time) ?? TIME_REGEX.exec(DEFAULT_REMINDER_PREFS.time)!;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function isLeadDays(value: unknown): value is ReminderLeadDays {
  return value === 0 || value === 1 || value === 3;
}

export function parseReminderPrefs(raw: string | null | undefined): ReminderPrefs {
  if (!raw) return { ...DEFAULT_REMINDER_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof ReminderPrefs, unknown>>;
    return {
      enabled: parsed.enabled === true,
      leadDays: isLeadDays(parsed.leadDays) ? parsed.leadDays : DEFAULT_REMINDER_PREFS.leadDays,
      time: isValidReminderTime(parsed.time) ? parsed.time : DEFAULT_REMINDER_PREFS.time,
      showAmounts: parsed.showAmounts === true,
    };
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export function serializeReminderPrefs(prefs: ReminderPrefs): string {
  return JSON.stringify({
    enabled: prefs.enabled,
    leadDays: prefs.leadDays,
    time: prefs.time,
    showAmounts: prefs.showAmounts,
  });
}

export interface ReminderData {
  /** Marca que o aviso é do Guardô. */
  source: 'guardo-bill';
  /** Presente só nos avisos de fatura: o toque abre essa fatura. */
  invoice?: { cardId: string; invoiceMonth: string };
}

export interface Reminder {
  id: string;
  fireAt: Date;
  title: string;
  body: string;
  data: ReminderData;
}

export interface BuildRemindersInput {
  /** Instante atual, no fuso do aparelho. */
  now: Date;
  rules: RecurringRuleWithCategory[];
  /** Faturas com valor a pagar (a paga não vem na lista). */
  invoices: UpcomingCardInvoice[];
  prefs: ReminderPrefs;
}

export function toLocalYMD(date: Date): string {
  return formatYMD(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Quantos dias à frente é preciso olhar os vencimentos para cobrir a janela de avisos. */
export function getReminderLookaheadDays(leadDays: ReminderLeadDays): number {
  return REMINDER_WINDOW_DAYS + leadDays;
}

function getDueText(leadDays: ReminderLeadDays): string {
  if (leadDays === 0) return 'vence hoje';
  if (leadDays === 1) return 'vence amanhã';
  return `vence em ${leadDays} dias`;
}

function getBody(
  item: UpcomingBillItem,
  cardName: string | null,
  showAmounts: boolean
): string {
  if (item.invoice) {
    return showAmounts
      ? `Valor a pagar: ${formatCentsToBRL(item.amount_cents)}.`
      : `Toque para ver a fatura de ${formatInvoiceMonthLabel(item.invoice.invoiceMonth)}.`;
  }
  const onCard = item.isCard ? ` no cartão ${cardName ?? ''}`.trimEnd() : '';
  if (showAmounts) return `Valor: ${formatCentsToBRL(item.amount_cents)}${onCard}.`;
  return item.isCard ? `Cobrança${onCard}.` : 'Toque para abrir o Guardô.';
}

/**
 * Decide o que agendar: despesas recorrentes (na conta ou no cartão) e faturas com
 * valor a pagar, nos próximos 60 dias, no máximo 50, os mais próximos primeiro.
 */
export function buildReminders(input: BuildRemindersInput): Reminder[] {
  const { now, prefs } = input;
  if (!prefs.enabled) return [];

  const today = toLocalYMD(now);
  const yesterday = addDaysToToday(today, -1);
  const lastFireDay = addDaysToToday(today, REMINDER_WINDOW_DAYS);
  const { hour, minute } = parseReminderTime(prefs.time);

  // A Home esconde a ocorrência assim que ela vira transação (o que acontece sozinho
  // no dia do vencimento). Para o aviso, tudo o que vence de hoje em diante continua
  // valendo, mesmo já lançado.
  const rules = input.rules.map((rule) =>
    rule.last_occurrence_date && rule.last_occurrence_date > yesterday
      ? { ...rule, last_occurrence_date: yesterday }
      : rule
  );
  const cardNames = new Map(rules.map((r) => [r.id, r.card_name ?? null]));

  const bills = buildUpcomingBills({
    today,
    rules,
    invoices: input.invoices.filter((inv) => inv.card_archived !== 1),
    windowDays: getReminderLookaheadDays(prefs.leadDays),
    maxItems: Number.MAX_SAFE_INTEGER,
  });

  const reminders: Reminder[] = [];
  for (const item of bills) {
    if (item.type !== 'expense') continue;
    const fireDay = addDaysToToday(item.date, -prefs.leadDays);
    if (fireDay > lastFireDay) continue;
    const { year, month, day } = parseYMD(fireDay);
    const fireAt = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (fireAt.getTime() <= now.getTime()) continue;

    reminders.push({
      id: `${REMINDER_ID_PREFIX}${item.key}`,
      fireAt,
      title: `${item.title} ${getDueText(prefs.leadDays)}`,
      body: getBody(item, cardNames.get(item.ruleId ?? '') ?? null, prefs.showAmounts),
      data: item.invoice
        ? { source: 'guardo-bill', invoice: item.invoice }
        : { source: 'guardo-bill' },
    });
  }

  reminders.sort(
    (a, b) => a.fireAt.getTime() - b.fireAt.getTime() || a.id.localeCompare(b.id)
  );
  return reminders.slice(0, REMINDER_MAX_ITEMS);
}

/** Fatura que o toque no aviso deve abrir; nulo quando o aviso só abre o app. */
export function getReminderInvoiceTarget(
  data: unknown
): { cardId: string; invoiceMonth: string } | null {
  if (!data || typeof data !== 'object') return null;
  const { source, invoice } = data as { source?: unknown; invoice?: any };
  if (source !== 'guardo-bill' || !invoice) return null;
  if (typeof invoice.cardId !== 'string' || !invoice.cardId) return null;
  if (typeof invoice.invoiceMonth !== 'string' || !/^\d{4}-\d{2}$/.test(invoice.invoiceMonth)) {
    return null;
  }
  return { cardId: invoice.cardId, invoiceMonth: invoice.invoiceMonth };
}
