import type * as SQLite from 'expo-sqlite';
import { getDatabase, runInTransaction } from '@/db';
import {
  CardInvoice,
  CardOverview,
  CardPayment,
  CardPaymentWithCard,
  CreditCard,
  TransactionWithCategory,
  UpcomingCardInvoice,
} from '@/types';
import {
  computeAllInvoiceTotals,
  computeAvailableLimit,
  computeCommittedInstallments,
  listFullyPaidInvoiceMonths,
  computeInvoiceTotals,
  computeLimitUsagePercent,
  computeOpenCents,
  getClosingDate,
  getDueDate,
  getInvoiceStatus,
  listInvoicesDueOrOverdue,
  pickFocusInvoiceMonth,
} from '@/utils/cardInvoice';
import { formatCentsToBRL } from '@/utils/currency';
import { getMonthDateRange, getTodayISO } from '@/utils/date';
import { getDaysInMonth, getInvoiceMonth } from '@/utils/invoice';
import { generateId } from '@/utils/uuid';

export interface PayInvoiceInput {
  card_id: string;
  invoice_month: string; // yyyy-MM
  amount_cents: number;
  paid_date: string; // yyyy-MM-dd
}

export interface PurchaseLock {
  locked: boolean;
  /** Mês da fatura em que a compra está, quando ela é de cartão. */
  invoice_month: string | null;
}

export const PAID_INVOICE_LOCK_MESSAGE =
  'Esta compra está em uma fatura já paga. Valor, data e cartão não podem ser alterados, e a compra não pode ser excluída.';

export interface ICardInvoiceRepository {
  getInvoice(cardId: string, invoiceMonth: string, today?: string): Promise<CardInvoice>;
  getOverviews(today?: string): Promise<CardOverview[]>;
  getOpenCents(cardId: string, ignoreTransactionId?: string): Promise<number>;
  listUpcoming(today?: string, days?: number): Promise<UpcomingCardInvoice[]>;
  payInvoice(input: PayInvoiceInput): Promise<CardPayment>;
  undoPayment(paymentId: string): Promise<void>;
  getPurchaseLock(transactionId: string): Promise<PurchaseLock>;
  /** Pagamentos de fatura feitos no mês (pela data do pagamento), do mais recente ao mais antigo. */
  listPaymentsByMonth(month: string): Promise<CardPaymentWithCard[]>;
  /** Pagamentos com data entre as duas datas (AAAA-MM-DD), inclusive. */
  listPaymentsInRange(startDate: string, endDate: string): Promise<CardPaymentWithCard[]>;
}

type Db = SQLite.SQLiteDatabase;

async function loadCard(db: Db, cardId: string): Promise<CreditCard> {
  const card = await db.getFirstAsync<CreditCard>(
    `SELECT * FROM credit_cards WHERE id = ?;`,
    [cardId]
  );
  if (!card) {
    throw new Error('Cartão não encontrado.');
  }
  return card;
}

async function loadPurchaseSlices(
  db: Db,
  cardId: string
): Promise<
  {
    id: string;
    date: string;
    amount_cents: number;
    installment_group_id: string | null;
  }[]
> {
  return db.getAllAsync(
    `SELECT id, date, amount_cents, installment_group_id
     FROM transactions
     WHERE card_id = ? AND type = 'expense';`,
    [cardId]
  );
}

async function loadPayments(db: Db, cardId: string): Promise<CardPayment[]> {
  return db.getAllAsync<CardPayment>(
    `SELECT * FROM card_payments
     WHERE card_id = ?
     ORDER BY paid_date DESC, created_at DESC;`,
    [cardId]
  );
}

/** Indica se a fatura tem compras e nada a pagar (totalmente paga). */
export async function isInvoiceFullyPaid(
  db: Db,
  cardId: string,
  invoiceMonth: string
): Promise<boolean> {
  const card = await db.getFirstAsync<CreditCard>(
    `SELECT * FROM credit_cards WHERE id = ?;`,
    [cardId]
  );
  if (!card) return false;
  const purchases = await loadPurchaseSlices(db, cardId);
  const payments = await loadPayments(db, cardId);
  const totals = computeInvoiceTotals(card, purchases, payments, invoiceMonth);
  return totals.totalCents > 0 && totals.toPayCents === 0;
}

/** Meses de fatura totalmente pagos do cartão (compras e parcelas nelas ficam travadas). */
export async function getFullyPaidInvoiceMonths(
  db: Db,
  cardId: string
): Promise<Set<string>> {
  const card = await db.getFirstAsync<CreditCard>(
    `SELECT * FROM credit_cards WHERE id = ?;`,
    [cardId]
  );
  if (!card) return new Set();
  const purchases = await loadPurchaseSlices(db, cardId);
  const payments = await loadPayments(db, cardId);
  return listFullyPaidInvoiceMonths(computeAllInvoiceTotals(card, purchases, payments));
}

function isValidYmd(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= getDaysInMonth(year, month);
}

export const CardInvoiceRepository: ICardInvoiceRepository = {
  async getInvoice(
    cardId: string,
    invoiceMonth: string,
    today: string = getTodayISO()
  ): Promise<CardInvoice> {
    const db = await getDatabase();
    const card = await loadCard(db, cardId);

    const rows = await db.getAllAsync<TransactionWithCategory>(
      `SELECT
        t.*,
        cc.name AS card_name,
        COALESCE(c.name, 'Sem categoria') AS category_name,
        COALESCE(c.icon, 'Tag') AS category_icon,
        COALESCE(c.color, '#6B6385') AS category_color
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN credit_cards cc ON cc.id = t.card_id
       WHERE t.card_id = ? AND t.type = 'expense'
       ORDER BY t.date DESC, t.created_at DESC;`,
      [cardId]
    );
    const payments = await loadPayments(db, cardId);

    const purchases = rows.filter(
      (r) => getInvoiceMonth(card, r.date) === invoiceMonth
    );
    const totals = computeInvoiceTotals(card, rows, payments, invoiceMonth);
    const closingDate = getClosingDate(card, invoiceMonth);

    return {
      card_id: card.id,
      card_name: card.name,
      invoice_month: invoiceMonth,
      purchases,
      total_cents: totals.totalCents,
      paid_cents: totals.paidCents,
      to_pay_cents: totals.toPayCents,
      closing_date: closingDate,
      due_date: getDueDate(card, invoiceMonth),
      status: getInvoiceStatus(totals, closingDate, today),
      payments: payments.filter((p) => p.invoice_month === invoiceMonth),
    };
  },

  async getOverviews(today: string = getTodayISO()): Promise<CardOverview[]> {
    const db = await getDatabase();
    const cards = await db.getAllAsync<CreditCard>(
      `SELECT * FROM credit_cards ORDER BY name COLLATE NOCASE ASC;`
    );

    const overviews: CardOverview[] = [];
    for (const card of cards) {
      const purchases = await loadPurchaseSlices(db, card.id);
      const payments = await loadPayments(db, card.id);
      const all = computeAllInvoiceTotals(card, purchases, payments);
      const openCents = computeOpenCents(all);
      const focusMonth = pickFocusInvoiceMonth(card, all, today);
      const focus = computeInvoiceTotals(card, purchases, payments, focusMonth);
      const closingDate = getClosingDate(card, focusMonth);

      overviews.push({
        card,
        open_cents: openCents,
        available_cents: computeAvailableLimit(card.limit_cents, openCents),
        usage_percent: computeLimitUsagePercent(card.limit_cents, openCents),
        committed_installments_cents: computeCommittedInstallments(
          card,
          purchases,
          payments,
          today
        ),
        focus_month: focusMonth,
        focus_total_cents: focus.totalCents,
        focus_to_pay_cents: focus.toPayCents,
        focus_due_date: getDueDate(card, focusMonth),
        focus_status: getInvoiceStatus(focus, closingDate, today),
      });
    }
    return overviews;
  },

  async getOpenCents(cardId: string, ignoreTransactionId?: string): Promise<number> {
    const db = await getDatabase();
    const card = await loadCard(db, cardId);
    const purchases = (await loadPurchaseSlices(db, cardId)).filter(
      (p) => p.id !== ignoreTransactionId
    );
    const payments = await loadPayments(db, cardId);
    return computeOpenCents(computeAllInvoiceTotals(card, purchases, payments));
  },

  async listUpcoming(
    today: string = getTodayISO(),
    days = 30
  ): Promise<UpcomingCardInvoice[]> {
    const db = await getDatabase();
    const cards = await db.getAllAsync<CreditCard>(`SELECT * FROM credit_cards;`);

    const items: UpcomingCardInvoice[] = [];
    for (const card of cards) {
      const purchases = await loadPurchaseSlices(db, card.id);
      const payments = await loadPayments(db, card.id);
      const all = computeAllInvoiceTotals(card, purchases, payments);
      for (const inv of listInvoicesDueOrOverdue(card, all, today, days)) {
        items.push({
          card_id: card.id,
          card_name: card.name,
          invoice_month: inv.invoiceMonth,
          to_pay_cents: inv.toPayCents,
          due_date: inv.dueDate,
          overdue: inv.overdue,
          card_archived: card.archived,
        });
      }
    }
    return items.sort((a, b) => a.due_date.localeCompare(b.due_date));
  },

  async payInvoice(input: PayInvoiceInput): Promise<CardPayment> {
    const db = await getDatabase();
    const cents = Math.trunc(input.amount_cents);

    if (!Number.isFinite(cents) || cents <= 0) {
      throw new Error('Informe um valor maior que R$ 0,00.');
    }
    if (!/^\d{4}-\d{2}$/.test(input.invoice_month)) {
      throw new Error('Mês da fatura inválido.');
    }
    if (!isValidYmd(input.paid_date)) {
      throw new Error('Data do pagamento inválida.');
    }

    return runInTransaction(db, async (txn) => {
      const card = await loadCard(txn, input.card_id);
      const purchases = await loadPurchaseSlices(txn, card.id);
      const payments = await loadPayments(txn, card.id);
      const totals = computeInvoiceTotals(
        card,
        purchases,
        payments,
        input.invoice_month
      );

      if (totals.totalCents === 0) {
        throw new Error('Esta fatura não tem compras para pagar.');
      }
      if (totals.toPayCents === 0) {
        throw new Error('Esta fatura já está paga.');
      }
      if (cents > totals.toPayCents) {
        throw new Error(
          `O valor é maior que o saldo a pagar da fatura (${formatCentsToBRL(
            totals.toPayCents
          )}).`
        );
      }

      const payment: CardPayment = {
        id: generateId(),
        card_id: card.id,
        invoice_month: input.invoice_month,
        amount_cents: cents,
        paid_date: input.paid_date,
        created_at: new Date().toISOString(),
      };
      await txn.runAsync(
        `INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?);`,
        [
          payment.id,
          payment.card_id,
          payment.invoice_month,
          payment.amount_cents,
          payment.paid_date,
          payment.created_at,
        ]
      );
      return payment;
    });
  },

  async undoPayment(paymentId: string): Promise<void> {
    const db = await getDatabase();
    const result = await db.runAsync(`DELETE FROM card_payments WHERE id = ?;`, [
      paymentId,
    ]);
    if (result.changes === 0) {
      throw new Error('Pagamento não encontrado.');
    }
  },

  async listPaymentsByMonth(month: string): Promise<CardPaymentWithCard[]> {
    const db = await getDatabase();
    const { startDate, endDate } = getMonthDateRange(month);
    return db.getAllAsync<CardPaymentWithCard>(
      `SELECT p.*, COALESCE(c.name, 'Cartão') AS card_name
       FROM card_payments p
       LEFT JOIN credit_cards c ON c.id = p.card_id
       WHERE p.paid_date >= ? AND p.paid_date <= ?
       ORDER BY p.paid_date DESC, p.created_at DESC;`,
      [startDate, endDate]
    );
  },

  async listPaymentsInRange(
    startDate: string,
    endDate: string
  ): Promise<CardPaymentWithCard[]> {
    const db = await getDatabase();
    return db.getAllAsync<CardPaymentWithCard>(
      `SELECT p.*, COALESCE(c.name, 'Cartão') AS card_name
       FROM card_payments p
       LEFT JOIN credit_cards c ON c.id = p.card_id
       WHERE p.paid_date >= ? AND p.paid_date <= ?
       ORDER BY p.paid_date DESC, p.created_at DESC;`,
      [startDate, endDate]
    );
  },

  async getPurchaseLock(transactionId: string): Promise<PurchaseLock> {
    const db = await getDatabase();
    const tx = await db.getFirstAsync<{ card_id: string | null; date: string }>(
      `SELECT card_id, date FROM transactions WHERE id = ?;`,
      [transactionId]
    );
    if (!tx || !tx.card_id) {
      return { locked: false, invoice_month: null };
    }
    const card = await loadCard(db, tx.card_id);
    const invoiceMonth = getInvoiceMonth(card, tx.date);
    return {
      locked: await isInvoiceFullyPaid(db, tx.card_id, invoiceMonth),
      invoice_month: invoiceMonth,
    };
  },
};
