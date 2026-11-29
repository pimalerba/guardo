/**
 * Regras do parcelamento de compras no cartão (funções puras, sem `Date` com fuso).
 *
 * O valor digitado é o TOTAL da compra, sem juros. As parcelas são divididas em
 * centavos (a diferença fica na primeira) e a parcela k tem a data da compra
 * mais (k-1) meses, sempre calculada a partir da data original.
 */
import { formatCentsToBRL } from './currency';
import {
  formatInvoiceMonthLabel,
  getDaysInMonth,
  getInvoiceMonth,
} from './invoice';

export const MIN_INSTALLMENTS = 1;
export const MAX_INSTALLMENTS = 24;

const YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidInstallmentCount(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_INSTALLMENTS && n <= MAX_INSTALLMENTS;
}

/**
 * Divide o total em `count` parcelas: `floor(total / count)` em todas e a
 * diferença na primeira. A soma é sempre igual ao total.
 */
export function splitInstallments(totalCents: number, count: number): number[] {
  if (!Number.isInteger(totalCents) || totalCents <= 0) {
    throw new Error('O valor total deve ser maior que zero.');
  }
  if (!isValidInstallmentCount(count)) {
    throw new Error(
      `O número de parcelas deve ser de ${MIN_INSTALLMENTS} a ${MAX_INSTALLMENTS}.`
    );
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const parts = new Array<number>(count).fill(base);
  parts[0] = base + remainder;
  return parts;
}

/**
 * Data da parcela `offsetMonths` meses depois da data original. Se o dia não
 * existe no mês, usa o último dia (31/01 vira 28/02 ou 29/02; 31/03 volta ao 31).
 */
export function addMonthsClamped(ymd: string, offsetMonths: number): string {
  const match = YMD_REGEX.exec(ymd);
  if (!match) {
    throw new Error(`Data inválida: "${ymd}". Use AAAA-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) {
    throw new Error(`Data inválida: "${ymd}".`);
  }

  const index = year * 12 + (month - 1) + offsetMonths;
  const targetYear = Math.floor(index / 12);
  const targetMonth = ((index % 12) + 12) % 12 + 1;
  const targetDay = Math.min(day, getDaysInMonth(targetYear, targetMonth));
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(
    2,
    '0'
  )}-${String(targetDay).padStart(2, '0')}`;
}

export interface InstallmentPlanItem {
  installment_no: number; // 1 a N
  date: string; // AAAA-MM-DD
  amount_cents: number;
  /** Mês de referência da fatura em que a parcela entra (regra de fechamento). */
  invoice_month: string;
}

/** Plano completo do parcelamento: valor, data e fatura de cada parcela. */
export function buildInstallmentPlan(
  card: { closing_day: number },
  purchaseDate: string,
  totalCents: number,
  count: number
): InstallmentPlanItem[] {
  const amounts = splitInstallments(totalCents, count);
  return amounts.map((amount, index) => {
    const date = addMonthsClamped(purchaseDate, index);
    return {
      installment_no: index + 1,
      date,
      amount_cents: amount,
      invoice_month: getInvoiceMonth(card, date),
    };
  });
}

export interface InstallmentPreview {
  /** Ex.: "3x de R$ 33,33 (a primeira de R$ 33,34)". */
  summary: string;
  firstInvoiceLabel: string;
  lastInvoiceLabel: string;
  /** Ex.: "A primeira entra na fatura de dez/2026 e a última na de fev/2027." */
  invoicesText: string;
}

/** Texto de prévia do parcelamento; `null` quando os dados ainda são inválidos. */
export function getInstallmentPreview(
  card: { closing_day: number } | null | undefined,
  purchaseDate: string | null | undefined,
  totalCents: number,
  count: number
): InstallmentPreview | null {
  if (!card || !purchaseDate || count < 2) return null;
  try {
    const plan = buildInstallmentPlan(card, purchaseDate, totalCents, count);
    const first = plan[0];
    const last = plan[plan.length - 1];
    const base = plan[1].amount_cents;
    const summary =
      first.amount_cents === base
        ? `${count}x de ${formatCentsToBRL(base)}`
        : `${count}x de ${formatCentsToBRL(base)} (a primeira de ${formatCentsToBRL(
            first.amount_cents
          )})`;
    const firstInvoiceLabel = formatInvoiceMonthLabel(first.invoice_month);
    const lastInvoiceLabel = formatInvoiceMonthLabel(last.invoice_month);
    return {
      summary,
      firstInvoiceLabel,
      lastInvoiceLabel,
      invoicesText: `A primeira entra na fatura de ${firstInvoiceLabel} e a última na de ${lastInvoiceLabel}.`,
    };
  } catch {
    return null;
  }
}

export type InstallmentScopeKind = 'single' | 'following' | 'all';

export interface ScopeCounts {
  /** Parcelas dentro do modo escolhido. */
  total: number;
  /** Parcelas que podem ser alteradas ou excluídas (fora de fatura paga). */
  deletable: number;
  /** Parcelas do modo escolhido que ficam de fora por estarem em fatura paga. */
  skipped: number;
}

/** Conta as parcelas de cada modo (só esta, esta e as seguintes, todas) e quantas ficam de fora. */
export function countScopeTargets(
  parcels: { installment_no?: number | null; locked: boolean }[],
  currentNo: number,
  scope: InstallmentScopeKind
): ScopeCounts {
  const inScope = parcels.filter((p) => {
    const no = p.installment_no ?? 0;
    if (scope === 'all') return true;
    if (scope === 'following') return no >= currentNo;
    return no === currentNo;
  });
  const deletable = inScope.filter((p) => !p.locked).length;
  return { total: inScope.length, deletable, skipped: inScope.length - deletable };
}

/**
 * Marca da parcela para planilhas CSV, ex.: "3 de 10". O Excel em português
 * converte "3/10" em data (3 de outubro), então o CSV usa "3 de 10".
 */
export function formatInstallmentCsvMark(
  no?: number | null,
  total?: number | null
): string | null {
  if (!no || !total || total < 2) return null;
  return `${no} de ${total}`;
}

/** Marca curta da parcela nas telas e no PDF, ex.: "3/10". */
export function formatInstallmentMark(no?: number | null, total?: number | null): string | null {
  if (!no || !total || total < 2) return null;
  return `${no}/${total}`;
}
