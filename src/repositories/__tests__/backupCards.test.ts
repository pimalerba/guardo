/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `bk-uuid-${++idCounter}`,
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
const { InstallmentRepository } = require('../InstallmentRepository');
const { BackupRepository } = require('../BackupRepository');
const { validateBackupPayload } = require('@/utils/backup');

const TODAY = '2026-11-10';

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

/** Tudo o que as telas mostram: saldo, limite, faturas, orçamento, relatórios, metas. */
async function takeSnapshot() {
  const cards = await mockDb.getAllAsync<any>(`SELECT id FROM credit_cards ORDER BY id ASC;`);
  const months = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'];
  const invoices: Record<string, unknown> = {};
  for (const c of cards) {
    for (const m of months) {
      invoices[`${c.id}/${m}`] = await CardInvoiceRepository.getInvoice(c.id, m, TODAY);
    }
  }
  const reports: Record<string, unknown> = {};
  for (const m of ['2026-09', '2026-10', '2026-11', '2026-12']) {
    reports[m] = {
      summary: await ReportRepository.getMonthlySummary(m),
      byCategory: await ReportRepository.getExpensesByCategory(m),
      budgets: await BudgetRepository.getByMonthWithUsage(m),
      payments: await CardInvoiceRepository.listPaymentsByMonth(m),
    };
  }
  return {
    balance: await ReportRepository.getAvailableAccountBalance(),
    cards: await CardRepository.list(),
    overviews: await CardInvoiceRepository.getOverviews(TODAY),
    upcoming: await CardInvoiceRepository.listUpcoming(TODAY, 60),
    invoices,
    reports,
    cashflow: await ReportRepository.getLastSixMonthsCashflow('2026-12'),
    goals: await GoalRepository.getAllWithProgress(),
    transactions: await mockDb.getAllAsync<any>(`SELECT * FROM transactions ORDER BY id ASC;`),
    rules: await mockDb.getAllAsync<any>(`SELECT * FROM recurring_rules ORDER BY id ASC;`),
  };
}

/** Cópia exata das tabelas (sem passar pelas regras de tela), para provar "nada mudou". */
async function rawTables() {
  const tables = [
    'categories',
    'recurring_rules',
    'credit_cards',
    'transactions',
    'card_payments',
    'budgets',
    'goals',
    'goal_contributions',
  ];
  const out: Record<string, unknown[]> = {};
  for (const t of tables) {
    out[t] = await mockDb.getAllAsync<any>(`SELECT * FROM ${t} ORDER BY id ASC;`);
  }
  return out;
}

const roundTripThroughJson = (payload: unknown) => JSON.parse(JSON.stringify(payload));

describe('Backup versão 3 (cartões, parcelas e pagamentos)', () => {
  let cardA: any;
  let cardB: any;

  beforeEach(async () => {
    idCounter = 0;
    mockDb = createSqliteAdapter();
    await mockDb.execAsync(`
      INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
        ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
        ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z'),
        ('cat-tech', 'Tecnologia', 'Laptop', '#3B82F6', 'expense', 0, '2026-01-01T00:00:00Z');
      INSERT INTO recurring_rules (id, category_id, type, amount_cents, description, frequency, day_of_month, weekday, start_date, is_active, created_at)
        VALUES ('rule-1', 'cat-food', 'expense', 5000, 'Assinatura', 'monthly', 10, NULL, '2026-01-10', 1, '2026-01-01');
    `);

    cardA = await CardRepository.create({
      name: 'Nubank',
      limit_cents: 1000000,
      closing_day: 25,
      due_day: 5,
    });
    cardB = await CardRepository.create({
      name: 'Cartão Antigo',
      limit_cents: 300000,
      closing_day: 10,
      due_day: 17,
    });

    await TransactionRepository.create({
      category_id: 'cat-in',
      type: 'income',
      amount_cents: 1000000,
      date: '2026-10-01',
    });
    // Despesa na conta, com regra recorrente
    await mockDb.runAsync(
      `INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, recurring_rule_id, occurrence_date)
       VALUES ('tx-rec', 'cat-food', 'expense', 5000, 'Assinatura', '2026-10-10', '2026-10-10', 'rule-1', '2026-10-10');`
    );
    await TransactionRepository.create({
      category_id: 'cat-food',
      type: 'expense',
      amount_cents: 12000,
      description: 'Mercado',
      date: '2026-10-12',
    });
    // Compra à vista no cartão e compras parceladas
    await TransactionRepository.create({
      category_id: 'cat-tech',
      type: 'expense',
      amount_cents: 45000,
      description: 'Teclado',
      date: '2026-10-20',
      card_id: cardA.id,
    });
    await InstallmentRepository.createGroup({
      card_id: cardA.id,
      category_id: 'cat-tech',
      description: 'Notebook',
      total_cents: 100000,
      installments: 3,
      date: '2026-10-28',
    });
    await InstallmentRepository.createGroup({
      card_id: cardB.id,
      category_id: 'cat-food',
      description: 'Geladeira',
      total_cents: 60001,
      installments: 4,
      date: '2026-09-05',
    });
    // Pagamento parcial de fatura (a fatura de outubro do cartão A)
    await CardInvoiceRepository.payInvoice({
      card_id: cardA.id,
      invoice_month: '2026-10',
      amount_cents: 20000,
      paid_date: '2026-11-03',
    });
    await CardRepository.archive(cardB.id);

    await BudgetRepository.upsert({ category_id: 'cat-food', month: '2026-10', limit_cents: 80000 });
    await BudgetRepository.upsert({ category_id: 'cat-tech', month: '2026-11', limit_cents: 50000 });

    const goal = await GoalRepository.create({
      name: 'Viagem',
      icon: 'Plane',
      target_cents: 500000,
    });
    await GoalRepository.addContribution({
      goal_id: goal.id,
      amount_cents: 150000,
      date: '2026-10-15',
    });
    await GoalRepository.addContribution({
      goal_id: goal.id,
      amount_cents: -20000,
      date: '2026-10-20',
    });
  });

  describe('formato do arquivo exportado', () => {
    it('exporta a versão 3 com exatamente os campos esperados', async () => {
      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());

      expect(Object.keys(backup).sort()).toEqual(['app', 'data', 'exported_at', 'version']);
      expect(backup.app).toBe('Guardô');
      expect(backup.version).toBe(3);
      expect(Object.keys(backup.data).sort()).toEqual([
        'budgets',
        'card_payments',
        'categories',
        'credit_cards',
        'goal_contributions',
        'goals',
        'recurring_rules',
        'transactions',
      ]);

      const keys = (row: object) => Object.keys(row).sort();
      expect(keys(backup.data.credit_cards[0])).toEqual(
        ['archived', 'closing_day', 'created_at', 'due_day', 'id', 'limit_cents', 'name'].sort()
      );
      expect(keys(backup.data.card_payments[0])).toEqual(
        ['amount_cents', 'card_id', 'created_at', 'id', 'invoice_month', 'paid_date'].sort()
      );
      expect(keys(backup.data.transactions[0])).toEqual(
        [
          'amount_cents',
          'card_id',
          'category_id',
          'created_at',
          'date',
          'description',
          'id',
          'installment_group_id',
          'installment_no',
          'installment_total',
          'occurrence_date',
          'recurring_rule_id',
          'type',
        ].sort()
      );
      expect(keys(backup.data.categories[0])).toEqual(
        ['color', 'created_at', 'icon', 'id', 'is_default', 'name', 'type'].sort()
      );
      expect(keys(backup.data.recurring_rules[0])).toEqual(
        [
          'amount_cents',
          'card_id',
          'category_id',
          'created_at',
          'day_of_month',
          'description',
          'end_date',
          'frequency',
          'id',
          'is_active',
          'start_date',
          'type',
          'weekday',
        ].sort()
      );
      expect(keys(backup.data.budgets[0])).toEqual(['category_id', 'id', 'limit_cents', 'month']);
      expect(keys(backup.data.goals[0])).toEqual(
        ['created_at', 'deadline', 'icon', 'id', 'name', 'target_cents'].sort()
      );
      expect(keys(backup.data.goal_contributions[0])).toEqual(
        ['amount_cents', 'created_at', 'date', 'goal_id', 'id'].sort()
      );

      // Todas as linhas de cada tabela têm as mesmas chaves e o arquivo passa na validação
      for (const tx of backup.data.transactions) {
        expect(keys(tx)).toEqual(keys(backup.data.transactions[0]));
      }
      expect(backup.data.credit_cards).toHaveLength(2);
      expect(backup.data.card_payments).toHaveLength(1);
      expect(validateBackupPayload(backup).valid).toBe(true);
    });

    it('preserva cartão arquivado, grupo de parcelas e data do pagamento no arquivo', async () => {
      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());
      const archived = backup.data.credit_cards.find((c: any) => c.id === cardB.id);
      expect(archived.archived).toBe(1);
      const parcels = backup.data.transactions.filter((t: any) => t.installment_group_id);
      expect(parcels).toHaveLength(7);
      expect(new Set(parcels.map((p: any) => p.installment_group_id)).size).toBe(2);
      expect(backup.data.card_payments[0].paid_date).toBe('2026-11-03');
    });
  });

  describe('ida e volta', () => {
    it('exporta, apaga tudo e importa: saldo, limite, faturas, orçamento e relatórios idênticos', async () => {
      const before = await takeSnapshot();
      const rawBefore = await rawTables();
      expect(before.balance).toBeLessThan(1000000); // há gastos, pagamentos e cofrinho

      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());
      const validated = validateBackupPayload(backup);
      expect(validated.valid).toBe(true);

      await BackupRepository.clearAllData();
      const cleared = await mockDb.getFirstAsync<any>(`SELECT COUNT(*) AS n FROM credit_cards;`);
      expect(cleared.n).toBe(0);
      const payments = await mockDb.getFirstAsync<any>(`SELECT COUNT(*) AS n FROM card_payments;`);
      expect(payments.n).toBe(0);

      await BackupRepository.importBackupData(validated.payload);

      expect(await takeSnapshot()).toEqual(before);
      const rawAfter = await rawTables();
      // As categorias padrão do seed podem acrescentar linhas; o resto é idêntico
      for (const table of Object.keys(rawBefore)) {
        if (table === 'categories') continue;
        expect(rawAfter[table]).toEqual(rawBefore[table]);
      }
    });

    it('importar sobre um banco com outros cartões e pagamentos troca tudo, sem sobras', async () => {
      const before = await takeSnapshot();
      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());

      // Estado diferente no aparelho: mais um cartão com compra e pagamento
      const extra = await CardRepository.create({
        name: 'Extra',
        limit_cents: 100000,
        closing_day: 1,
        due_day: 8,
      });
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 7000,
        date: '2026-10-02',
        card_id: extra.id,
      });
      await CardInvoiceRepository.payInvoice({
        card_id: extra.id,
        invoice_month: '2026-11', // fecha no dia 1: a compra de 02/10 cai na fatura de novembro
        amount_cents: 7000,
        paid_date: '2026-11-01',
      });

      await BackupRepository.importBackupData(validateBackupPayload(backup).payload);

      const ids = await mockDb.getAllAsync<any>(`SELECT id FROM credit_cards ORDER BY id;`);
      expect(ids.map((c: any) => c.id)).toEqual([cardA.id, cardB.id].sort());
      expect(await takeSnapshot()).toEqual(before);
    });

    it('restaura a parcela como parcela: o saldo não muda (R$ 1.000 continuam R$ 1.000)', async () => {
      // Cenário simples da etapa 5: renda de R$ 1.000 e uma compra parcelada de R$ 600
      await mockDb.execAsync(`
        DELETE FROM card_payments; DELETE FROM goal_contributions; DELETE FROM goals;
        DELETE FROM budgets; DELETE FROM transactions; DELETE FROM credit_cards;
      `);
      const card = await CardRepository.create({
        name: 'Único',
        limit_cents: 100000,
        closing_day: 25,
        due_day: 5,
      });
      await TransactionRepository.create({
        category_id: 'cat-in',
        type: 'income',
        amount_cents: 100000,
        date: '2026-10-01',
      });
      await InstallmentRepository.createGroup({
        card_id: card.id,
        category_id: 'cat-food',
        description: 'Notebook',
        total_cents: 60000,
        installments: 3,
        date: '2026-10-20',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);

      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());
      await BackupRepository.importBackupData(validateBackupPayload(backup).payload);

      expect(await ReportRepository.getAvailableAccountBalance()).toBe(100000);
      const parcels = await mockDb.getAllAsync<any>(
        `SELECT card_id, installment_group_id, installment_no, installment_total FROM transactions
         WHERE type = 'expense' ORDER BY installment_no;`
      );
      expect(parcels.map((p: any) => p.installment_no)).toEqual([1, 2, 3]);
      expect(parcels.every((p: any) => p.card_id === card.id && p.installment_total === 3)).toBe(true);
    });
  });

  describe('backups antigos (versões 1 e 2)', () => {
    const baseData = () => ({
      categories: [
        { id: 'cat-v', name: 'Saúde', icon: 'Heart', color: '#10B981', type: 'expense', is_default: 1, created_at: '2026-02-01' },
      ],
      transactions: [
        { id: 'tx-v', category_id: 'cat-v', type: 'expense', amount_cents: 8000, description: 'Farmácia', date: '2026-02-10', created_at: '2026-02-10' },
      ],
      budgets: [],
      goals: [],
      goal_contributions: [],
    });

    it.each([1, 2])('importa a versão %i: cartões e pagamentos ficam vazios e os campos novos nulos', async (version) => {
      const payload = { app: 'Guardô', version, exported_at: '2026-10-26T12:00:00Z', data: baseData() };
      const validated = validateBackupPayload(roundTripThroughJson(payload));
      expect(validated.valid).toBe(true);
      await BackupRepository.importBackupData(validated.payload);

      const cards = await mockDb.getAllAsync<any>(`SELECT id FROM credit_cards;`);
      expect(cards).toHaveLength(0);
      const pays = await mockDb.getAllAsync<any>(`SELECT id FROM card_payments;`);
      expect(pays).toHaveLength(0);
      const tx = await mockDb.getFirstAsync<any>(`SELECT * FROM transactions WHERE id = 'tx-v';`);
      expect(tx.card_id).toBeNull();
      expect(tx.installment_group_id).toBeNull();
      expect(tx.installment_no).toBeNull();
      expect(tx.installment_total).toBeNull();
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(-8000);
    });

    it('a versão 2 ignora campos de cartão que venham fora de lugar', async () => {
      const data: any = baseData();
      data.transactions[0].card_id = 'card-inexistente';
      data.credit_cards = [{ id: 'x' }];
      const payload = { app: 'Guardô', version: 2, exported_at: '2026-10-26T12:00:00Z', data };
      const validated = validateBackupPayload(payload);
      expect(validated.valid).toBe(true);
      expect(validated.payload.data.credit_cards).toEqual([]);
      expect(validated.payload.data.transactions[0].card_id).toBeNull();
    });
  });

  describe('arquivos inválidos não alteram nenhum dado', () => {
    const cases: [string, (b: any) => void, string][] = [
      ['card_id que não existe', (b) => { b.data.transactions.find((t: any) => t.card_id).card_id = 'fantasma'; }, 'cartão inexistente'],
      ['pagamento de cartão inexistente', (b) => { b.data.card_payments[0].card_id = 'fantasma'; }, 'cartão inexistente'],
      ['parcela maior que o total', (b) => { const t = b.data.transactions.find((x: any) => x.installment_no === 2); t.installment_no = 9; }, 'maior que o total'],
      ['parcelas de um grupo com cartões diferentes', (b) => { const t = b.data.transactions.find((x: any) => x.installment_no === 3 && x.card_id); t.card_id = b.data.credit_cards.find((c: any) => c.id !== t.card_id).id; }, 'cartões diferentes'],
      ['valor da transação não inteiro', (b) => { b.data.transactions[0].amount_cents = 10.5; }, 'amount_cents'],
      ['valor da transação negativo', (b) => { b.data.transactions[0].amount_cents = -100; }, 'positivo'],
      ['pagamento com valor não inteiro', (b) => { b.data.card_payments[0].amount_cents = 99.9; }, 'inteiro'],
      ['pagamento com valor negativo', (b) => { b.data.card_payments[0].amount_cents = -5; }, 'maior que zero'],
      ['limite do cartão não inteiro', (b) => { b.data.credit_cards[0].limit_cents = 1000.5; }, 'inteiro'],
      ['limite do cartão negativo', (b) => { b.data.credit_cards[0].limit_cents = -1; }, 'maior que zero'],
      ['limite do cartão zero', (b) => { b.data.credit_cards[0].limit_cents = 0; }, 'maior que zero'],
      ['dia de fechamento 0', (b) => { b.data.credit_cards[0].closing_day = 0; }, 'fechamento'],
      ['dia de fechamento 32', (b) => { b.data.credit_cards[0].closing_day = 32; }, 'fechamento'],
      ['dia de vencimento 0', (b) => { b.data.credit_cards[0].due_day = 0; }, 'vencimento'],
      ['dia de vencimento 32', (b) => { b.data.credit_cards[0].due_day = 32; }, 'vencimento'],
      ['cartões com ID repetido', (b) => { b.data.credit_cards[1].id = b.data.credit_cards[0].id; }, 'duplicado'],
      ['pagamentos com ID repetido', (b) => { b.data.card_payments.push({ ...b.data.card_payments[0] }); }, 'duplicado'],
      ['parcela sem cartão', (b) => { const t = b.data.transactions.find((x: any) => x.installment_no === 1); t.card_id = null; }, 'não tem cartão'],
      ['parcela com dados incompletos', (b) => { const t = b.data.transactions.find((x: any) => x.installment_no === 1); t.installment_total = null; }, 'incompletos'],
      ['duas parcelas com o mesmo número', (b) => { const t = b.data.transactions.find((x: any) => x.installment_no === 2); t.installment_no = 1; }, 'mesmo|duas parcelas'],
      ['lista de cartões ausente na versão 3', (b) => { delete b.data.credit_cards; }, 'credit_cards'],
      ['lista de pagamentos ausente na versão 3', (b) => { delete b.data.card_payments; }, 'card_payments'],
      ['campo novo ausente nas transações da versão 3', (b) => { delete b.data.transactions[0].installment_no; }, 'installment_no'],
    ];

    it.each(cases)('%s', async (_name, mutate, expectedMessage) => {
      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());
      mutate(backup);

      const result = validateBackupPayload(backup);
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(new RegExp(expectedMessage));

      // O repositório também recusa o arquivo, sem apagar nada
      const rawBefore = await rawTables();
      await expect(BackupRepository.importBackupData(backup)).rejects.toThrow();
      expect(await rawTables()).toEqual(rawBefore);
    });
  });

  describe('atomicidade da restauração', () => {
    it('falha no meio da importação desfaz tudo e mantém os dados antigos', async () => {
      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());
      const validated = validateBackupPayload(backup);
      expect(validated.valid).toBe(true);

      const before = await takeSnapshot();
      const rawBefore = await rawTables();

      // Faz o banco falhar justo na inserção dos pagamentos, depois de apagar tudo e
      // de inserir categorias, cartões e transações.
      const realRun = mockDb.runAsync.bind(mockDb);
      const spy = jest
        .spyOn(mockDb, 'runAsync')
        .mockImplementation(async (sql: string, params?: any) => {
          if (String(sql).includes('INSERT INTO card_payments')) {
            throw new Error('falha simulada no meio da importação');
          }
          return realRun(sql, params);
        });

      await expect(BackupRepository.importBackupData(validated.payload)).rejects.toThrow(
        'falha simulada'
      );
      spy.mockRestore();

      expect(await rawTables()).toEqual(rawBefore);
      expect(await takeSnapshot()).toEqual(before);
    });

    it('falha na inserção de um cartão (depois de apagar tudo) também desfaz', async () => {
      const backup = roundTripThroughJson(await BackupRepository.exportBackupData());
      const validated = validateBackupPayload(backup);
      const rawBefore = await rawTables();

      // A inserção do segundo cartão falha, depois de apagar tudo e inserir categorias
      const realRun = mockDb.runAsync.bind(mockDb);
      const spy = jest
        .spyOn(mockDb, 'runAsync')
        .mockImplementation(async (sql: string, params?: any) => {
          if (String(sql).includes('INSERT INTO credit_cards') && params?.[0] === cardB.id) {
            throw new Error('cartão não pôde ser inserido');
          }
          return realRun(sql, params);
        });

      await expect(BackupRepository.importBackupData(validated.payload)).rejects.toThrow();
      spy.mockRestore();
      expect(await rawTables()).toEqual(rawBefore);
    });
  });
});
