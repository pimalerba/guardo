/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `purchase-uuid-${++idCounter}`,
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

let mockDb: SQLite.SQLiteDatabase;
jest.mock('@/db', () => ({
  getDatabase: async () => mockDb,
  runInTransaction: async (db: any, task: (txn: any) => Promise<any>) =>
    db.withTransactionAsync(() => task(db)),
}));

const { TransactionRepository } = require('../TransactionRepository');
const { ReportRepository } = require('../ReportRepository');
const { BudgetRepository } = require('../BudgetRepository');
const { GoalRepository } = require('../GoalRepository');
const { CardRepository } = require('../CardRepository');
const { RecurringRepository } = require('../RecurringRepository');

function createSqliteAdapter(): SQLite.SQLiteDatabase {
  const syncDb = new DatabaseSync(':memory:');
  syncDb.exec('PRAGMA foreign_keys = ON;');
  syncDb.exec(migration001Initial.upSql);
  syncDb.exec(migration002Recurring.upSql);
  syncDb.exec(migration003CreditCards.upSql);
  syncDb.exec(migration004RecurringCards.upSql);

  const adapter = {
    async execAsync(sql: string): Promise<void> {
      syncDb.exec(sql);
    },
    async runAsync(sql: string, params: any[] = []): Promise<any> {
      const result = syncDb.prepare(sql).run(...params);
      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    async getFirstAsync<T>(sql: string, params: any[] = []): Promise<T | null> {
      return (syncDb.prepare(sql).get(...params) as T) ?? null;
    },
    async getAllAsync<T>(sql: string, params: any[] = []): Promise<T[]> {
      return syncDb.prepare(sql).all(...params) as T[];
    },
    async withTransactionAsync<T>(task: () => Promise<T>): Promise<T> {
      syncDb.exec('BEGIN IMMEDIATE;');
      try {
        const res = await task();
        syncDb.exec('COMMIT;');
        return res;
      } catch (err) {
        syncDb.exec('ROLLBACK;');
        throw err;
      }
    },
  };
  return adapter as unknown as SQLite.SQLiteDatabase;
}

const MONTH = '2026-10';

describe('Compra no cartão: saldo, orçamento, relatórios e edição', () => {
  let cardId: string;

  beforeEach(async () => {
    mockDb = createSqliteAdapter();
    await mockDb.execAsync(`
      INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
        ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
        ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z');
    `);

    const card = await CardRepository.create({
      name: 'Nubank',
      limit_cents: 500000,
      closing_day: 25,
      due_day: 5,
    });
    cardId = card.id;

    // Conta: receita de R$ 1.000,00 e despesa de R$ 100,00
    await TransactionRepository.create({
      category_id: 'cat-in',
      type: 'income',
      amount_cents: 100000,
      date: '2026-10-01',
    });
    await TransactionRepository.create({
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 10000,
      date: '2026-10-06',
    });
  });

  async function createCardPurchase(cents = 30000) {
    return TransactionRepository.create({
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: cents,
      description: 'Mercado no cartão',
      date: '2026-10-05',
      card_id: cardId,
    });
  }

  it('grava card_id e devolve o nome do cartão na lista', async () => {
    const purchase = await createCardPurchase();
    expect(purchase.card_id).toBe(cardId);

    const list = await TransactionRepository.list({ month: MONTH });
    const found = list.find((t: any) => t.id === purchase.id);
    expect(found.card_id).toBe(cardId);
    expect(found.card_name).toBe('Nubank');

    const account = list.find((t: any) => t.card_id === null);
    expect(account.card_name).toBeNull();
  });

  it('a compra no cartão NÃO entra no saldo da conta', async () => {
    const before = await ReportRepository.getAvailableAccountBalance();
    expect(before).toBe(90000);

    await createCardPurchase(30000);

    const after = await ReportRepository.getAvailableAccountBalance();
    expect(after).toBe(90000);
  });

  it('o limite de depósito nos cofrinhos ignora as compras no cartão', async () => {
    await createCardPurchase(30000);
    const goal = await GoalRepository.create({
      name: 'Viagem',
      icon: 'Plane',
      target_cents: 500000,
    });

    // Saldo da conta é R$ 900,00: guardar R$ 950,00 é recusado
    await expect(
      GoalRepository.addContribution({
        goal_id: goal.id,
        amount_cents: 95000,
        date: '2026-10-07',
      })
    ).rejects.toThrow(/Saldo insuficiente/);

    // Guardar exatamente o saldo da conta funciona; a compra no cartão não reduziu o limite
    await GoalRepository.addContribution({
      goal_id: goal.id,
      amount_cents: 90000,
      date: '2026-10-07',
    });
    expect(await ReportRepository.getAvailableAccountBalance()).toBe(0);
  });

  it('o resumo do mês conta a compra como despesa, mas o saldo líquido não a desconta', async () => {
    await createCardPurchase(30000);

    const summary = await ReportRepository.getMonthlySummary(MONTH);
    expect(summary.total_income_cents).toBe(100000);
    expect(summary.total_expense_cents).toBe(40000); // 10.000 da conta + 30.000 do cartão
    expect(summary.card_expense_cents).toBe(30000);
    expect(summary.balance_cents).toBe(90000); // 100.000 - 10.000 (só a conta)
    expect(summary.available_account_cents).toBe(90000);
    expect(summary.top_expense_category).toMatchObject({
      category_id: 'cat-food',
      total_cents: 40000,
    });
  });

  it('o orçamento e os relatórios por categoria e por mês contam a compra no cartão', async () => {
    await createCardPurchase(30000);
    await BudgetRepository.upsert({
      category_id: 'cat-food',
      month: MONTH,
      limit_cents: 50000,
    });

    const budgets = await BudgetRepository.getByMonthWithUsage(MONTH);
    expect(budgets).toHaveLength(1);
    expect(budgets[0].spent_cents).toBe(40000);

    const slices = await ReportRepository.getExpensesByCategory(MONTH);
    expect(slices).toHaveLength(1);
    expect(slices[0].total_cents).toBe(40000);

    const cashflow = await ReportRepository.getLastSixMonthsCashflow(MONTH);
    const current = cashflow.find((p: any) => p.month === MONTH);
    expect(current.expense_cents).toBe(40000);
    expect(current.income_cents).toBe(100000);
  });

  it('conta pela data da compra, não pelo mês da fatura', async () => {
    // Compra em 26/10 (depois do fechamento) cai na fatura de novembro, mas é gasto de outubro
    await TransactionRepository.create({
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 20000,
      date: '2026-10-26',
      card_id: cardId,
    });

    const october = await ReportRepository.getMonthlySummary('2026-10');
    expect(october.card_expense_cents).toBe(20000);
    const november = await ReportRepository.getMonthlySummary('2026-11');
    expect(november.card_expense_cents).toBe(0);
  });

  it('muda uma transação de Conta para cartão e de volta', async () => {
    const accountExpense = await TransactionRepository.create({
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 20000,
      date: '2026-10-08',
    });
    expect(await ReportRepository.getAvailableAccountBalance()).toBe(70000);

    // Conta -> cartão: o dinheiro volta ao saldo da conta
    const toCard = await TransactionRepository.update({
      id: accountExpense.id,
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 20000,
      date: '2026-10-08',
      card_id: cardId,
    });
    expect(toCard.card_id).toBe(cardId);
    expect(await ReportRepository.getAvailableAccountBalance()).toBe(90000);

    // Cartão -> conta (card_id nulo): volta a descontar do saldo
    const backToAccount = await TransactionRepository.update({
      id: accountExpense.id,
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 20000,
      date: '2026-10-08',
      card_id: null,
    });
    expect(backToAccount.card_id).toBeNull();
    expect(await ReportRepository.getAvailableAccountBalance()).toBe(70000);
  });

  it('editar sem informar card_id mantém o cartão', async () => {
    const purchase = await createCardPurchase(30000);
    const updated = await TransactionRepository.update({
      id: purchase.id,
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 35000,
      date: '2026-10-05',
    });
    expect(updated.card_id).toBe(cardId);
    expect(updated.amount_cents).toBe(35000);
  });

  it('receita nunca fica no cartão', async () => {
    await expect(
      TransactionRepository.create({
        category_id: 'cat-in',
        type: 'income',
        amount_cents: 5000,
        date: '2026-10-09',
        card_id: cardId,
      })
    ).rejects.toThrow(/devem ser despesas/);

    // Trocar a compra por receita devolve a transação para a conta
    const purchase = await createCardPurchase(30000);
    const asIncome = await TransactionRepository.update({
      id: purchase.id,
      category_id: 'cat-in',
      type: 'income',
      amount_cents: 30000,
      date: '2026-10-05',
    });
    expect(asIncome.card_id).toBeNull();
  });

  it('regra da conta continua na conta: a ocorrência não vai para o cartão individualmente', async () => {
    const { firstTransaction } = await RecurringRepository.createWithFirstOccurrence(
      {
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 5000,
        frequency: 'monthly',
        day_of_month: 10,
        start_date: '2026-10-10',
      },
      '2026-10-10'
    );
    expect(firstTransaction.card_id ?? null).toBeNull();

    await expect(
      TransactionRepository.update({
        id: firstTransaction.id,
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 5000,
        date: '2026-10-10',
        card_id: cardId,
      })
    ).rejects.toThrow(/muda pela regra recorrente/);

    const generated = await RecurringRepository.generateDue('2026-12-31');
    expect(generated).toBeGreaterThan(0);
    const cardRows = await mockDb.getAllAsync<{ id: string }>(
      `SELECT id FROM transactions WHERE recurring_rule_id IS NOT NULL AND card_id IS NOT NULL;`
    );
    expect(cardRows).toHaveLength(0);
  });

  it('não aceita compra em cartão arquivado nem inexistente', async () => {
    await CardRepository.archive(cardId);
    await expect(createCardPurchase()).rejects.toThrow(/arquivado/);

    await expect(
      TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 1000,
        date: '2026-10-10',
        card_id: 'cartao-inexistente',
      })
    ).rejects.toThrow(/Cartão não encontrado/);
  });

  it('apagar um cartão que agora tem compra continua bloqueado', async () => {
    await createCardPurchase();

    await expect(CardRepository.delete(cardId)).rejects.toMatchObject({
      code: 'CARD_IN_USE',
    });
    expect(await CardRepository.getById(cardId)).not.toBeNull();
  });

  it('apagar a compra libera a exclusão do cartão', async () => {
    const purchase = await createCardPurchase();
    await TransactionRepository.delete(purchase.id);

    await CardRepository.delete(cardId);
    expect(await CardRepository.getById(cardId)).toBeNull();
  });
});
