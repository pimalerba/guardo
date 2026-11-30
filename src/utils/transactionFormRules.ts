/**
 * Regras puras do formulário de transação: o que combina com o quê entre cartão,
 * parcelas e repetição (etapa 8.4). Ficam fora do componente para serem testadas.
 */
import { CreditCard, TransactionType } from '@/types';
import { formatInvoiceMonthLabel, getInvoicePreview } from './invoice';

export type RepeatFrequency = 'never' | 'weekly' | 'monthly' | 'yearly';

export const INSTALLMENT_MIN = 1;

export const NOTE_INSTALLMENT_NO_REPEAT = 'Compra parcelada não se repete.';
export const NOTE_RECURRING_NO_INSTALLMENT = 'Compra recorrente não se parcela.';
export const NOTE_RECURRING_CARD_FIXED =
  'Para trocar o cartão desta assinatura, edite a regra em Recorrentes.';

export interface CreateChoices {
  type: TransactionType;
  cardId: string | null;
  installmentCount: number;
  repeat: RepeatFrequency;
}

/** Ao trocar para Receita, cartão, parcelas e repetição voltam ao início. */
export function applyTypeChange(
  current: CreateChoices,
  nextType: TransactionType
): CreateChoices {
  if (nextType === current.type) return current;
  if (nextType === 'income') {
    return { type: 'income', cardId: null, installmentCount: INSTALLMENT_MIN, repeat: 'never' };
  }
  return { ...current, type: nextType };
}

/** Escolher uma repetição diferente de "Nunca" deixa a compra à vista. */
export function applyRepeatChange(
  current: CreateChoices,
  repeat: RepeatFrequency
): CreateChoices {
  if (repeat !== 'never') {
    return { ...current, repeat, installmentCount: INSTALLMENT_MIN };
  }
  return { ...current, repeat };
}

/** Escolher mais de uma parcela volta a repetição para "Nunca". */
export function applyInstallmentChange(
  current: CreateChoices,
  count: number,
  min: number,
  max: number
): CreateChoices {
  const next = Math.min(max, Math.max(min, Math.trunc(count)));
  if (next > min) {
    return { ...current, installmentCount: next, repeat: 'never' };
  }
  return { ...current, installmentCount: next };
}

/** Sem cartão não há parcelas: volta para à vista. */
export function applyCardChange(
  current: CreateChoices,
  cardId: string | null
): CreateChoices {
  if (current.type === 'income') return { ...current, cardId: null, installmentCount: INSTALLMENT_MIN };
  return {
    ...current,
    cardId,
    installmentCount: cardId ? current.installmentCount : INSTALLMENT_MIN,
  };
}

export interface RepeatInstallmentUi {
  /** O seletor de parcelas fica em "À vista" e desativado. */
  installmentsDisabled: boolean;
  installmentsNote: string | null;
  /** O "Repetir" fica em "Nunca" e desativado. */
  repeatDisabled: boolean;
  repeatNote: string | null;
}

export function getRepeatInstallmentUi(
  repeat: RepeatFrequency,
  installmentCount: number
): RepeatInstallmentUi {
  const repeating = repeat !== 'never';
  const installing = installmentCount > INSTALLMENT_MIN;
  return {
    installmentsDisabled: repeating,
    installmentsNote: repeating ? NOTE_INSTALLMENT_NO_REPEAT : null,
    repeatDisabled: installing,
    repeatNote: installing ? NOTE_RECURRING_NO_INSTALLMENT : null,
  };
}

export type CreateKind = 'installments' | 'single' | 'recurring';

/** Como a criação é gravada: parcelada, compra simples ou regra recorrente. */
export function resolveCreateKind(choices: {
  cardId: string | null;
  installmentCount: number;
  repeat: RepeatFrequency;
}): CreateKind {
  if (choices.cardId && choices.installmentCount > INSTALLMENT_MIN) return 'installments';
  if (choices.repeat === 'never') return 'single';
  return 'recurring';
}

const REPEAT_WORDS: Record<Exclude<RepeatFrequency, 'never'>, string> = {
  weekly: 'toda semana',
  monthly: 'todo mês',
  yearly: 'todo ano',
};

/** "Repete todo mês, a partir de nov/2026" (semana mostra a data inteira). */
export function getRepeatPreview(repeat: RepeatFrequency, date: string): string | null {
  if (repeat === 'never' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const from =
    repeat === 'weekly'
      ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
      : formatInvoiceMonthLabel(date.slice(0, 7));
  return `Repete ${REPEAT_WORDS[repeat]}, a partir de ${from}`;
}

/** Fatura em que a primeira ocorrência (ou a compra) entra, pela data e pelo fechamento. */
export function getFirstInvoiceLabel(
  card: Pick<CreditCard, 'closing_day'> | null | undefined,
  date: string
): string | null {
  return getInvoicePreview(card, date)?.label ?? null;
}

export interface RecurringOccurrenceCardInfo {
  cardName: string;
  archived: boolean;
}

/**
 * Cartão de uma ocorrência de regra, mostrado só como informação na edição
 * (nunca como seletor): o cartão muda pela regra.
 */
export function getOccurrenceCardInfo(
  tx: { recurring_rule_id?: string | null; card_id?: string | null } | null | undefined,
  cards: { active: CreditCard[]; archived: CreditCard[] } | undefined
): RecurringOccurrenceCardInfo | null {
  if (!tx?.recurring_rule_id || !tx.card_id) return null;
  const active = cards?.active.find((c) => c.id === tx.card_id);
  if (active) return { cardName: active.name, archived: false };
  const archived = cards?.archived.find((c) => c.id === tx.card_id);
  if (archived) return { cardName: archived.name, archived: true };
  return { cardName: 'Cartão', archived: false };
}
