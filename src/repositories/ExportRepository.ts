import * as SQLite from 'expo-sqlite';
import { getDatabase } from '@/db';
import { CreditCard } from '@/types';
import {
  computeCommittedInstallments,
  computeInvoiceTotals,
} from '@/utils/cardInvoice';
import {
  CardExportSummary,
  CardPaymentExportRow,
  formatCardPaymentDescription,
  MonthlyReportExportData,
  TransactionExportRow,
} from '@/utils/exportCsv';
import {
  getCurrentMonthISO,
  getMonthDateRange,
  getTodayISO,
  formatMonthYearPtBR,
} from '@/utils/date';
import { calculateBudgetProgress } from '@/utils/progress';

export type ExportPeriodType =
  | 'current_month'
  | 'specific_month'
  | 'custom_range'
  | 'all';

export interface ExportFilterOptions {
  periodType: ExportPeriodType;
  specificMonth?: string; // yyyy-MM
  startDate?: string; // yyyy-MM-dd
  endDate?: string; // yyyy-MM-dd
  type?: 'all' | 'income' | 'expense';
  categoryId?: string | null;
}

export interface IExportRepository {
  getTransactionsForExport(
    filters: ExportFilterOptions,
    dbOrTxn?: SQLite.SQLiteDatabase
  ): Promise<TransactionExportRow[]>;

  getMonthlyReportData(
    month: string, // yyyy-MM
    dbOrTxn?: SQLite.SQLiteDatabase,
    today?: string // yyyy-MM-dd, usado só para o "comprometido em parcelas futuras"
  ): Promise<{
    summary: MonthlyReportExportData;
    transactions: TransactionExportRow[];
  }>;
}

/**
 * Resumo por cartão para o relatório do mês: a fatura que fecha no mês (total, pago
 * e a pagar), o limite e o comprometido em parcelas futuras. Cartões arquivados só
 * aparecem se tiverem compras ou pagamentos.
 */
async function loadCardSummaries(
  db: SQLite.SQLiteDatabase,
  month: string,
  today: string
): Promise<CardExportSummary[]> {
  const cards = await db.getAllAsync<CreditCard>(
    `SELECT * FROM credit_cards ORDER BY name COLLATE NOCASE ASC;`
  );
  const summaries: CardExportSummary[] = [];

  for (const card of cards) {
    const purchases = await db.getAllAsync<{
      date: string;
      amount_cents: number;
      installment_group_id: string | null;
    }>(
      `SELECT date, amount_cents, installment_group_id
       FROM transactions
       WHERE card_id = ? AND type = 'expense';`,
      [card.id]
    );
    const payments = await db.getAllAsync<{ invoice_month: string; amount_cents: number }>(
      `SELECT invoice_month, amount_cents FROM card_payments WHERE card_id = ?;`,
      [card.id]
    );

    if (card.archived === 1 && purchases.length === 0 && payments.length === 0) {
      continue;
    }

    // Mantém o cálculo único do app: as mesmas funções puras da tela da fatura.
    const invoice = computeInvoiceTotals(card, purchases, payments, month);
    summaries.push({
      name: card.name,
      limitCents: card.limit_cents,
      invoiceTotalCents: invoice.totalCents,
      invoicePaidCents: invoice.paidCents,
      invoiceToPayCents: invoice.toPayCents,
      committedInstallmentsCents: computeCommittedInstallments(
        card,
        purchases,
        payments,
        today
      ),
    });
  }
  return summaries;
}

export const ExportRepository: IExportRepository = {
  async getTransactionsForExport(
    filters: ExportFilterOptions,
    dbOrTxn?: SQLite.SQLiteDatabase
  ): Promise<TransactionExportRow[]> {
    const db = dbOrTxn ?? (await getDatabase());

    const conditions: string[] = [];
    const params: (string | number)[] = [];

    // Filtro de período
    if (filters.periodType === 'current_month') {
      const current = getCurrentMonthISO();
      const { startDate, endDate } = getMonthDateRange(current);
      conditions.push('t.date >= ? AND t.date <= ?');
      params.push(startDate, endDate);
    } else if (filters.periodType === 'specific_month' && filters.specificMonth) {
      const { startDate, endDate } = getMonthDateRange(filters.specificMonth);
      conditions.push('t.date >= ? AND t.date <= ?');
      params.push(startDate, endDate);
    } else if (filters.periodType === 'custom_range') {
      if (filters.startDate) {
        conditions.push('t.date >= ?');
        params.push(filters.startDate);
      }
      if (filters.endDate) {
        conditions.push('t.date <= ?');
        params.push(filters.endDate);
      }
    }

    // Filtro de tipo
    if (filters.type && filters.type !== 'all') {
      conditions.push('t.type = ?');
      params.push(filters.type);
    }

    // Filtro de categoria
    if (filters.categoryId) {
      conditions.push('t.category_id = ?');
      params.push(filters.categoryId);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const query = `
      SELECT
        t.date,
        t.type,
        c.name AS category_name,
        t.description,
        t.amount_cents,
        t.created_at,
        cc.name AS card_name,
        t.installment_no,
        t.installment_total
      FROM transactions t
      JOIN categories c ON c.id = t.category_id
      LEFT JOIN credit_cards cc ON cc.id = t.card_id
      ${whereClause}
      ORDER BY t.date DESC, t.created_at DESC;
    `;

    const transactionRows = (
      await db.getAllAsync<TransactionExportRow>(query, params)
    ).map((row): TransactionExportRow => ({ ...row, kind: 'transaction' }));

    // Pagamentos de fatura entram como linhas próprias, mas só no tipo "todos" e sem
    // categoria escolhida (eles não são receita nem despesa e não têm categoria).
    const includePayments =
      (!filters.type || filters.type === 'all') && !filters.categoryId;
    if (!includePayments) {
      return transactionRows;
    }

    const paymentConditions: string[] = [];
    const paymentParams: string[] = [];
    if (filters.periodType === 'current_month') {
      const { startDate, endDate } = getMonthDateRange(getCurrentMonthISO());
      paymentConditions.push('p.paid_date >= ? AND p.paid_date <= ?');
      paymentParams.push(startDate, endDate);
    } else if (filters.periodType === 'specific_month' && filters.specificMonth) {
      const { startDate, endDate } = getMonthDateRange(filters.specificMonth);
      paymentConditions.push('p.paid_date >= ? AND p.paid_date <= ?');
      paymentParams.push(startDate, endDate);
    } else if (filters.periodType === 'custom_range') {
      if (filters.startDate) {
        paymentConditions.push('p.paid_date >= ?');
        paymentParams.push(filters.startDate);
      }
      if (filters.endDate) {
        paymentConditions.push('p.paid_date <= ?');
        paymentParams.push(filters.endDate);
      }
    }
    const paymentWhere =
      paymentConditions.length > 0 ? `WHERE ${paymentConditions.join(' AND ')}` : '';

    const paymentRows = await db.getAllAsync<{
      paid_date: string;
      invoice_month: string;
      amount_cents: number;
      created_at: string;
      card_name: string;
    }>(
      `SELECT p.paid_date, p.invoice_month, p.amount_cents, p.created_at,
              COALESCE(c.name, 'Cartão') AS card_name
       FROM card_payments p
       LEFT JOIN credit_cards c ON c.id = p.card_id
       ${paymentWhere}
       ORDER BY p.paid_date DESC, p.created_at DESC;`,
      paymentParams
    );

    const payments = paymentRows.map(
      (p): TransactionExportRow => ({
        kind: 'card_payment',
        date: p.paid_date,
        // Saída da conta; o tipo só existe para satisfazer o formato da linha.
        type: 'expense',
        category_name: '',
        description: formatCardPaymentDescription(p.invoice_month),
        amount_cents: p.amount_cents,
        created_at: p.created_at,
        card_name: p.card_name,
        invoice_month: p.invoice_month,
      })
    );

    if (payments.length === 0) return transactionRows;

    // Junta tudo na ordem da lista do app: data e, no mesmo dia, o mais recente primeiro.
    return [...transactionRows, ...payments].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.created_at ?? '').localeCompare(a.created_at ?? '');
    });
  },

  async getMonthlyReportData(
    month: string,
    dbOrTxn?: SQLite.SQLiteDatabase,
    today?: string
  ): Promise<{
    summary: MonthlyReportExportData;
    transactions: TransactionExportRow[];
  }> {
    const db = dbOrTxn ?? (await getDatabase());
    const { startDate, endDate } = getMonthDateRange(month);

    // 1. Totais do mês
    const totalsRows = await db.getAllAsync<{
      type: 'income' | 'expense';
      total_cents: number;
    }>(
      `SELECT type, COALESCE(SUM(amount_cents), 0) AS total_cents
       FROM transactions
       WHERE date >= ? AND date <= ?
       GROUP BY type;`,
      [startDate, endDate]
    );

    let totalIncomeCents = 0;
    let totalExpenseCents = 0;
    for (const r of totalsRows) {
      if (r.type === 'income') totalIncomeCents = r.total_cents;
      if (r.type === 'expense') totalExpenseCents = r.total_cents;
    }

    // Compras no cartão contam como despesa do mês (pela data da compra), mas só saem
    // da conta quando a fatura é paga; as faturas pagas no mês descontam do saldo.
    const cardExpenseRow = await db.getFirstAsync<{ card_cents: number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS card_cents
       FROM transactions
       WHERE type = 'expense' AND card_id IS NOT NULL
         AND date >= ? AND date <= ?;`,
      [startDate, endDate]
    );
    const cardExpenseCents = cardExpenseRow?.card_cents ?? 0;

    const paymentRows = await db.getAllAsync<{
      paid_date: string;
      invoice_month: string;
      amount_cents: number;
      card_name: string;
    }>(
      `SELECT p.paid_date, p.invoice_month, p.amount_cents,
              COALESCE(c.name, 'Cartão') AS card_name
       FROM card_payments p
       LEFT JOIN credit_cards c ON c.id = p.card_id
       WHERE p.paid_date >= ? AND p.paid_date <= ?
       ORDER BY p.paid_date DESC, p.created_at DESC;`,
      [startDate, endDate]
    );
    const cardPayments: CardPaymentExportRow[] = paymentRows.map((p) => ({
      cardName: p.card_name,
      invoiceMonth: p.invoice_month,
      paidDate: p.paid_date,
      amountCents: p.amount_cents,
    }));
    const cardPaymentsCents = cardPayments.reduce((acc, p) => acc + p.amountCents, 0);

    const netBalanceCents =
      totalIncomeCents - (totalExpenseCents - cardExpenseCents) - cardPaymentsCents;

    const cards = await loadCardSummaries(db, month, today ?? getTodayISO());

    // 2. Despesas por Categoria no mês
    const categoryRows = await db.getAllAsync<{
      name: string;
      type: 'income' | 'expense';
      total_cents: number;
    }>(
      `SELECT c.name, t.type, COALESCE(SUM(t.amount_cents), 0) AS total_cents
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.date >= ? AND t.date <= ?
       GROUP BY c.id, t.type
       ORDER BY total_cents DESC;`,
      [startDate, endDate]
    );

    const categories = categoryRows.map((cat) => {
      const denom = cat.type === 'expense' ? totalExpenseCents : totalIncomeCents;
      const percentage = denom > 0 ? (cat.total_cents / denom) * 100 : 0;
      return {
        name: cat.name,
        type: cat.type,
        totalCents: cat.total_cents,
        percentage,
      };
    });

    // 3. Orçamentos configurados para o mês
    const budgetRows = await db.getAllAsync<{
      category_name: string;
      limit_cents: number;
      spent_cents: number;
    }>(
      `SELECT 
         c.name AS category_name,
         b.limit_cents,
         COALESCE((
           SELECT SUM(t.amount_cents)
           FROM transactions t
           WHERE t.category_id = b.category_id
             AND t.date >= ? AND t.date <= ?
         ), 0) AS spent_cents
       FROM budgets b
       JOIN categories c ON c.id = b.category_id
       WHERE b.month = ?
       ORDER BY c.name ASC;`,
      [startDate, endDate, month]
    );

    const budgets = budgetRows.map((b) => {
      const progress = calculateBudgetProgress(b.spent_cents, b.limit_cents);
      return {
        categoryName: b.category_name,
        limitCents: b.limit_cents,
        spentCents: b.spent_cents,
        percentage: progress.percentage,
        status: progress.alertLevel,
      };
    });

    // 4. Metas ativas e progresso
    const goalRows = await db.getAllAsync<{
      name: string;
      target_cents: number;
      current_cents: number;
      deadline: string | null;
    }>(
      `SELECT 
         g.name,
         g.target_cents,
         COALESCE(SUM(c.amount_cents), 0) AS current_cents,
         g.deadline
       FROM goals g
       LEFT JOIN goal_contributions c ON c.goal_id = g.id
       GROUP BY g.id
       ORDER BY g.created_at ASC;`
    );

    const goals = goalRows.map((g) => {
      const percentage =
        g.target_cents > 0
          ? Math.min(100, Math.max(0, (g.current_cents / g.target_cents) * 100))
          : 0;
      return {
        name: g.name,
        targetCents: g.target_cents,
        currentCents: g.current_cents,
        percentage,
        deadline: g.deadline,
      };
    });

    // 5. Transações do mês
    const transactions = await db.getAllAsync<TransactionExportRow>(
      `SELECT
         t.date,
         t.type,
         c.name AS category_name,
         t.description,
         t.amount_cents,
         t.created_at,
         cc.name AS card_name,
         t.installment_no,
         t.installment_total
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       LEFT JOIN credit_cards cc ON cc.id = t.card_id
       WHERE t.date >= ? AND t.date <= ?
       ORDER BY t.date DESC, t.created_at DESC;`,
      [startDate, endDate]
    );

    const summary: MonthlyReportExportData = {
      month,
      monthLabel: formatMonthYearPtBR(month),
      totalIncomeCents,
      totalExpenseCents,
      netBalanceCents,
      cardExpenseCents,
      cardPaymentsCents,
      cardPayments,
      cards,
      categories,
      budgets,
      goals,
    };

    return { summary, transactions };
  },
};
