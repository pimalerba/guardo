/**
 * Utilitários para exportação de dados em CSV formatado para o Excel brasileiro.
 * - Separador de campos: ponto e vírgula (;)
 * - Separador decimal: vírgula (,)
 * - Codificação: UTF-8 com BOM (\uFEFF) para compatibilidade nativa com Excel
 * - Proteção contra injeção de fórmulas CSV (Excel Formula Injection)
 */

import { formatInvoiceMonthLabel } from './invoice';
import { formatInstallmentCsvMark } from './installments';

export interface TransactionExportRow {
  date: string; // yyyy-MM-dd
  type: 'income' | 'expense';
  category_name: string;
  description: string | null;
  amount_cents: number;
  /** Usado só para ordenar linhas do mesmo dia (mais recente primeiro). */
  created_at?: string;
  /** Nome do cartão da compra; vazio/ausente para lançamentos na conta. */
  card_name?: string | null;
  installment_no?: number | null;
  installment_total?: number | null;
  /** `card_payment` marca um pagamento de fatura (não é despesa nem tem categoria). */
  kind?: 'transaction' | 'card_payment';
  /** Mês de referência (AAAA-MM) da fatura paga, quando for pagamento. */
  invoice_month?: string | null;
}

export const CARD_PAYMENT_TYPE_LABEL = 'Pagamento de fatura';

/** Descrição da linha de pagamento, ex.: "Fatura de nov/2026". */
export function formatCardPaymentDescription(invoiceMonth: string): string {
  return `Fatura de ${formatInvoiceMonthLabel(invoiceMonth)}`;
}

export interface ExportCsvOptions {
  includeSign?: boolean; // Se true, despesas levam sinal negativo
}

export interface CardPaymentExportRow {
  cardName: string;
  invoiceMonth: string; // yyyy-MM da fatura paga
  paidDate: string; // yyyy-MM-dd
  amountCents: number;
}

export interface CardExportSummary {
  name: string;
  limitCents: number;
  /** Fatura que fecha no mês do relatório (mês de referência = o mês). */
  invoiceTotalCents: number;
  invoicePaidCents: number;
  invoiceToPayCents: number;
  /** Parcelas com data futura em faturas ainda não pagas por completo. */
  committedInstallmentsCents: number;
}

export interface MonthlyReportExportData {
  month: string; // yyyy-MM
  monthLabel: string; // ex: "Outubro de 2026"
  totalIncomeCents: number;
  /** Despesas do mês pela data da compra, inclusive as feitas no cartão. */
  totalExpenseCents: number;
  /**
   * Saldo do período: receitas - despesas pagas na conta (sem as compras no cartão)
   * - faturas pagas no mês. Os cofrinhos não entram, como sempre.
   */
  netBalanceCents: number;
  /** Parte das despesas do mês que foi no cartão (ainda não saiu da conta). */
  cardExpenseCents?: number;
  /** Faturas pagas no mês (pela data do pagamento); não são despesa. */
  cardPaymentsCents?: number;
  cardPayments?: CardPaymentExportRow[];
  cards?: CardExportSummary[];
  categories: {
    name: string;
    type: 'income' | 'expense';
    totalCents: number;
    percentage: number;
  }[];
  budgets: {
    categoryName: string;
    limitCents: number;
    spentCents: number;
    percentage: number;
    status: 'normal' | 'warning' | 'exceeded';
  }[];
  goals: {
    name: string;
    targetCents: number;
    currentCents: number;
    percentage: number;
    deadline?: string | null;
  }[];
}

const FORMULA_PREFIX_REGEX = /^[\s]*[=+\-@\t\r]/;
const NUMERIC_DECIMAL_REGEX = /^[-+]?\d+(?:,\d+)?$/;

/**
 * Neutraliza células que possam conter injeção de fórmulas no Excel (=, +, -, @, \t, \r)
 * e aplica o escape de aspas e separadores conforme padrão RFC 4180.
 * Valores estritamente numéricos (como 1250,50 ou -35,00) são mantidos como número para o Excel.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '""';
  }

  let str = String(value);

  // Se não for puramente numérico e começar com caractere executável de fórmula, neutraliza com apóstrofo (')
  const isPureNumber = NUMERIC_DECIMAL_REGEX.test(str.trim());
  if (!isPureNumber && FORMULA_PREFIX_REGEX.test(str)) {
    str = `'${str}`;
  }

  const needsQuotes =
    str.includes(';') ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r') ||
    str.startsWith("'");

  const escaped = str.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : `"${escaped}"`;
}

/**
 * Converte valor em centavos para formato decimal brasileiro (ex: 125050 -> "1250,50").
 */
export function formatCentsToDecimal(cents: number, includeSign: boolean = false): string {
  const isNegative = cents < 0;
  const absCents = Math.abs(cents);
  const reais = Math.floor(absCents / 100);
  const centavos = String(absCents % 100).padStart(2, '0');
  const signPrefix = isNegative || (includeSign && cents < 0) ? '-' : '';
  return `${signPrefix}${reais},${centavos}`;
}

/**
 * Converte data ISO (yyyy-MM-dd) para formato brasileiro (dd/MM/yyyy).
 */
export function formatDateIsoToPtBR(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate || '';
  }
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

/**
 * Gera arquivo CSV completo de transações com BOM UTF-8 e cabeçalho brasileiro.
 *
 * As colunas antigas continuam na mesma ordem e as novas (Cartão e Parcela) ficam
 * no fim, para planilhas que o usuário já tenha continuarem funcionando. O
 * pagamento de fatura é uma linha própria (Tipo "Pagamento de fatura", sem
 * categoria) e, como não é despesa, não entra em nenhum total de despesas.
 */
export function buildTransactionsCsv(
  rows: TransactionExportRow[],
  options: ExportCsvOptions = {}
): string {
  const BOM = '\uFEFF';
  const headers = [
    'Data',
    'Tipo',
    'Categoria',
    'Descrição',
    'Valor (R$)',
    'Cartão',
    'Parcela',
  ];
  const headerLine = headers.map(sanitizeCsvCell).join(';');

  if (rows.length === 0) {
    return `${BOM}${headerLine}\r\n`;
  }

  const lines = rows.map((row) => {
    const dateFormatted = formatDateIsoToPtBR(row.date);
    const isPayment = row.kind === 'card_payment';
    const typeLabel = isPayment
      ? CARD_PAYMENT_TYPE_LABEL
      : row.type === 'income'
        ? 'Receita'
        : 'Despesa';
    const category = isPayment ? '' : row.category_name;
    const description =
      row.description ??
      (isPayment && row.invoice_month ? formatCardPaymentDescription(row.invoice_month) : '');
    // Saída (despesa ou pagamento de fatura) leva sinal negativo só com includeSign.
    const isOutflow = row.type === 'expense' || isPayment;
    const amountStr = formatCentsToDecimal(
      isOutflow && options.includeSign ? -row.amount_cents : row.amount_cents
    );
    const cardName = row.card_name ?? '';
    const installmentMark = isPayment
      ? ''
      : formatInstallmentCsvMark(row.installment_no, row.installment_total) ?? '';

    return [
      sanitizeCsvCell(dateFormatted),
      sanitizeCsvCell(typeLabel),
      sanitizeCsvCell(category),
      sanitizeCsvCell(description),
      sanitizeCsvCell(amountStr),
      sanitizeCsvCell(cardName),
      sanitizeCsvCell(installmentMark),
    ].join(';');
  });

  return `${BOM}${headerLine}\r\n${lines.join('\r\n')}\r\n`;
}

/**
 * Gera arquivo CSV estruturado do Relatório Mensal consolidado.
 */
export function buildMonthlyReportCsv(data: MonthlyReportExportData): string {
  const BOM = '\uFEFF';
  const lines: string[] = [];

  // 1. Título e Resumo Geral
  lines.push(sanitizeCsvCell(`RELATÓRIO MENSAL GUARDÔ - ${data.monthLabel}`));
  lines.push('');
  // Só mostra a coluna de faturas pagas (e a explicação) quando o mês tem cartão;
  // sem cartão, a saída é a mesma de sempre.
  const hasCardActivity = hasCardActivityInMonth(data);
  if (hasCardActivity) {
    lines.push(
      [
        sanitizeCsvCell('Receitas (R$)'),
        sanitizeCsvCell('Despesas (R$)'),
        sanitizeCsvCell('Faturas pagas no mês (R$)'),
        sanitizeCsvCell('Saldo Líquido (R$)'),
      ].join(';')
    );
    lines.push(
      [
        sanitizeCsvCell(formatCentsToDecimal(data.totalIncomeCents)),
        sanitizeCsvCell(formatCentsToDecimal(data.totalExpenseCents)),
        sanitizeCsvCell(formatCentsToDecimal(data.cardPaymentsCents ?? 0)),
        sanitizeCsvCell(formatCentsToDecimal(data.netBalanceCents)),
      ].join(';')
    );
    lines.push(sanitizeCsvCell(CARD_BALANCE_EXPLANATION));
  } else {
    lines.push(
      [
        sanitizeCsvCell('Receitas (R$)'),
        sanitizeCsvCell('Despesas (R$)'),
        sanitizeCsvCell('Saldo Líquido (R$)'),
      ].join(';')
    );
    lines.push(
      [
        sanitizeCsvCell(formatCentsToDecimal(data.totalIncomeCents)),
        sanitizeCsvCell(formatCentsToDecimal(data.totalExpenseCents)),
        sanitizeCsvCell(formatCentsToDecimal(data.netBalanceCents)),
      ].join(';')
    );
  }
  lines.push('');

  // 2. Despesas por Categoria
  lines.push(sanitizeCsvCell('DESPESAS POR CATEGORIA'));
  lines.push(
    [
      sanitizeCsvCell('Categoria'),
      sanitizeCsvCell('Total (R$)'),
      sanitizeCsvCell('Participação (%)'),
    ].join(';')
  );

  const expenseCategories = data.categories.filter((c) => c.type === 'expense');
  if (expenseCategories.length === 0) {
    lines.push([sanitizeCsvCell('Nenhuma despesa registrada'), sanitizeCsvCell('0,00'), sanitizeCsvCell('0%')].join(';'));
  } else {
    for (const cat of expenseCategories) {
      lines.push(
        [
          sanitizeCsvCell(cat.name),
          sanitizeCsvCell(formatCentsToDecimal(cat.totalCents)),
          sanitizeCsvCell(`${cat.percentage.toFixed(1).replace('.', ',')}%`),
        ].join(';')
      );
    }
  }
  lines.push('');

  // 3. Orçamentos Mensais
  lines.push(sanitizeCsvCell('ORÇAMENTOS POR CATEGORIA'));
  lines.push(
    [
      sanitizeCsvCell('Categoria'),
      sanitizeCsvCell('Limite (R$)'),
      sanitizeCsvCell('Gasto Atual (R$)'),
      sanitizeCsvCell('Utilizado (%)'),
      sanitizeCsvCell('Situação'),
    ].join(';')
  );

  if (data.budgets.length === 0) {
    lines.push(
      [
        sanitizeCsvCell('Nenhum orçamento configurado'),
        sanitizeCsvCell('0,00'),
        sanitizeCsvCell('0,00'),
        sanitizeCsvCell('0%'),
        sanitizeCsvCell('-'),
      ].join(';')
    );
  } else {
    for (const b of data.budgets) {
      const statusLabel =
        b.status === 'exceeded'
          ? 'Excedido'
          : b.status === 'warning'
          ? 'Alerta'
          : 'Normal';
      lines.push(
        [
          sanitizeCsvCell(b.categoryName),
          sanitizeCsvCell(formatCentsToDecimal(b.limitCents)),
          sanitizeCsvCell(formatCentsToDecimal(b.spentCents)),
          sanitizeCsvCell(`${b.percentage.toFixed(1).replace('.', ',')}%`),
          sanitizeCsvCell(statusLabel),
        ].join(';')
      );
    }
  }
  lines.push('');

  // 4. Progresso das Metas (Cofrinhos)
  lines.push(sanitizeCsvCell('METAS FINANCEIRAS'));
  lines.push(
    [
      sanitizeCsvCell('Meta'),
      sanitizeCsvCell('Valor Alvo (R$)'),
      sanitizeCsvCell('Guardado (R$)'),
      sanitizeCsvCell('Concluído (%)'),
      sanitizeCsvCell('Data Limite'),
    ].join(';')
  );

  if (data.goals.length === 0) {
    lines.push(
      [
        sanitizeCsvCell('Nenhuma meta criada'),
        sanitizeCsvCell('0,00'),
        sanitizeCsvCell('0,00'),
        sanitizeCsvCell('0%'),
        sanitizeCsvCell('-'),
      ].join(';')
    );
  } else {
    for (const g of data.goals) {
      lines.push(
        [
          sanitizeCsvCell(g.name),
          sanitizeCsvCell(formatCentsToDecimal(g.targetCents)),
          sanitizeCsvCell(formatCentsToDecimal(g.currentCents)),
          sanitizeCsvCell(`${g.percentage.toFixed(1).replace('.', ',')}%`),
          sanitizeCsvCell(g.deadline ? formatDateIsoToPtBR(g.deadline) : 'Sem prazo'),
        ].join(';')
      );
    }
  }

  // 5. Pagamentos de fatura (não são despesa) e 6. Cartões — só quando existirem
  if (data.cardPayments && data.cardPayments.length > 0) {
    lines.push('');
    lines.push(sanitizeCsvCell('PAGAMENTOS DE FATURA'));
    lines.push(
      [
        sanitizeCsvCell('Data'),
        sanitizeCsvCell('Cartão'),
        sanitizeCsvCell('Fatura'),
        sanitizeCsvCell('Valor (R$)'),
      ].join(';')
    );
    for (const p of data.cardPayments) {
      lines.push(
        [
          sanitizeCsvCell(formatDateIsoToPtBR(p.paidDate)),
          sanitizeCsvCell(p.cardName),
          sanitizeCsvCell(formatInvoiceMonthLabel(p.invoiceMonth)),
          sanitizeCsvCell(formatCentsToDecimal(p.amountCents)),
        ].join(';')
      );
    }
  }

  if (data.cards && data.cards.length > 0) {
    lines.push('');
    lines.push(sanitizeCsvCell('CARTÕES'));
    lines.push(
      [
        sanitizeCsvCell('Cartão'),
        sanitizeCsvCell('Fatura do mês (R$)'),
        sanitizeCsvCell('Paga (R$)'),
        sanitizeCsvCell('A pagar (R$)'),
        sanitizeCsvCell('Limite (R$)'),
        sanitizeCsvCell('Comprometido em parcelas futuras (R$)'),
      ].join(';')
    );
    for (const c of data.cards) {
      lines.push(
        [
          sanitizeCsvCell(c.name),
          sanitizeCsvCell(formatCentsToDecimal(c.invoiceTotalCents)),
          sanitizeCsvCell(formatCentsToDecimal(c.invoicePaidCents)),
          sanitizeCsvCell(formatCentsToDecimal(c.invoiceToPayCents)),
          sanitizeCsvCell(formatCentsToDecimal(c.limitCents)),
          sanitizeCsvCell(formatCentsToDecimal(c.committedInstallmentsCents)),
        ].join(';')
      );
    }
  }

  return `${BOM}${lines.join('\r\n')}\r\n`;
}

/** Frase que explica a relação entre compras no cartão, faturas pagas e saldo. */
export const CARD_BALANCE_EXPLANATION =
  'As despesas incluem as compras no cartão, pela data da compra. Elas só saem da conta quando a fatura é paga: o saldo considera apenas as despesas pagas na conta e as faturas pagas no mês.';

/** O mês tem compra no cartão, pagamento de fatura ou cartão a mostrar? */
export function hasCardActivityInMonth(data: MonthlyReportExportData): boolean {
  return (
    (data.cardExpenseCents ?? 0) > 0 ||
    (data.cardPaymentsCents ?? 0) > 0 ||
    (data.cardPayments?.length ?? 0) > 0 ||
    (data.cards?.length ?? 0) > 0
  );
}
