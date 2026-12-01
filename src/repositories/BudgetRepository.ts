import { getDatabase, runInTransaction } from '@/db';
import { Budget, BudgetWithUsage } from '@/types';
import { getMonthDateRange } from '@/utils/date';
import { generateId } from '@/utils/uuid';

export interface UpsertBudgetInput {
  category_id: string;
  month: string; // yyyy-MM
  limit_cents: number;
}

export interface IBudgetRepository {
  getByMonthWithUsage(month: string): Promise<BudgetWithUsage[]>;
  /**
   * Se o mês ainda não foi "resolvido" e não tem nenhum limite, copia os limites do
   * mês anterior mais recente que tiver. Retorna quantos limites foram copiados.
   */
  carryOverFromPreviousMonth(month: string): Promise<number>;
  upsert(input: UpsertBudgetInput): Promise<Budget>;
  delete(id: string): Promise<void>;
}

/** Chave em app_meta que marca o mês como resolvido (copiado ou editado pelo usuário). */
export const BUDGET_MONTH_MARK_PREFIX = 'budget_month_resolved:';

type Db = Awaited<ReturnType<typeof getDatabase>>;

async function markMonthResolved(db: Db, month: string): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, '1');`,
    [`${BUDGET_MONTH_MARK_PREFIX}${month}`]
  );
}

async function carryOverOnce(month: string): Promise<number> {
  const db = await getDatabase();

  return runInTransaction(db, async (txn) => {
    // Mês já resolvido: respeita o que o usuário fez (inclusive apagar tudo).
    const mark = await txn.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_meta WHERE key = ?;`,
      [`${BUDGET_MONTH_MARK_PREFIX}${month}`]
    );
    if (mark) return 0;

    const current = await txn.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM budgets WHERE month = ?;`,
      [month]
    );
    if ((current?.n ?? 0) > 0) {
      await markMonthResolved(txn, month);
      return 0;
    }

    const previous = await txn.getFirstAsync<{ month: string }>(
      `SELECT MAX(month) AS month FROM budgets WHERE month < ?;`,
      [month]
    );
    // Nada para copiar: não marca, assim um mês anterior criado depois ainda vale.
    if (!previous?.month) return 0;

    const rows = await txn.getAllAsync<{ category_id: string; limit_cents: number }>(
      `SELECT category_id, limit_cents FROM budgets WHERE month = ?;`,
      [previous.month]
    );
    for (const row of rows) {
      await txn.runAsync(
        `INSERT OR IGNORE INTO budgets (id, category_id, month, limit_cents)
         VALUES (?, ?, ?, ?);`,
        [generateId(), row.category_id, month, row.limit_cents]
      );
    }
    await markMonthResolved(txn, month);
    return rows.length;
  });
}

// Início, Orçamento e o formulário podem pedir o mesmo mês ao mesmo tempo: uma só
// transação por mês evita transações aninhadas na mesma conexão.
const carryOverInFlight = new Map<string, Promise<number>>();

export const BudgetRepository: IBudgetRepository = {
  carryOverFromPreviousMonth(month: string): Promise<number> {
    const running = carryOverInFlight.get(month);
    if (running) return running;
    const promise = carryOverOnce(month).finally(() => {
      carryOverInFlight.delete(month);
    });
    carryOverInFlight.set(month, promise);
    return promise;
  },

  async getByMonthWithUsage(month: string): Promise<BudgetWithUsage[]> {
    await BudgetRepository.carryOverFromPreviousMonth(month);
    const db = await getDatabase();
    const { startDate, endDate } = getMonthDateRange(month);

    return db.getAllAsync<BudgetWithUsage>(
      `SELECT
        b.id,
        b.category_id,
        b.month,
        b.limit_cents,
        c.name AS category_name,
        c.icon AS category_icon,
        c.color AS category_color,
        COALESCE(SUM(t.amount_cents), 0) AS spent_cents
       FROM budgets b
       INNER JOIN categories c ON c.id = b.category_id
       LEFT JOIN transactions t
         ON t.category_id = b.category_id
         AND t.type = 'expense'
         AND t.date >= ?
         AND t.date <= ?
       WHERE b.month = ?
       GROUP BY b.id, b.category_id, b.month, b.limit_cents, c.name, c.icon, c.color
       ORDER BY c.name ASC;`,
      [startDate, endDate, month]
    );
  },

  async upsert(input: UpsertBudgetInput): Promise<Budget> {
    const db = await getDatabase();
    const cents = Math.trunc(input.limit_cents);

    return runInTransaction(db, async (txn) => {
      // Mexer num limite do mês é decisão do usuário: o mês não recebe mais cópia.
      await markMonthResolved(txn, input.month);
      const existing = await txn.getFirstAsync<Budget>(
        `SELECT * FROM budgets WHERE category_id = ? AND month = ?;`,
        [input.category_id, input.month]
      );

      if (existing) {
        await txn.runAsync(
          `UPDATE budgets SET limit_cents = ? WHERE id = ?;`,
          [cents, existing.id]
        );
        return {
          ...existing,
          limit_cents: cents,
        };
      }

      const id = generateId();
      await txn.runAsync(
        `INSERT INTO budgets (id, category_id, month, limit_cents)
         VALUES (?, ?, ?, ?);`,
        [id, input.category_id, input.month, cents]
      );

      return {
        id,
        category_id: input.category_id,
        month: input.month,
        limit_cents: cents,
      };
    });
  },

  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    await runInTransaction(db, async (txn) => {
      const row = await txn.getFirstAsync<{ month: string }>(
        `SELECT month FROM budgets WHERE id = ?;`,
        [id]
      );
      await txn.runAsync(`DELETE FROM budgets WHERE id = ?;`, [id]);
      // Apagar o último limite do mês não pode fazer a cópia voltar sozinha.
      if (row) await markMonthResolved(txn, row.month);
    });
  },
};
