/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `inst-uuid-${++idCounter}`,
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
const { CardRepository } = require('../CardRepository');
const { CardInvoiceRepository } = require('../CardInvoiceRepository');
const {
  InstallmentRepository,
  PAID_INSTALLMENTS_MONEY_MESSAGE,
  PAID_INSTALLMENT_DELETE_MESSAGE,
} = require('../InstallmentRepository');

function createSqliteAdapter(): SQLite.SQLiteDatabase {
  const syncDb = new DatabaseSync(':memory:');
  syncDb.exec('PRAGMA foreign_keys = ON;');
  syncDb.exec(migration001Initial.upSql);
  syncDb.exec(migration002Recurring.upSql);
  syncDb.exec(migration003CreditCards.upSql);
  syncDb.exec(migration004RecurringCards.upSql);

  const adapter: any = {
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
  return adapter as SQLite.SQLiteDatabase;
}

describe('Parcelamento no cartão', () => {
  let cardId: string;

  const create = (overrides: Record<string, unknown> = {}) =>
    InstallmentRepository.createGroup({
      card_id: cardId,
      category_id: 'cat-food',
      description: 'Notebook',
      total_cents: 60000,
      installments: 3,
      date: '2026-10-20',
      ...overrides,
    });

  const parcelRows = () =>
    mockDb.getAllAsync<any>(
      `SELECT * FROM transactions WHERE installment_group_id IS NOT NULL ORDER BY installment_no ASC;`
    );

  beforeEach(async () => {
    mockDb = createSqliteAdapter();
    await mockDb.execAsync(`
      INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
        ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
        ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z'),
        ('cat-tech', 'Tecnologia', 'Laptop', '#3B82F6', 'expense', 0, '2026-01-01T00:00:00Z');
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
  });

  describe('criação', () => {
    it('grava N parcelas ligadas pelo mesmo grupo, com valor, data e fatura certos', async () => {
      const created = await create({ total_cents: 10000 });
      expect(created).toHaveLength(3);

      const rows = await parcelRows();
      expect(rows.map((r: any) => r.amount_cents)).toEqual([3334, 3333, 3333]);
      expect(rows.map((r: any) => r.date)).toEqual(['2026-10-20', '2026-11-20', '2026-12-20']);
      expect(rows.map((r: any) => r.installment_no)).toEqual([1, 2, 3]);
      expect(new Set(rows.map((r: any) => r.installment_total))).toEqual(new Set([3]));
      expect(new Set(rows.map((r: any) => r.installment_group_id)).size).toBe(1);
      expect(new Set(rows.map((r: any) => r.card_id))).toEqual(new Set([cardId]));
      expect(rows.every((r: any) => r.type === 'expense')).toBe(true);

      // Cada parcela cai na fatura pela regra de fechamento (fecha dia 25)
      for (const [month, cents] of [
        ['2026-10', 3334],
        ['2026-11', 3333],
        ['2026-12', 3333],
      ] as const) {
        const inv = await CardInvoiceRepository.getInvoice(cardId, month, '2026-10-21');
        expect(inv.total_cents).toBe(cents);
        expect(inv.purchases).toHaveLength(1);
      }
    });

    it('a parcela depois do fechamento começa na fatura seguinte', async () => {
      await create({ total_cents: 30000, date: '2026-10-26' });
      const rows = await parcelRows();
      expect(rows.map((r: any) => r.date)).toEqual(['2026-10-26', '2026-11-26', '2026-12-26']);
      const nov = await CardInvoiceRepository.getInvoice(cardId, '2026-11', '2026-10-27');
      expect(nov.purchases.map((p: any) => p.installment_no)).toEqual([1]);
    });

    it('recusa menos de 2 ou mais de 24 parcelas, cartão arquivado e cartão inexistente', async () => {
      await expect(create({ installments: 1 })).rejects.toThrow(/de 2 a 24/);
      await expect(create({ installments: 25 })).rejects.toThrow(/de 2 a 24/);
      await expect(create({ card_id: 'nao-existe' })).rejects.toThrow(/Cartão não encontrado/);
      expect(await parcelRows()).toHaveLength(0);

      await create({ total_cents: 24000, installments: 24 });
      expect(await parcelRows()).toHaveLength(24);

      await CardRepository.archive(cardId);
      await expect(create()).rejects.toThrow(/arquivado/);
    });

    it('é atômica: uma falha no meio não deixa parcela solta', async () => {
      const original = mockDb.runAsync.bind(mockDb);
      let inserts = 0;
      (mockDb as any).runAsync = async (sql: string, params: any[] = []) => {
        if (sql.includes('INSERT INTO transactions')) {
          inserts += 1;
          if (inserts === 3) throw new Error('falha simulada na terceira parcela');
        }
        return original(sql, params);
      };

      await expect(create({ installments: 5, total_cents: 50000 })).rejects.toThrow(
        /falha simulada/
      );
      (mockDb as any).runAsync = original;

      expect(inserts).toBe(3);
      expect(await parcelRows()).toHaveLength(0);
      const all = await mockDb.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions;`);
      expect(all?.n).toBe(1); // só a receita
    });
  });

  describe('limite, saldo, orçamento e relatórios', () => {
    it('o limite reserva o total da compra, inclusive as parcelas de faturas futuras', async () => {
      await create({ total_cents: 60000 });
      const [overview] = await CardInvoiceRepository.getOverviews('2026-10-21');
      expect(overview.open_cents).toBe(60000);
      expect(overview.available_cents).toBe(40000);
      expect(overview.usage_percent).toBe(60);
      // Parcelas com data depois de hoje (20/11 e 20/12)
      expect(overview.committed_installments_cents).toBe(40000);

      expect(await CardInvoiceRepository.getOpenCents(cardId)).toBe(60000);
    });

    it('pagar a primeira fatura libera só a parte dela e reduz o comprometido', async () => {
      await create({ total_cents: 60000 });
      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents: 20000,
        paid_date: '2026-11-03',
      });
      const [overview] = await CardInvoiceRepository.getOverviews('2026-11-04');
      expect(overview.open_cents).toBe(40000);
      expect(overview.available_cents).toBe(60000);
      // As de 20/11 e 20/12 continuam em faturas não pagas
      expect(overview.committed_installments_cents).toBe(40000);

      await CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-11',
        amount_cents: 20000,
        paid_date: '2026-11-21',
      });
      const [after] = await CardInvoiceRepository.getOverviews('2026-11-22');
      expect(after.open_cents).toBe(20000);
      expect(after.committed_installments_cents).toBe(20000); // só a de 20/12
    });

    it('o saldo da conta não muda por causa das parcelas', async () => {
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);
      await create({ total_cents: 60000 });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);
    });

    it('orçamento e relatórios contam cada parcela no mês da sua data, com o valor da parcela', async () => {
      await create({ total_cents: 60000 });
      for (const month of ['2026-10', '2026-11', '2026-12']) {
        await BudgetRepository.upsert({ category_id: 'cat-food', month, limit_cents: 50000 });
        const [budget] = await BudgetRepository.getByMonthWithUsage(month);
        expect(budget.spent_cents).toBe(20000);

        const summary = await ReportRepository.getMonthlySummary(month);
        expect(summary.total_expense_cents).toBe(20000);
        expect(summary.card_expense_cents).toBe(20000);
        // Nada saiu da conta: o saldo líquido do mês só tem a receita de outubro
        expect(summary.balance_cents).toBe(month === '2026-10' ? 100000 : 0);

        const slices = await ReportRepository.getExpensesByCategory(month);
        expect(slices[0].total_cents).toBe(20000);
      }
      const jan = await ReportRepository.getMonthlySummary('2027-01');
      expect(jan.total_expense_cents).toBe(0);

      const cashflow = await ReportRepository.getLastSixMonthsCashflow('2026-12');
      const byMonth = Object.fromEntries(cashflow.map((p: any) => [p.month, p.expense_cents]));
      expect(byMonth['2026-10']).toBe(20000);
      expect(byMonth['2026-11']).toBe(20000);
      expect(byMonth['2026-12']).toBe(20000);
    });

    it('a Home pode esconder as parcelas futuras', async () => {
      await create({ total_cents: 60000 });
      const all = await TransactionRepository.list({});
      expect(all.filter((t: any) => t.installment_group_id)).toHaveLength(3);

      const home = await TransactionRepository.list({
        hideFutureInstallmentsAfter: '2026-10-21',
      });
      const installments = home.filter((t: any) => t.installment_group_id);
      expect(installments).toHaveLength(1);
      expect(installments[0].installment_no).toBe(1);
      // A receita (sem parcela) continua aparecendo
      expect(home.some((t: any) => t.type === 'income')).toBe(true);
    });

    it('a lista traz a marca e o nome do cartão', async () => {
      await create({ total_cents: 60000 });
      const list = await TransactionRepository.list({ month: '2026-11' });
      const parcel = list.find((t: any) => t.installment_group_id);
      expect(parcel.installment_no).toBe(2);
      expect(parcel.installment_total).toBe(3);
      expect(parcel.card_name).toBe('Nubank');
    });
  });

  describe('editar', () => {
    it('só esta parcela: muda descrição e categoria apenas dela', async () => {
      const [, second] = await create();
      const result = await InstallmentRepository.updateGroup({
        transaction_id: second.id,
        scope: 'single',
        category_id: 'cat-tech',
        description: 'Notebook novo',
      });
      expect(result.updated).toBe(1);
      const rows = await parcelRows();
      expect(rows.map((r: any) => r.category_id)).toEqual(['cat-food', 'cat-tech', 'cat-food']);
      expect(rows.map((r: any) => r.description)).toEqual(['Notebook', 'Notebook novo', 'Notebook']);
    });

    it('esta e as seguintes: muda da parcela aberta em diante', async () => {
      const [, second] = await create();
      const result = await InstallmentRepository.updateGroup({
        transaction_id: second.id,
        scope: 'following',
        category_id: 'cat-tech',
        description: 'Notebook',
      });
      expect(result.updated).toBe(2);
      const rows = await parcelRows();
      expect(rows.map((r: any) => r.category_id)).toEqual(['cat-food', 'cat-tech', 'cat-tech']);
    });

    it('todas as parcelas: muda o grupo inteiro', async () => {
      const [first] = await create();
      const result = await InstallmentRepository.updateGroup({
        transaction_id: first.id,
        scope: 'all',
        category_id: 'cat-tech',
        description: 'Computador',
      });
      expect(result.updated).toBe(3);
      const rows = await parcelRows();
      expect(new Set(rows.map((r: any) => r.category_id))).toEqual(new Set(['cat-tech']));
      expect(new Set(rows.map((r: any) => r.description))).toEqual(new Set(['Computador']));
    });

    it('regera o grupo no modo todas: novo total, novas datas, mesma identidade das parcelas', async () => {
      const created = await create({ total_cents: 10000 });
      const idsBefore = created.map((p: any) => p.id);

      await InstallmentRepository.updateGroup({
        transaction_id: created[1].id,
        scope: 'all',
        category_id: 'cat-food',
        description: 'Notebook',
        money: { total_cents: 10001, date: '2026-10-31', card_id: cardId },
      });

      const rows = await parcelRows();
      expect(rows.map((r: any) => r.id)).toEqual(idsBefore);
      // 100,01 em 3x: 33,34 / 33,33 / 33,33
      expect(rows.map((r: any) => r.amount_cents)).toEqual([3335, 3333, 3333]);
      expect(rows.map((r: any) => r.date)).toEqual(['2026-10-31', '2026-11-30', '2026-12-31']);
      // Cada parcela vai para a fatura pela nova data e pelo fechamento (dia 25):
      // 31/10 -> nov, 30/11 -> dez, 31/12 -> jan
      for (const [month, no, cents] of [
        ['2026-11', 1, 3335],
        ['2026-12', 2, 3333],
        ['2027-01', 3, 3333],
      ] as const) {
        const inv = await CardInvoiceRepository.getInvoice(cardId, month, '2027-02-01');
        expect(inv.purchases.map((p: any) => p.installment_no)).toEqual([no]);
        expect(inv.total_cents).toBe(cents);
      }
      const oct = await CardInvoiceRepository.getInvoice(cardId, '2026-10', '2027-02-01');
      expect(oct.total_cents).toBe(0);
    });

    it('regerar pode trocar o cartão do grupo todo', async () => {
      const other = await CardRepository.create({
        name: 'Outro cartão',
        limit_cents: 80000,
        closing_day: 10,
        due_day: 20,
      });
      const created = await create();
      await InstallmentRepository.updateGroup({
        transaction_id: created[0].id,
        scope: 'all',
        category_id: 'cat-food',
        description: 'Notebook',
        money: { total_cents: 60000, date: '2026-10-20', card_id: other.id },
      });
      const rows = await parcelRows();
      expect(new Set(rows.map((r: any) => r.card_id))).toEqual(new Set([other.id]));
    });

    it('valor, data e cartão não mudam nos modos só esta e esta e as seguintes', async () => {
      const [first] = await create();
      for (const scope of ['single', 'following'] as const) {
        await expect(
          InstallmentRepository.updateGroup({
            transaction_id: first.id,
            scope,
            category_id: 'cat-food',
            description: 'Notebook',
            money: { total_cents: 90000, date: '2026-10-20', card_id: cardId },
          })
        ).rejects.toThrow(/só podem mudar no modo Todas/);
      }
      expect((await parcelRows()).map((r: any) => r.amount_cents)).toEqual([20000, 20000, 20000]);
    });

    it('enviar os mesmos valores no modo só esta não é uma mudança', async () => {
      const [first] = await create();
      await expect(
        InstallmentRepository.updateGroup({
          transaction_id: first.id,
          scope: 'single',
          category_id: 'cat-tech',
          description: 'Notebook',
          money: { total_cents: 60000, date: '2026-10-20', card_id: cardId },
        })
      ).resolves.toEqual({ updated: 1 });
    });

    it('com parcela excluída não dá para recalcular', async () => {
      const [first, , third] = await create();
      await InstallmentRepository.deleteGroup({ transaction_id: third.id, scope: 'single' });
      await expect(
        InstallmentRepository.updateGroup({
          transaction_id: first.id,
          scope: 'all',
          category_id: 'cat-food',
          description: 'Notebook',
          money: { total_cents: 90000, date: '2026-10-20', card_id: cardId },
        })
      ).rejects.toThrow(/parcelas excluídas/);
    });

    it('a edição comum bloqueia mudar valor, data ou cartão de uma parcela, mas aceita descrição', async () => {
      const [first] = await create();
      const base = {
        id: first.id,
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 20000,
        description: 'Notebook',
        date: '2026-10-20',
        card_id: cardId,
      };
      await expect(
        TransactionRepository.update({ ...base, amount_cents: 1 })
      ).rejects.toThrow(/edição do parcelamento/);
      await expect(
        TransactionRepository.update({ ...base, date: '2026-10-21' })
      ).rejects.toThrow(/edição do parcelamento/);
      await expect(
        TransactionRepository.update({ ...base, card_id: null })
      ).rejects.toThrow(/edição do parcelamento/);
      const ok = await TransactionRepository.update({ ...base, description: 'Outra' });
      expect(ok.description).toBe('Outra');
    });
  });

  describe('excluir', () => {
    it('só esta parcela: o total do grupo fica diferente', async () => {
      const [first] = await create();
      const result = await InstallmentRepository.deleteGroup({
        transaction_id: first.id,
        scope: 'single',
      });
      expect(result).toEqual({ deleted: 1, skipped: 0 });
      const view = await InstallmentRepository.getGroup(first.installment_group_id);
      expect(view.parcels).toHaveLength(2);
      expect(view.total_cents).toBe(40000);
      expect(view.complete).toBe(false);
      expect(view.installments_total).toBe(3);
    });

    it('esta e as seguintes: apaga da parcela aberta em diante', async () => {
      const [, second] = await create();
      const result = await InstallmentRepository.deleteGroup({
        transaction_id: second.id,
        scope: 'following',
      });
      expect(result).toEqual({ deleted: 2, skipped: 0 });
      expect((await parcelRows()).map((r: any) => r.installment_no)).toEqual([1]);
    });

    it('todas as parcelas: apaga o grupo inteiro', async () => {
      const [first] = await create();
      const result = await InstallmentRepository.deleteGroup({
        transaction_id: first.id,
        scope: 'all',
      });
      expect(result).toEqual({ deleted: 3, skipped: 0 });
      expect(await parcelRows()).toHaveLength(0);
    });

    it('um cartão com parcelas continua bloqueado para apagar', async () => {
      await create();
      await expect(CardRepository.delete(cardId)).rejects.toMatchObject({ code: 'CARD_IN_USE' });
    });

    it('apagar todas as parcelas libera o cartão', async () => {
      const [first] = await create();
      await InstallmentRepository.deleteGroup({ transaction_id: first.id, scope: 'all' });
      await CardRepository.delete(cardId);
      expect(await CardRepository.getById(cardId)).toBeNull();
    });
  });

  describe('backup versão 3 (etapa 7)', () => {
    it('restaurar um backup mantém as parcelas no cartão e o saldo igual', async () => {
      const { BackupRepository } = require('../BackupRepository');
      const { validateBackupPayload } = require('@/utils/backup');

      await create({ total_cents: 60000 });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);

      const payload = await BackupRepository.exportBackupData();
      const validated = validateBackupPayload(JSON.parse(JSON.stringify(payload)));
      expect(validated.valid).toBe(true);
      await BackupRepository.importBackupData(validated.payload);

      // As três parcelas voltam com cartão, grupo e número da parcela
      const restored = await mockDb.getAllAsync<any>(
        `SELECT card_id, installment_group_id, installment_no FROM transactions WHERE type = 'expense' ORDER BY installment_no;`
      );
      expect(restored).toHaveLength(3);
      expect(restored.every((r: any) => r.card_id === cardId && r.installment_group_id !== null)).toBe(
        true
      );
      expect(restored.map((r: any) => r.installment_no)).toEqual([1, 2, 3]);
      // O saldo continua igual: compras no cartão só descontam quando a fatura é paga
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);
    });
  });

  describe('fatura paga', () => {
    const payFirstInvoice = (amount_cents = 20000) =>
      CardInvoiceRepository.payInvoice({
        card_id: cardId,
        invoice_month: '2026-10',
        amount_cents,
        paid_date: '2026-11-03',
      });

    it('marca a parcela como travada e informa o grupo', async () => {
      const [first] = await create();
      await payFirstInvoice();
      const view = await InstallmentRepository.getGroup(first.installment_group_id);
      expect(view.any_locked).toBe(true);
      expect(view.parcels.map((p: any) => p.locked)).toEqual([true, false, false]);
      expect((await CardInvoiceRepository.getPurchaseLock(first.id)).locked).toBe(true);
    });

    it('bloqueia excluir a própria parcela paga, em qualquer modo', async () => {
      const [first] = await create();
      await payFirstInvoice();
      for (const scope of ['single', 'following', 'all'] as const) {
        await expect(
          InstallmentRepository.deleteGroup({ transaction_id: first.id, scope })
        ).rejects.toThrow(PAID_INSTALLMENT_DELETE_MESSAGE);
      }
      expect(await parcelRows()).toHaveLength(3);
    });

    it('nos modos seguintes e todas, exclui só as não pagas e diz quantas ficaram de fora', async () => {
      const [first, second] = await create();
      await payFirstInvoice();

      const all = await InstallmentRepository.deleteGroup({
        transaction_id: second.id,
        scope: 'all',
      });
      expect(all).toEqual({ deleted: 2, skipped: 1 });
      expect((await parcelRows()).map((r: any) => r.id)).toEqual([first.id]);
    });

    it('esta e as seguintes a partir de uma parcela livre mantém a parcela paga anterior', async () => {
      await create({ installments: 4, total_cents: 40000 });
      await payFirstInvoice(10000); // paga a fatura da parcela 1 (R$ 100,00)
      const rows = await parcelRows();
      const result = await InstallmentRepository.deleteGroup({
        transaction_id: rows[1].id,
        scope: 'following',
      });
      expect(result).toEqual({ deleted: 3, skipped: 0 });
      const left = await parcelRows();
      expect(left.map((r: any) => r.installment_no)).toEqual([1]);
    });

    it('descrição e categoria ainda mudam em todas, inclusive na parcela paga', async () => {
      const [, second] = await create();
      await payFirstInvoice();
      const result = await InstallmentRepository.updateGroup({
        transaction_id: second.id,
        scope: 'all',
        category_id: 'cat-tech',
        description: 'Renomeado',
      });
      expect(result.updated).toBe(3);
      expect(new Set((await parcelRows()).map((r: any) => r.description))).toEqual(
        new Set(['Renomeado'])
      );
    });

    it('com parcela paga, valor, data e cartão não regeram o grupo', async () => {
      const [first] = await create();
      await payFirstInvoice();
      await expect(
        InstallmentRepository.updateGroup({
          transaction_id: first.id,
          scope: 'all',
          category_id: 'cat-food',
          description: 'Notebook',
          money: { total_cents: 90000, date: '2026-10-20', card_id: cardId },
        })
      ).rejects.toThrow(PAID_INSTALLMENTS_MONEY_MESSAGE);
      expect((await parcelRows()).map((r: any) => r.amount_cents)).toEqual([20000, 20000, 20000]);
    });

    it('desfazer o pagamento libera de novo', async () => {
      const [first] = await create();
      const payment = await payFirstInvoice();
      await CardInvoiceRepository.undoPayment(payment.id);
      const result = await InstallmentRepository.deleteGroup({
        transaction_id: first.id,
        scope: 'single',
      });
      expect(result).toEqual({ deleted: 1, skipped: 0 });
    });
  });
});
