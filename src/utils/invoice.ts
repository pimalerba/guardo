/**
 * Regra da fatura do cartão de crédito.
 *
 * Funções puras, sem `Date` e sem fuso horário: tudo é calculado sobre
 * números extraídos de textos AAAA-MM-DD e AAAA-MM.
 */

const YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const YM_REGEX = /^(\d{4})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Quantidade de dias do mês (month de 1 a 12). */
export function getDaysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Dia em que a fatura fecha naquele mês: o dia configurado ou, se o mês for
 * mais curto (ex.: 31 em fevereiro), o último dia do mês.
 */
export function getEffectiveClosingDay(
  year: number,
  month: number,
  closingDay: number
): number {
  return Math.min(closingDay, getDaysInMonth(year, month));
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Soma (ou subtrai) meses de um AAAA-MM, tratando a virada de ano. */
export function addMonthsToYearMonth(yearMonth: string, delta: number): string {
  const match = YM_REGEX.exec(yearMonth);
  if (!match) {
    throw new Error(`Mês inválido: "${yearMonth}". Use AAAA-MM.`);
  }
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + delta;
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12;
  return `${String(year).padStart(4, '0')}-${pad2(month + 1)}`;
}

/**
 * Mês de referência (AAAA-MM) da fatura em que a compra entra, que é o mês em
 * que essa fatura fecha.
 *
 * - Compra ANTES do dia de fechamento: entra na fatura que fecha neste mês.
 * - No dia do fechamento ou depois: entra na que fecha no mês seguinte.
 */
export function getInvoiceMonth(
  card: { closing_day: number },
  purchaseDate: string
): string {
  const match = YMD_REGEX.exec(purchaseDate);
  if (!match) {
    throw new Error(`Data inválida: "${purchaseDate}". Use AAAA-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) {
    throw new Error(`Data inválida: "${purchaseDate}".`);
  }
  if (!Number.isInteger(card.closing_day) || card.closing_day < 1 || card.closing_day > 31) {
    throw new Error('Dia de fechamento inválido.');
  }

  const closing = getEffectiveClosingDay(year, month, card.closing_day);
  const currentMonth = `${match[1]}-${match[2]}`;
  return day < closing ? currentMonth : addMonthsToYearMonth(currentMonth, 1);
}

export interface InvoicePreview {
  /** Mês de referência da fatura (AAAA-MM). */
  invoiceMonth: string;
  /** Rótulo curto para exibir, ex.: "dez/2026". */
  label: string;
}

/**
 * Prévia da fatura em que uma compra entra, para mostrar no formulário.
 * Nunca lança erro: devolve `null` quando a data (ainda) não é válida, por
 * exemplo enquanto o usuário digita.
 */
export function getInvoicePreview(
  card: { closing_day: number } | null | undefined,
  purchaseDate: string | null | undefined
): InvoicePreview | null {
  if (!card || !purchaseDate) return null;
  try {
    const invoiceMonth = getInvoiceMonth(card, purchaseDate);
    return { invoiceMonth, label: formatInvoiceMonthLabel(invoiceMonth) };
  } catch {
    return null;
  }
}

const SHORT_MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/** Rótulo curto do mês de referência, ex.: 2026-12 vira "dez/2026". */
export function formatInvoiceMonthLabel(invoiceMonth: string): string {
  const match = YM_REGEX.exec(invoiceMonth);
  if (!match) return invoiceMonth;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return invoiceMonth;
  return `${SHORT_MONTHS[month - 1]}/${match[1]}`;
}
