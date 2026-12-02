/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `invoice-uuid-${++idCounter}`,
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
const { CardInvoiceRepository } = require('../CardInvoiceRepository');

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

describe('Fatura e pagamento do cartão', () => {
  let cardId: string;
  let firstPurchaseId: string;

  const purchase = (date: string, amount_cents: number, description = 'Compra') =>
    TransactionRepository.create({
      category_id: 'cat-food',
      type: 'expense',
      amount_cents,
      description,
      date,
      card_id: cardId,
    });

  beforeEach(async () => {
    mockDb = createSqliteAdapter();
    await mockDb.execAsync(`
      INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
        ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
        ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z');
    `);

    const card = await CardRepository.create({
      name: 'Nubank',
      limit_cents: 100000,
      closing_day: 25,
      due_day: 5,
    });
    cardId = card.id;

    await TransactionRepository.create({
      category_id: 'cat-in',
      type: 'income',
      amount_cents: 100000,
      date: '2026-10-01',
    });

    // out/2026: 10.000 + 5.000; nov/2026: 7.000 (compra no dia do fechamento ou depois)
    firstPurchaseId = (await purchase('2026-10-05', 10000, 'Mercado')).id;
    await purchase('2026-10-24', 5000, 'Farmácia');
    await purchase('2026-10-26', 7000, 'Roupa');
  });

  describe('cálculo da fatura', () => {
    it('totais, datas e estado de uma fatura aberta', async () => {
      const inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-10-10');
      expect(inv.total_cents).toBe(15000);
      expect(inv.paid_cents).toBe(0);
      expect(inv.to_pay_cents).toBe(15000);
      expect(inv.closing_date).toBe('2026-10-25');
      expect(inv.due_date).toBe('2026-11-05');
      expect(inv.status).toBe('open');
      expect(inv.purchases).toHaveLength(2);
      expect(inv.purchases.map((p: any) => p.description).sort()).toEqual([
        'Farmácia',
        'Mercado',
      ]);
      expect(inv.purchases[0].card_name).toBe('Nubank');
    });

    it('a compra do dia do fechamento ou depois vai para a fatura seguinte', async () => {
      const nov = await CardInvoiceRepository.getInvoice(cardId, '2026-11', '2026-11-01');
      expect(nov.total_cents).toBe(7000);
      expect(nov.purchases.map((p: any) => p.description)).toEqual(['Roupa']);
    });

    it('fica fechada depois do fechamento e sem compras quando o mês está vazio', async () => {
      const closed = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-01');
      expect(closed.status).toBe('closed');

      const empty = await CardInvoiceRepository.getInvoice(cardId, '2026-08', '2026-11-01');
      expect(empty.status).toBe('empty');
      expect(empty.total_cents).toBe(0);
      expect(empty.purchases).toEqual([]);
    });

    it('virada de ano: compra no fim de dezembro cai na fatura de janeiro', async () => {
      await purchase('2026-12-30', 3000, 'Ceia');
      const jan = await CardInvoiceRepository.getInvoice(cardId, '2027-01', '2027-01-02');
      expect(jan.total_cents).toBe(3000);
      expect(jan.due_date).toBe('2027-02-05');
    });

    it('fechamento 31 usa o último dia do mês', async () => {
      const c31 = await CardRepository.create({
        name: 'Cartão 31',
        limit_cents: 50000,
        closing_day: 31,
        due_day: 10,
      });
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 2000,
        date: '2026-02-27',
        card_id: c31.id,
      });
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 1000,
        date: '2026-02-28',
        card_id: c31.id,
      });
      const feb = await CardInvoiceRepository.getInvoice(c31.id, '2026-02', '2026-03-01');
      expect(feb.closing_date).toBe('2026-02-28');
      expect(feb.total_cents).toBe(2000);
      const mar = await CardInvoiceRepository.getInvoice(c31.id, '2026-03', '2026-03-01');
      expect(mar.total_cents).toBe(1000);
    });
  });

  describe('pagamento', () => {
    it('pagamento total deixa a fatura paga', async () => {
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      const inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-04');
      expect(inv.paid_cents).toBe(15000);
      expect(inv.to_pay_cents).toBe(0);
      expect(inv.status).toBe('paid');
      expect(inv.payments).toHaveLength(1);
    });

    it('aceita pagamento parcial e vários pagamentos para a mesma fatura', async () => {
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 6000,
        paid_date: '2026-11-01',
      });
      let inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-02');
      expect(inv.to_pay_cents).toBe(9000);
      expect(inv.status).toBe('closed');

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 4000,
        paid_date: '2026-11-02',
      });
      inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-03');
      expect(inv.paid_cents).toBe(10000);
      expect(inv.to_pay_cents).toBe(5000);
      expect(inv.payments).toHaveLength(2);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 5000,
        paid_date: '2026-11-03',
      });
      inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-04');
      expect(inv.status).toBe('paid');
    });

    it('uma fatura ainda aberta (antes do fechamento) aceita pagamento antecipado', async () => {
      // Hoje é 10/10 e a fatura de outubro só fecha em 25/10
      const open = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-10-10');
      expect(open.status).toBe('open');
      expect(open.to_pay_cents).toBe(15000);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-10-10',
      });
      const after = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-10-10');
      expect(after.status).toBe('paid');
      expect(after.paid_cents).toBe(15000);
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(85000);
    });

    it('recusa valor zero, negativo e inválido', async () => {
      for (const amount of [0, -100, Number.NaN]) {
        await expect(
          CardInvoiceRepository.payInvoice({
            card_id: cardId,
            invoice_month: '2026-10',
            amount_cents: amount,
            paid_date: '2026-11-03',
          })
        ).rejects.toThrow(/maior que R\$ 0,00/);
      }
    });

    it('recusa valor acima do saldo a pagar', async () => {
      await expect(
        CardInvoiceRepository.payInvoice({
          card_id: cardId,
          invoice_month: '2026-10',
          amount_cents: 15001,
          paid_date: '2026-11-03',
        })
      ).rejects.toThrow(/maior que o saldo a pagar/);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 10000,
        paid_date: '2026-11-03',
      });
      // Restam 5.000: 5.001 passa
      await expect(
        CardInvoiceRepository.payInvoice({
          card_id: cardId,
          invoice_month: '2026-10',
          amount_cents: 5001,
          paid_date: '2026-11-04',
        })
      ).rejects.toThrow(/maior que o saldo a pagar/);
    });

    it('recusa pagamento em fatura sem compras, fatura já paga e data inválida', async () => {
      await expect(
        CardInvoiceRepository.payInvoice({
          card_id: cardId,
          invoice_month: '2026-08',
          amount_cents: 1000,
          paid_date: '2026-11-03',
        })
      ).rejects.toThrow(/não tem compras/);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      await expect(
        CardInvoiceRepository.payInvoice({
          card_id: cardId,
          invoice_month: '2026-10',
          amount_cents: 100,
          paid_date: '2026-11-04',
        })
      ).rejects.toThrow(/já está paga/);

      await expect(
        CardInvoiceRepository.payInvoice({
          card_id: cardId,
          invoice_month: '2026-11',
          amount_cents: 100,
          paid_date: '2026-02-30',
        })
      ).rejects.toThrow(/Data do pagamento inválida/);

      await expect(
        CardInvoiceRepository.payInvoice({
          card_id: 'inexistente',
          invoice_month: '2026-11',
          amount_cents: 100,
          paid_date: '2026-11-04',
        })
      ).rejects.toThrow(/Cartão não encontrado/);
    });

    it('desfazer um pagamento devolve o valor ao saldo a pagar', async () => {
      const p = await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(85000);

      await CardInvoiceRepository.undoPayment(p.id);
      const inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-04');
      expect(inv.to_pay_cents).toBe(15000);
      expect(inv.payments).toEqual([]);
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);

      await expect(CardInvoiceRepository.undoPayment(p.id)).rejects.toThrow(
        /Pagamento não encontrado/
      );
    });
  });

  describe('saldo da conta', () => {
    it('antes do pagamento a compra não desconta; depois do pagamento desconta', async () => {
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 6000,
        paid_date: '2026-11-03',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(94000);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 9000,
        paid_date: '2026-11-04',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(85000);
    });

    it('o limite de depósito dos cofrinhos considera o pagamento', async () => {
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      const goal = await GoalRepository.create({
        name: 'Viagem',
        icon: 'Plane',
        target_cents: 500000,
      });

      // Saldo da conta agora é R$ 850,00
      await expect(
        GoalRepository.addContribution({
          goal_id: goal.id,
          amount_cents: 90000,
          date: '2026-11-05',
        })
      ).rejects.toThrow(/Saldo insuficiente/);
      await GoalRepository.addContribution({
        goal_id: goal.id,
        amount_cents: 85000,
        date: '2026-11-05',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(0);
    });

    it('permite pagar mesmo sem saldo suficiente (o saldo fica negativo)', async () => {
      const goal = await GoalRepository.create({
        name: 'Reserva',
        icon: 'PiggyBank',
        target_cents: 500000,
      });
      await GoalRepository.addContribution({
        goal_id: goal.id,
        amount_cents: 100000,
        date: '2026-10-02',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(0);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(-15000);
    });
  });

  describe('pagamento não é despesa', () => {
    it('não entra no orçamento nem nos relatórios de gasto, mas desconta do saldo líquido', async () => {
      // As três compras são de outubro (pela data): R$ 220,00 no total
      await BudgetRepository.upsert({
        category_id: 'cat-food',
        month: '2026-10',
        limit_cents: 50000,
      });

      const octBefore = await ReportRepository.getMonthlySummary('2026-10');
      const novBefore = await ReportRepository.getMonthlySummary('2026-11');
      const budgetsBefore = await BudgetRepository.getByMonthWithUsage('2026-10');

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });

      // Gasto, categorias e orçamento de outubro não mudam com o pagamento
      const octAfter = await ReportRepository.getMonthlySummary('2026-10');
      expect(octAfter.total_expense_cents).toBe(octBefore.total_expense_cents);
      expect(octAfter.total_expense_cents).toBe(22000);
      expect(octAfter.card_expense_cents).toBe(22000);
      expect(octAfter.card_payments_cents).toBe(0);
      expect(octAfter.top_expense_category).toEqual(octBefore.top_expense_category);
      expect((await ReportRepository.getExpensesByCategory('2026-10'))[0].total_cents).toBe(22000);

      const budgetsAfter = await BudgetRepository.getByMonthWithUsage('2026-10');
      expect(budgetsAfter[0].spent_cents).toBe(budgetsBefore[0].spent_cents);
      expect(budgetsAfter[0].spent_cents).toBe(22000);

      // Novembro: nenhuma despesa nova, mas o pagamento sai da conta no mês em que foi feito
      const novAfter = await ReportRepository.getMonthlySummary('2026-11');
      expect(novAfter.total_expense_cents).toBe(0);
      expect(novAfter.card_payments_cents).toBe(15000);
      expect(novAfter.balance_cents).toBe(novBefore.balance_cents - 15000);

      const cashflow = await ReportRepository.getLastSixMonthsCashflow('2026-11');
      expect(cashflow.find((p: any) => p.month === '2026-10').expense_cents).toBe(22000);
      expect(cashflow.find((p: any) => p.month === '2026-11').expense_cents).toBe(0);
    });

    it('não cria nenhuma linha em transactions', async () => {
      const before = await mockDb.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM transactions;`
      );
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      const after = await mockDb.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM transactions;`
      );
      expect(after?.n).toBe(before?.n);
    });
  });

  describe('limite disponível', () => {
    it('limite menos tudo o que está em aberto, inclusive faturas futuras', async () => {
      await purchase('2026-12-10', 3000, 'Futura'); // fatura de dez/2026
      const [overview] = await CardInvoiceRepository.getOverviews('2026-11-01');
      expect(overview.open_cents).toBe(25000); // 15.000 + 7.000 + 3.000
      expect(overview.available_cents).toBe(75000);
      expect(overview.usage_percent).toBe(25);
    });

    it('o pagamento libera o limite e a fatura em destaque acompanha', async () => {
      const first = (await CardInvoiceRepository.getOverviews('2026-11-01'))[0];
      // Hoje 01/11: a fatura de out fechou em 25/10 e não foi paga
      expect(first.focus_month).toBe('2026-10');
      expect(first.focus_status).toBe('closed');
      expect(first.focus_due_date).toBe('2026-11-05');

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      const second = (await CardInvoiceRepository.getOverviews('2026-11-04'))[0];
      expect(second.open_cents).toBe(7000);
      expect(second.available_cents).toBe(93000);
      expect(second.focus_month).toBe('2026-11');
    });

    it('getOpenCents ignora a compra em edição', async () => {
      expect(await CardInvoiceRepository.getOpenCents(cardId)).toBe(22000);
      expect(await CardInvoiceRepository.getOpenCents(cardId, firstPurchaseId)).toBe(12000);
    });

    it('lista as faturas a vencer nos próximos 30 dias', async () => {
      const upcoming = await CardInvoiceRepository.listUpcoming('2026-11-01', 30);
      // out vence em 05/11 (dentro); nov vence em 05/12 (fora da janela de 30 dias)
      expect(upcoming).toEqual([
        {
          card_id: cardId,
          card_name: 'Nubank',
          invoice_month: '2026-10',
          to_pay_cents: 15000,
          due_date: '2026-11-05',
          overdue: false,
          card_archived: 0,
        },
      ]);

      // Depois do vencimento, sem pagar, continua na lista, marcada como vencida
      const late = await CardInvoiceRepository.listUpcoming('2026-11-07', 30);
      expect(late[0]).toMatchObject({ invoice_month: '2026-10', overdue: true });

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });
      expect(await CardInvoiceRepository.listUpcoming('2026-11-01', 30)).toEqual([]);
      // Em 07/11 a de outubro já venceu, mas está paga: só resta a de novembro (a vencer)
      const afterPay = await CardInvoiceRepository.listUpcoming('2026-11-07', 30);
      expect(afterPay.map((u: any) => [u.invoice_month, u.overdue])).toEqual([['2026-11', false]]);
    });
  });

  describe('compra de fatura paga', () => {
    const payAll = () =>
      CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });

    const baseUpdate = (overrides: Record<string, unknown> = {}) => ({
      id: firstPurchaseId,
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 10000,
      description: 'Mercado',
      date: '2026-10-05',
      card_id: cardId,
      ...overrides,
    });

    it('bloqueia alterar valor, data, cartão e excluir quando a fatura está totalmente paga', async () => {
      await payAll();

      expect(await CardInvoiceRepository.getPurchaseLock(firstPurchaseId)).toEqual({
        locked: true,
        invoice_month: '2026-10',
      });

      await expect(
        TransactionRepository.update(baseUpdate({ amount_cents: 12000 }))
      ).rejects.toThrow(/fatura já paga/);
      await expect(
        TransactionRepository.update(baseUpdate({ date: '2026-10-06' }))
      ).rejects.toThrow(/fatura já paga/);
      await expect(
        TransactionRepository.update(baseUpdate({ card_id: null }))
      ).rejects.toThrow(/fatura já paga/);
      await expect(TransactionRepository.delete(firstPurchaseId)).rejects.toThrow(
        /fatura já paga/
      );

      // A compra continua intacta
      const stored = await TransactionRepository.getById(firstPurchaseId);
      expect(stored.amount_cents).toBe(10000);
      expect(stored.card_id).toBe(cardId);
    });

    it('ainda permite mudar descrição e categoria', async () => {
      await payAll();
      const updated = await TransactionRepository.update(
        baseUpdate({ description: 'Supermercado' })
      );
      expect(updated.description).toBe('Supermercado');
    });

    it('com a fatura parcialmente paga, a compra continua editável', async () => {
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 5000,
        paid_date: '2026-11-03',
      });
      expect((await CardInvoiceRepository.getPurchaseLock(firstPurchaseId)).locked).toBe(false);
      const updated = await TransactionRepository.update(baseUpdate({ amount_cents: 11000 }));
      expect(updated.amount_cents).toBe(11000);
    });

    it('desfazer o pagamento libera a compra de novo', async () => {
      const p = await payAll();
      await CardInvoiceRepository.undoPayment(p.id);
      expect((await CardInvoiceRepository.getPurchaseLock(firstPurchaseId)).locked).toBe(false);
      await TransactionRepository.delete(firstPurchaseId);
      expect(await TransactionRepository.getById(firstPurchaseId)).toBeNull();
    });

    it('compras de outra fatura e despesas da conta não são afetadas', async () => {
      await payAll();
      const accountExpense = await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 2000,
        date: '2026-10-07',
      });
      expect((await CardInvoiceRepository.getPurchaseLock(accountExpense.id)).locked).toBe(false);
      await TransactionRepository.delete(accountExpense.id);

      // A compra de 26/10 está na fatura de novembro, que não foi paga
      const nov = await mockDb.getFirstAsync<{ id: string }>(
        `SELECT id FROM transactions WHERE description = 'Roupa';`
      );
      expect((await CardInvoiceRepository.getPurchaseLock(nov!.id)).locked).toBe(false);
    });

    it('lançar uma nova compra numa fatura paga reabre o saldo a pagar', async () => {
      await payAll();
      await purchase('2026-10-20', 1000, 'Esquecida');
      const inv = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2026-11-04');
      expect(inv.to_pay_cents).toBe(1000);
      expect(inv.status).toBe('closed');
    });
  });

  describe('pagamentos na lista de Transações', () => {
    const {
      buildDaySections,
      filterCardPayments,
      formatPaymentSubtitle,
    } = require('@/utils/transactionList');

    it('lista os pagamentos do mês pela data do pagamento, com o nome do cartão', async () => {
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 6000,
        paid_date: '2026-11-03',
      });
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 9000,
        paid_date: '2026-12-02',
      });

      const nov = await CardInvoiceRepository.listPaymentsByMonth('2026-11');
      expect(nov).toHaveLength(1);
      expect(nov[0]).toMatchObject({
        card_id: cardId,
        card_name: 'Nubank',
        invoice_month: '2026-10',
        amount_cents: 6000,
        paid_date: '2026-11-03',
      });
      expect(formatPaymentSubtitle(nov[0])).toBe('Nubank • fatura de out/2026');

      expect(await CardInvoiceRepository.listPaymentsByMonth('2026-10')).toEqual([]);
      expect(await CardInvoiceRepository.listPaymentsByMonth('2026-12')).toHaveLength(1);
    });

    it('a lista junta transações e pagamentos do mês na ordem das datas', async () => {
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 2000,
        date: '2026-11-10',
      });
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-05',
      });

      const transactions = await TransactionRepository.list({ month: '2026-11' });
      const payments = await CardInvoiceRepository.listPaymentsByMonth('2026-11');
      const sections = buildDaySections(transactions, payments);

      expect(sections.map((s: any) => s.date)).toEqual(['2026-11-10', '2026-11-05']);
      // Total do dia: despesa da conta no dia 10; só o pagamento no dia 5
      expect(sections[0].totalDayCents).toBe(-2000);
      expect(sections[1].totalDayCents).toBe(-15000);
    });

    it('o pagamento nunca aparece em Despesas, em Receitas nem com categoria escolhida', async () => {
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-05',
      });
      const payments = await CardInvoiceRepository.listPaymentsByMonth('2026-11');
      const base = { categoryId: null, search: '' };

      expect(filterCardPayments(payments, { ...base, type: 'all' })).toHaveLength(1);
      expect(filterCardPayments(payments, { ...base, type: 'expense' })).toEqual([]);
      expect(filterCardPayments(payments, { ...base, type: 'income' })).toEqual([]);
      expect(
        filterCardPayments(payments, { type: 'all', categoryId: 'cat-food', search: '' })
      ).toEqual([]);
      expect(filterCardPayments(payments, { ...base, type: 'all', search: 'nubank' })).toHaveLength(1);

      // E o pagamento não vira transação: o filtro Despesas do banco não o enxerga
      const expenses = await TransactionRepository.list({ month: '2026-11', type: 'expense' });
      expect(expenses).toEqual([]);
    });

    it('a linha de pagamento abre a fatura do cartão e do mês certos', async () => {
      const other = await CardRepository.create({
        name: 'PiBank',
        limit_cents: 50000,
        closing_day: 10,
        due_day: 20,
      });
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 4000,
        date: '2026-10-05',
        card_id: other.id,
      });
      await CardInvoiceRepository.payInvoice({
        card_id: other.id,
        invoice_month: '2026-10',
        amount_cents: 4000,
        paid_date: '2026-11-03',
      });

      const [payment] = await CardInvoiceRepository.listPaymentsByMonth('2026-11');
      // A tela abre a fatura com estes dois valores
      const invoice = await CardInvoiceRepository.getInvoice(
        payment.card_id,
        payment.invoice_month,
        '2026-11-04'
      );
      expect(invoice.card_name).toBe('PiBank');
      expect(invoice.invoice_month).toBe('2026-10');
      expect(invoice.payments.map((p: any) => p.id)).toEqual([payment.id]);
    });

    it('o pagamento não altera orçamento, relatórios nem a lista de despesas', async () => {
      await BudgetRepository.upsert({
        category_id: 'cat-food',
        month: '2026-11',
        limit_cents: 50000,
      });
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 2000,
        date: '2026-11-10',
      });
      const budgetBefore = (await BudgetRepository.getByMonthWithUsage('2026-11'))[0].spent_cents;
      const summaryBefore = await ReportRepository.getMonthlySummary('2026-11');
      const slicesBefore = await ReportRepository.getExpensesByCategory('2026-11');
      const cashflowBefore = await ReportRepository.getLastSixMonthsCashflow('2026-11');

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-12',
      });

      expect((await BudgetRepository.getByMonthWithUsage('2026-11'))[0].spent_cents).toBe(budgetBefore);
      const summaryAfter = await ReportRepository.getMonthlySummary('2026-11');
      expect(summaryAfter.total_expense_cents).toBe(summaryBefore.total_expense_cents);
      expect(summaryAfter.top_expense_category).toEqual(summaryBefore.top_expense_category);
      expect(await ReportRepository.getExpensesByCategory('2026-11')).toEqual(slicesBefore);
      expect(await ReportRepository.getLastSixMonthsCashflow('2026-11')).toEqual(cashflowBefore);
    });
  });

  describe('limpar dados', () => {
    it('limpar todos os dados também apaga pagamentos e cartões, sem deixar saldo negativo', async () => {
      const { BackupRepository } = require('../BackupRepository');
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 15000,
        paid_date: '2026-11-03',
      });

      await BackupRepository.clearAllData();

      expect(await ReportRepository.getAvailableAccountBalance()).toBe(0);
      const cards = await mockDb.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM credit_cards;`
      );
      const payments = await mockDb.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM card_payments;`
      );
      expect(cards?.n).toBe(0);
      expect(payments?.n).toBe(0);
    });
  });

  describe('exclusão do cartão', () => {
    it('um cartão com pagamentos continua bloqueado para apagar', async () => {
      const lone = await CardRepository.create({
        name: 'Só pagamento',
        limit_cents: 10000,
        closing_day: 10,
        due_day: 20,
      });
      await mockDb.runAsync(
        `INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
         VALUES ('pay-x', ?, '2026-10', 1000, '2026-10-20', '2026-10-20T10:00:00Z');`,
        [lone.id]
      );
      await expect(CardRepository.delete(lone.id)).rejects.toMatchObject({
        code: 'CARD_IN_USE',
      });
      // Arquivar continua possível
      expect((await CardRepository.archive(lone.id)).archived).toBe(1);
    });
  });
});
