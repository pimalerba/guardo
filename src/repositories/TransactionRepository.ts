import { getDatabase } from '@/db';
import {
  Transaction,
  TransactionType,
  TransactionWithCategory,
} from '@/types';
import { getMonthDateRange } from '@/utils/date';
import { getInvoiceMonth } from '@/utils/invoice';
import {
  escapeLikePattern,
  foldSearchText,
  normalizeAmountRange,
  normalizeDateRange,
  sqlFoldColumn,
} from '@/utils/search';
import { generateId } from '@/utils/uuid';
import {
  isInvoiceFullyPaid,
  PAID_INVOICE_LOCK_MESSAGE,
} from './CardInvoiceRepository';

export interface TransactionFilters {
  month?: string; // yyyy-MM
  type?: TransactionType;
  categoryId?: string | null;
  /** Texto livre: ignora acentos e maiúsculas, na descrição e no nome da categoria. */
  search?: string;
  /** Período por datas (AAAA-MM-DD), inclusive nas duas pontas. */
  startDate?: string;
  endDate?: string;
  /** Faixa de valor em centavos, inclusive nas duas pontas. */
  minCents?: number;
  maxCents?: number;
  limit?: number;
  /**
   * Esconde parcelas com data depois desta (AAAA-MM-DD). Usado na Home, para
   * "Últimas Transações" não mostrar parcelas que ainda vão acontecer.
   */
  hideFutureInstallmentsAfter?: string;
}

export interface CreateTransactionInput {
  category_id: string;
  type: TransactionType;
  amount_cents: number;
  description?: string | null;
  date: string; // yyyy-MM-dd
  card_id?: string | null;
  installment_group_id?: string | null;
  installment_no?: number | null;
  installment_total?: number | null;
}

export interface UpdateTransactionInput extends CreateTransactionInput {
  id: string;
}

export interface ITransactionRepository {
  list(filters?: TransactionFilters): Promise<TransactionWithCategory[]>;
  getById(id: string): Promise<TransactionWithCategory | null>;
  create(input: CreateTransactionInput): Promise<Transaction>;
  update(input: UpdateTransactionInput): Promise<Transaction>;
  delete(id: string): Promise<void>;
}

/** Mês de referência da fatura em que a compra de cartão está, ou null se o cartão não existe. */
async function getPurchaseInvoiceMonth(
  db: Awaited<ReturnType<typeof getDatabase>>,
  tx: Transaction
): Promise<string | null> {
  if (!tx.card_id) return null;
  const card = await db.getFirstAsync<{ closing_day: number }>(
    `SELECT closing_day FROM credit_cards WHERE id = ?;`,
    [tx.card_id]
  );
  return card ? getInvoiceMonth(card, tx.date) : null;
}

export async function assertCardAcceptsPurchases(
  db: Awaited<ReturnType<typeof getDatabase>>,
  cardId: string
): Promise<void> {
  const card = await db.getFirstAsync<{ id: string; archived: number }>(
    `SELECT id, archived FROM credit_cards WHERE id = ?;`,
    [cardId]
  );
  if (!card) {
    throw new Error('Cartão não encontrado.');
  }
  if (card.archived === 1) {
    throw new Error('Este cartão está arquivado. Desarquive-o para lançar compras.');
  }
}

export const TransactionRepository: ITransactionRepository = {
  async list(filters: TransactionFilters = {}): Promise<TransactionWithCategory[]> {
    const db = await getDatabase();
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (filters.month) {
      const { startDate, endDate } = getMonthDateRange(filters.month);
      conditions.push('t.date >= ? AND t.date <= ?');
      params.push(startDate, endDate);
    }

    if (filters.type) {
      conditions.push('t.type = ?');
      params.push(filters.type);
    }

    if (filters.hideFutureInstallmentsAfter) {
      conditions.push('NOT (t.installment_group_id IS NOT NULL AND t.date > ?)');
      params.push(filters.hideFutureInstallmentsAfter);
    }

    if (filters.categoryId) {
      conditions.push('t.category_id = ?');
      params.push(filters.categoryId);
    }

    // Período e faixa de valor (quando vêm trocados, são invertidos)
    const dates = normalizeDateRange(filters.startDate, filters.endDate);
    if (dates.startDate) {
      conditions.push('t.date >= ?');
      params.push(dates.startDate);
    }
    if (dates.endDate) {
      conditions.push('t.date <= ?');
      params.push(dates.endDate);
    }
    const amounts = normalizeAmountRange(filters.minCents, filters.maxCents);
    if (amounts.minCents !== undefined) {
      conditions.push('t.amount_cents >= ?');
      params.push(amounts.minCents);
    }
    if (amounts.maxCents !== undefined) {
      conditions.push('t.amount_cents <= ?');
      params.push(amounts.maxCents);
    }

    // Busca sem acentos e sem diferença de maiúsculas, na descrição e na categoria
    const folded = filters.search ? foldSearchText(filters.search) : '';
    if (folded.length > 0) {
      const q = `%${escapeLikePattern(folded)}%`;
      conditions.push(
        `(${sqlFoldColumn('t.description')} LIKE ? ESCAPE '\\' OR ${sqlFoldColumn(
          'c.name'
        )} LIKE ? ESCAPE '\\')`
      );
      params.push(q, q);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitClause = filters.limit ? `LIMIT ${Number(filters.limit)}` : '';

    return db.getAllAsync<TransactionWithCategory>(
      `SELECT
        t.*,
        cc.name AS card_name,
        COALESCE(c.name, 'Sem categoria') AS category_name,
        COALESCE(c.icon, 'Tag') AS category_icon,
        COALESCE(c.color, '#6B6385') AS category_color
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN credit_cards cc ON cc.id = t.card_id
       ${whereClause}
       ORDER BY t.date DESC, t.created_at DESC
       ${limitClause};`,
      params
    );
  },

  async getById(id: string): Promise<TransactionWithCategory | null> {
    const db = await getDatabase();
    return db.getFirstAsync<TransactionWithCategory>(
      `SELECT
        t.*,
        cc.name AS card_name,
        COALESCE(c.name, 'Sem categoria') AS category_name,
        COALESCE(c.icon, 'Tag') AS category_icon,
        COALESCE(c.color, '#6B6385') AS category_color
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN credit_cards cc ON cc.id = t.card_id
       WHERE t.id = ?;`,
      [id]
    );
  },

  async create(input: CreateTransactionInput): Promise<Transaction> {
    const db = await getDatabase();
    const id = generateId();
    const now = new Date().toISOString();
    const cleanDescription = input.description?.trim() || null;
    const cents = Math.trunc(input.amount_cents);

    if (input.card_id) {
      if (input.type !== 'expense') {
        throw new Error('Compras no cartão devem ser despesas.');
      }
      await assertCardAcceptsPurchases(db, input.card_id);
    }

    await db.runAsync(
      `INSERT INTO transactions (
        id, category_id, type, amount_cents, description, date, created_at,
        card_id, installment_group_id, installment_no, installment_total
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        id,
        input.category_id,
        input.type,
        cents,
        cleanDescription,
        input.date,
        now,
        input.card_id ?? null,
        input.installment_group_id ?? null,
        input.installment_no ?? null,
        input.installment_total ?? null,
      ]
    );

    return {
      id,
      category_id: input.category_id,
      type: input.type,
      amount_cents: cents,
      description: cleanDescription,
      date: input.date,
      created_at: now,
      card_id: input.card_id ?? null,
      installment_group_id: input.installment_group_id ?? null,
      installment_no: input.installment_no ?? null,
      installment_total: input.installment_total ?? null,
    };
  },

  async update(input: UpdateTransactionInput): Promise<Transaction> {
    const db = await getDatabase();
    const cleanDescription = input.description?.trim() || null;
    const cents = Math.trunc(input.amount_cents);

    const existing = await db.getFirstAsync<Transaction>(
      `SELECT * FROM transactions WHERE id = ?;`,
      [input.id]
    );
    if (!existing) {
      throw new Error('Transação não encontrada.');
    }

    // `card_id` ausente mantém o valor atual; `null` volta para a conta.
    // Receita é sempre na conta. A fatura é calculada pela data, então não há nada a regravar.
    let nextCardId: string | null =
      input.card_id === undefined ? existing.card_id ?? null : input.card_id;
    if (input.type === 'income') {
      if (input.card_id) {
        throw new Error('Compras no cartão devem ser despesas.');
      }
      nextCardId = null;
    }
    // Parcela de um parcelamento: valor, data e cartão só mudam pela edição do
    // parcelamento (modo todas), para o grupo não ficar inconsistente.
    if (
      existing.installment_group_id &&
      (nextCardId !== existing.card_id ||
        input.date !== existing.date ||
        cents !== existing.amount_cents ||
        input.type !== existing.type)
    ) {
      throw new Error(
        'Para alterar valor, data ou cartão de uma compra parcelada, use a edição do parcelamento no modo Todas as parcelas.'
      );
    }

    // Compra em fatura já totalmente paga: valor, data e cartão ficam travados
    // (a regra completa de edição é da etapa 5).
    if (existing.card_id && existing.type === 'expense') {
      const lockedMonth = await getPurchaseInvoiceMonth(db, existing);
      if (lockedMonth && (await isInvoiceFullyPaid(db, existing.card_id, lockedMonth))) {
        const changed =
          nextCardId !== existing.card_id ||
          input.date !== existing.date ||
          cents !== existing.amount_cents ||
          input.type !== existing.type;
        if (changed) {
          throw new Error(PAID_INVOICE_LOCK_MESSAGE);
        }
      }
    }

    // Ocorrência de uma regra recorrente: o cartão só muda pela regra (vale para as
    // próximas ocorrências). Descrição e categoria podem ser editadas normalmente.
    if (existing.recurring_rule_id && nextCardId !== (existing.card_id ?? null)) {
      throw new Error(
        'O cartão de uma transação recorrente muda pela regra recorrente e vale só para as próximas ocorrências.'
      );
    }
    if (nextCardId && nextCardId !== existing.card_id) {
      await assertCardAcceptsPurchases(db, nextCardId);
    }

    await db.runAsync(
      `UPDATE transactions
       SET category_id = ?, type = ?, amount_cents = ?, description = ?, date = ?, card_id = ?
       WHERE id = ?;`,
      [
        input.category_id,
        input.type,
        cents,
        cleanDescription,
        input.date,
        nextCardId,
        input.id,
      ]
    );

    const updated = await db.getFirstAsync<Transaction>(
      `SELECT * FROM transactions WHERE id = ?;`,
      [input.id]
    );
    if (!updated) {
      throw new Error('Transação não encontrada.');
    }
    return updated;
  },

  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    const existing = await db.getFirstAsync<Transaction>(
      `SELECT * FROM transactions WHERE id = ?;`,
      [id]
    );
    if (existing?.card_id && existing.type === 'expense') {
      const month = await getPurchaseInvoiceMonth(db, existing);
      if (month && (await isInvoiceFullyPaid(db, existing.card_id, month))) {
        throw new Error(PAID_INVOICE_LOCK_MESSAGE);
      }
    }
    await db.runAsync(`DELETE FROM transactions WHERE id = ?;`, [id]);
  },
};
