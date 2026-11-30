/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';
import { computeOccurrences, formatYMD, parseYMD } from '@/utils/recurring';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `rc-uuid-${++idCounter}`,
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
const { RecurringRepository } = require('../RecurringRepository');
const { BackupRepository } = require('../BackupRepository');
const { validateBackupPayload } = require('@/utils/backup');
const { getInvoiceMonth } = require('@/utils/invoice');
const { checkRuleLimit, getRuleCardState } = require('@/utils/recurringCard');
const { buildUpcomingBills } = require('@/utils/upcomingBills');

function wrapSyncDb(syncDb: any): SQLite.SQLiteDatabase {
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

function createSyncDb(upTo: 3 | 4 = 4) {
  const syncDb = new DatabaseSync(':memory:');
  syncDb.exec('PRAGMA foreign_keys = ON;');
  syncDb.exec(migration001Initial.upSql);
  syncDb.exec(migration002Recurring.upSql);
  syncDb.exec(migration003CreditCards.upSql);
  if (upTo === 4) syncDb.exec(migration004RecurringCards.upSql);
  return syncDb;
}

const CATEGORIES_SQL = `
  INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
    ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
    ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z'),
    ('cat-fun', 'Lazer', 'Smile', '#3B82F6', 'expense', 0, '2026-01-01T00:00:00Z');
`;

const TODAY = '2026-12-31';

function monthlyRule(day: number, start: string, extra: Record<string, unknown> = {}) {
  return {
    category_id: 'cat-fun',
    type: 'expense' as const,
    amount_cents: 3990,
    description: 'Assinatura',
    frequency: 'monthly' as const,
    day_of_month: day,
    start_date: start,
    ...extra,
  };
}

async function cardTxs(ruleId: string) {
  return mockDb.getAllAsync<any>(
    `SELECT * FROM transactions WHERE recurring_rule_id = ? ORDER BY occurrence_date ASC;`,
    [ruleId]
  );
}

describe('Migration 004: recurring_rules.card_id', () => {
  it('acrescenta a coluna e o índice sem perder os dados de um banco da versão 3', async () => {
    const syncDb = createSyncDb(3);
    syncDb.exec(CATEGORIES_SQL);
    syncDb.exec(`
      INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
        VALUES ('card-1', 'Nubank', 100000, 20, 27, 0, '2026-01-01');
      INSERT INTO recurring_rules (id, category_id, type, amount_cents, description, frequency, day_of_month, weekday, start_date, is_active, created_at)
        VALUES ('rule-old', 'cat-food', 'expense', 5000, 'Aluguel', 'monthly', 10, NULL, '2026-01-10', 1, '2026-01-01');
      INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, recurring_rule_id, occurrence_date, card_id)
        VALUES ('tx-1', 'cat-food', 'expense', 5000, 'Aluguel', '2026-10-10', '2026-10-10', 'rule-old', '2026-10-10', NULL),
               ('tx-2', 'cat-food', 'expense', 1500, 'Compra', '2026-10-11', '2026-10-11', NULL, NULL, 'card-1');
    `);

    syncDb.exec(migration004RecurringCards.upSql);

    const rule = syncDb.prepare(`SELECT * FROM recurring_rules WHERE id = 'rule-old';`).get();
    expect(rule.card_id).toBeNull();
    expect(rule.amount_cents).toBe(5000);
    expect(rule.description).toBe('Aluguel');
    expect(syncDb.prepare(`SELECT COUNT(*) AS n FROM transactions;`).get().n).toBe(2);
    expect(syncDb.prepare(`SELECT COUNT(*) AS n FROM credit_cards;`).get().n).toBe(1);

    const index = syncDb
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_recurring_rules_card_id';`)
      .get();
    expect(index).toBeDefined();

    // FK ON DELETE RESTRICT: o cartão de uma regra não pode ser apagado direto no banco
    syncDb.exec(`UPDATE recurring_rules SET card_id = 'card-1' WHERE id = 'rule-old';`);
    expect(() => syncDb.exec(`DELETE FROM credit_cards WHERE id = 'card-1';`)).toThrow();
    expect(() =>
      syncDb.exec(`UPDATE recurring_rules SET card_id = 'inexistente' WHERE id = 'rule-old';`)
    ).toThrow();
  });
});

describe('Recorrentes no cartão', () => {
  let card: any; // fecha dia 20, vence dia 27
  let account0: number;

  beforeEach(async () => {
    idCounter = 0;
    mockDb = wrapSyncDb(createSyncDb());
    await mockDb.execAsync(CATEGORIES_SQL);
    card = await CardRepository.create({
      name: 'Nubank',
      limit_cents: 1000000,
      closing_day: 20,
      due_day: 27,
    });
    await TransactionRepository.create({
      category_id: 'cat-in',
      type: 'income',
      amount_cents: 1000000,
      date: '2026-01-01',
    });
    account0 = await ReportRepository.getAvailableAccountBalance();
  });

  describe('validação ao salvar a regra', () => {
    it('recusa regra de receita com cartão, cartão inexistente e cartão arquivado', async () => {
      await expect(
        RecurringRepository.create(
          monthlyRule(10, '2026-10-10', { type: 'income', category_id: 'cat-in', card_id: card.id })
        )
      ).rejects.toThrow('Só despesas recorrentes podem ser lançadas no cartão.');

      await expect(
        RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: 'nao-existe' }))
      ).rejects.toThrow('Cartão não encontrado.');

      const old = await CardRepository.create({
        name: 'Antigo',
        limit_cents: 50000,
        closing_day: 5,
        due_day: 12,
      });
      await CardRepository.archive(old.id);
      await expect(
        RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: old.id }))
      ).rejects.toThrow(/arquivado/);

      const rules = await mockDb.getAllAsync<any>(`SELECT id FROM recurring_rules;`);
      expect(rules).toHaveLength(0);
    });

    it('createWithFirstOccurrence valida igual e não deixa regra nem compra pela metade', async () => {
      await expect(
        RecurringRepository.createWithFirstOccurrence(
          monthlyRule(10, '2026-10-10', { type: 'income', category_id: 'cat-in', card_id: card.id }),
          '2026-10-10'
        )
      ).rejects.toThrow(/Só despesas/);
      await expect(
        RecurringRepository.createWithFirstOccurrence(
          monthlyRule(10, '2026-10-10', { card_id: 'nao-existe' }),
          '2026-10-10'
        )
      ).rejects.toThrow('Cartão não encontrado.');

      expect(await mockDb.getAllAsync(`SELECT id FROM recurring_rules;`)).toHaveLength(0);
      // Só a receita inicial do teste
      expect(await mockDb.getAllAsync(`SELECT id FROM transactions;`)).toHaveLength(1);
    });

    it('createWithFirstOccurrence no cartão grava a regra e a primeira compra com card_id', async () => {
      const { rule, firstTransaction } = await RecurringRepository.createWithFirstOccurrence(
        monthlyRule(10, '2026-10-10', { card_id: card.id }),
        '2026-10-10'
      );
      expect(rule.card_id).toBe(card.id);
      expect(firstTransaction.card_id).toBe(card.id);

      const saved = await RecurringRepository.getById(rule.id);
      expect(saved.card_id).toBe(card.id);
      expect(saved.card_name).toBe('Nubank');
      const invoice = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-10');
      expect(invoice.purchases.map((p: any) => p.recurring_rule_id)).toEqual([rule.id]);
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(account0);
    });

    it('update: ausente mantém o cartão, null volta para a conta, receita descarta o cartão', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      const base = { id: rule.id, ...monthlyRule(10, '2026-10-10') };

      const kept = await RecurringRepository.update({ ...base, amount_cents: 5000 });
      expect(kept.card_id).toBe(card.id);
      expect(kept.amount_cents).toBe(5000);

      const toIncome = await RecurringRepository.update({
        ...base,
        type: 'income',
        category_id: 'cat-in',
      });
      expect(toIncome.card_id).toBeNull();

      const back = await RecurringRepository.update({ ...base, card_id: card.id });
      expect(back.card_id).toBe(card.id);
      const toAccount = await RecurringRepository.update({ ...base, card_id: null });
      expect(toAccount.card_id).toBeNull();

      await expect(
        RecurringRepository.update({
          ...base,
          type: 'income',
          category_id: 'cat-in',
          card_id: card.id,
        })
      ).rejects.toThrow(/Só despesas/);
      await expect(
        RecurringRepository.update({ ...base, card_id: 'nao-existe' })
      ).rejects.toThrow('Cartão não encontrado.');
    });

    it('update: trocar para cartão arquivado é recusado, mas editar a regra de um cartão já arquivado funciona', async () => {
      const other = await CardRepository.create({
        name: 'Outro',
        limit_cents: 100000,
        closing_day: 1,
        due_day: 8,
      });
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      const base = { id: rule.id, ...monthlyRule(10, '2026-10-10') };

      await CardRepository.archive(other.id);
      await expect(
        RecurringRepository.update({ ...base, card_id: other.id })
      ).rejects.toThrow(/arquivado/);

      await CardRepository.archive(card.id);
      const edited = await RecurringRepository.update({ ...base, amount_cents: 7777 });
      expect(edited.amount_cents).toBe(7777);
      expect(edited.card_id).toBe(card.id);
    });
  });

  describe('geração (generateDue)', () => {
    it('gera compras com card_id na fatura certa: antes e depois do fechamento (dia 20)', async () => {
      const before = await RecurringRepository.create(monthlyRule(10, '2026-10-01', { card_id: card.id }));
      const after = await RecurringRepository.create(
        monthlyRule(25, '2026-10-01', { card_id: card.id, description: 'Depois do fechamento' })
      );

      const generated = await RecurringRepository.generateDue('2026-11-30');
      expect(generated).toBe(4);

      const beforeTxs = await cardTxs(before.id);
      const afterTxs = await cardTxs(after.id);
      expect(beforeTxs.map((t: any) => t.date)).toEqual(['2026-10-10', '2026-11-10']);
      expect(afterTxs.map((t: any) => t.date)).toEqual(['2026-10-25', '2026-11-25']);
      for (const t of [...beforeTxs, ...afterTxs]) {
        expect(t.card_id).toBe(card.id);
        expect(t.installment_group_id).toBeNull();
        expect(t.installment_no).toBeNull();
        expect(t.installment_total).toBeNull();
      }

      const oct = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-11-30');
      const nov = await CardInvoiceRepository.getInvoice(card.id, '2026-11', '2026-11-30');
      const dec = await CardInvoiceRepository.getInvoice(card.id, '2026-12', '2026-11-30');
      expect(oct.purchases.map((p: any) => p.date)).toEqual(['2026-10-10']);
      // 25/10 (depois do fechamento) e 10/11 (antes) caem na fatura de novembro
      expect(nov.purchases.map((p: any) => p.date).sort()).toEqual(['2026-10-25', '2026-11-10']);
      // 25/11 cai na fatura de dezembro
      expect(dec.purchases.map((p: any) => p.date)).toEqual(['2026-11-25']);
      expect(oct.total_cents + nov.total_cents + dec.total_cents).toBe(4 * 3990);
    });

    it('cartão com fechamento no dia 31: a compra no próprio dia 31 vai para a fatura seguinte', async () => {
      const c31 = await CardRepository.create({
        name: 'Fecha 31',
        limit_cents: 1000000,
        closing_day: 31,
        due_day: 10,
      });
      const rule = await RecurringRepository.create(monthlyRule(31, '2026-10-01', { card_id: c31.id }));
      await RecurringRepository.generateDue(TODAY);
      const txs = await cardTxs(rule.id);
      expect(txs.map((t: any) => t.date)).toEqual(['2026-10-31', '2026-11-30', '2026-12-31']);

      const invoiceOf = async (date: string) => {
        for (const m of ['2026-10', '2026-11', '2026-12', '2027-01']) {
          const inv = await CardInvoiceRepository.getInvoice(c31.id, m, TODAY);
          if (inv.purchases.some((p: any) => p.date === date)) return m;
        }
        return null;
      };
      expect(await invoiceOf('2026-10-31')).toBe('2026-11');
      expect(await invoiceOf('2026-12-31')).toBe('2027-01');
      for (const t of txs) {
        expect(await invoiceOf(t.date)).toBe(getInvoiceMonth(c31, t.date));
      }
    });

    it('virada de ano: ocorrência de dezembro depois do fechamento cai na fatura de janeiro', async () => {
      const rule = await RecurringRepository.create(monthlyRule(25, '2026-12-01', { card_id: card.id }));
      await RecurringRepository.generateDue('2027-02-28');
      const txs = await cardTxs(rule.id);
      expect(txs.map((t: any) => t.date)).toEqual(['2026-12-25', '2027-01-25', '2027-02-25']);

      const jan = await CardInvoiceRepository.getInvoice(card.id, '2027-01', '2027-02-28');
      const feb = await CardInvoiceRepository.getInvoice(card.id, '2027-02', '2027-02-28');
      const mar = await CardInvoiceRepository.getInvoice(card.id, '2027-03', '2027-02-28');
      expect(jan.purchases.map((p: any) => p.date)).toEqual(['2026-12-25']);
      expect(feb.purchases.map((p: any) => p.date)).toEqual(['2027-01-25']);
      expect(mar.purchases.map((p: any) => p.date)).toEqual(['2027-02-25']);
    });

    it('regra semanal no cartão também gera, uma compra por semana', async () => {
      const rule = await RecurringRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 2000,
        description: 'Feira',
        frequency: 'weekly',
        weekday: 6,
        start_date: '2026-10-03',
        card_id: card.id,
      });
      await RecurringRepository.generateDue('2026-10-31');
      const txs = await cardTxs(rule.id);
      expect(txs.map((t: any) => t.date)).toEqual([
        '2026-10-03',
        '2026-10-10',
        '2026-10-17',
        '2026-10-24',
        '2026-10-31',
      ]);
      expect(txs.every((t: any) => t.card_id === card.id)).toBe(true);
    });

    it('não duplica ao abrir de novo e só acrescenta o que venceu depois', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-08-10', { card_id: card.id }));
      expect(await RecurringRepository.generateDue('2026-10-31')).toBe(3);
      expect(await RecurringRepository.generateDue('2026-10-31')).toBe(0);
      expect(await RecurringRepository.generateDue('2026-11-09')).toBe(0);
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(1);
      expect(await cardTxs(rule.id)).toHaveLength(4);
    });

    it('respeita o limite de 24 ocorrências por regra e por abertura', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2020-01-10', { card_id: card.id }));
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(24);
      expect(await cardTxs(rule.id)).toHaveLength(24);
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(24);
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(24);
      // 2020-01 a 2026-11 = 83 ocorrências
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(11);
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(0);
      const txs = await cardTxs(rule.id);
      expect(txs).toHaveLength(83);
      expect(new Set(txs.map((t: any) => t.occurrence_date)).size).toBe(83);
    });

    it('as ocorrências nunca têm data futura', async () => {
      const rule = await RecurringRepository.create(monthlyRule(25, '2026-10-01', { card_id: card.id }));
      await RecurringRepository.generateDue('2026-10-20');
      expect(await cardTxs(rule.id)).toHaveLength(0);
      await RecurringRepository.generateDue('2026-10-25');
      expect((await cardTxs(rule.id)).map((t: any) => t.date)).toEqual(['2026-10-25']);
    });
  });

  describe('regra da conta: comportamento idêntico ao de antes da etapa 8', () => {
    /** Cópia fiel do generateDue anterior à etapa 8 (sem card_id). */
    async function legacyGenerateDue(today: string, db: SQLite.SQLiteDatabase): Promise<number> {
      return (db as any).withTransactionAsync(async (): Promise<number> => {
        const rules = await db.getAllAsync<any>(
          `SELECT * FROM recurring_rules WHERE is_active = 1 AND start_date <= ?;`,
          [today]
        );
        let total = 0;
        for (const rule of rules) {
          const last = await db.getFirstAsync<{ max_occurrence: string | null }>(
            `SELECT MAX(occurrence_date) AS max_occurrence FROM transactions WHERE recurring_rule_id = ?;`,
            [rule.id]
          );
          let fromDate = rule.start_date;
          if (last?.max_occurrence) {
            const { year, month, day } = parseYMD(last.max_occurrence);
            const next = new Date(year, month - 1, day + 1, 12, 0, 0);
            fromDate = formatYMD(next.getFullYear(), next.getMonth() + 1, next.getDate());
          }
          if (fromDate > today) continue;
          const occurrences = computeOccurrences(rule, fromDate, today).slice(0, 24);
          for (const occDate of occurrences) {
            const res = await db.runAsync(
              `INSERT OR IGNORE INTO transactions (
                id, category_id, type, amount_cents, description, date, created_at, recurring_rule_id, occurrence_date
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
              [`legacy-${rule.id}-${occDate}`, rule.category_id, rule.type, rule.amount_cents, rule.description, occDate, 'x', rule.id, occDate]
            );
            total += res.changes;
          }
        }
        return total;
      });
    }

    const RULES_SQL = `
      INSERT INTO recurring_rules (id, category_id, type, amount_cents, description, frequency, day_of_month, weekday, start_date, end_date, is_active, created_at) VALUES
        ('r-month31', 'cat-food', 'expense', 1111, 'Mensal 31', 'monthly', 31, NULL, '2025-01-31', NULL, 1, '2025-01-01'),
        ('r-week', 'cat-fun', 'expense', 2222, 'Semanal', 'weekly', NULL, 3, '2026-03-01', NULL, 1, '2026-03-01'),
        ('r-year', 'cat-in', 'income', 333300, 'Anual', 'yearly', 29, NULL, '2020-02-29', NULL, 1, '2020-02-01'),
        ('r-end', 'cat-food', 'expense', 4444, 'Com fim', 'monthly', 5, NULL, '2026-01-05', '2026-06-30', 1, '2026-01-01'),
        ('r-off', 'cat-food', 'expense', 5555, 'Pausada', 'monthly', 5, NULL, '2026-01-05', NULL, 0, '2026-01-01'),
        ('r-future', 'cat-food', 'expense', 6666, 'Futura', 'monthly', 5, NULL, '2027-05-05', NULL, 1, '2026-01-01');
    `;

    const normalized = async (db: SQLite.SQLiteDatabase) =>
      (
        await db.getAllAsync<any>(
          `SELECT category_id, type, amount_cents, description, date, recurring_rule_id, occurrence_date, card_id
           FROM transactions ORDER BY recurring_rule_id, occurrence_date;`
        )
      ).map((r: any) => ({ ...r }));

    it('mesmas ocorrências, em várias aberturas seguidas, que o algoritmo anterior', async () => {
      const novo = wrapSyncDb(createSyncDb());
      const antigo = wrapSyncDb(createSyncDb(3));
      // O banco "antigo" não tem a coluna: simula o esquema da versão 3
      for (const db of [novo, antigo]) {
        await db.execAsync(CATEGORIES_SQL);
        await db.execAsync(RULES_SQL);
      }

      const dates = ['2026-01-04', '2026-03-15', '2026-09-10', '2026-12-31', '2026-12-31', '2027-06-01', '2030-01-01'];
      for (const today of dates) {
        const a = await RecurringRepository.generateDue(today, novo);
        const b = await legacyGenerateDue(today, antigo);
        expect(a).toBe(b);
        expect(await normalized(novo)).toEqual(await normalized(antigo));
      }
      const rows = await normalized(novo);
      expect(rows.length).toBeGreaterThan(24);
      expect(rows.every((r: any) => r.card_id === null)).toBe(true);
      expect(rows.some((r: any) => r.recurring_rule_id === 'r-off')).toBe(false);
    });

    it('createWithFirstOccurrence e update sem cartão deixam a regra na conta', async () => {
      const { rule, firstTransaction } = await RecurringRepository.createWithFirstOccurrence(
        monthlyRule(10, '2026-10-10', { category_id: 'cat-food' }),
        '2026-10-10'
      );
      expect(rule.card_id ?? null).toBeNull();
      expect(firstTransaction.card_id ?? null).toBeNull();
      const updated = await RecurringRepository.update({
        id: rule.id,
        ...monthlyRule(12, '2026-10-10', { category_id: 'cat-food' }),
      });
      expect(updated.card_id).toBeNull();
      await RecurringRepository.generateDue('2026-12-31');
      const txs = await cardTxs(rule.id);
      expect(txs.every((t: any) => t.card_id === null)).toBe(true);
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(account0 - txs.length * 3990);
    });
  });

  describe('cartão arquivado pausa a regra', () => {
    it('não gera nada enquanto arquiva e, ao desarquivar, gera o atraso (até 24)', async () => {
      const onCard = await RecurringRepository.create(monthlyRule(10, '2026-01-10', { card_id: card.id }));
      const onAccount = await RecurringRepository.create(
        monthlyRule(10, '2026-01-10', { category_id: 'cat-food', description: 'Na conta' })
      );
      await RecurringRepository.generateDue('2026-03-31');
      expect(await cardTxs(onCard.id)).toHaveLength(3);
      expect(await cardTxs(onAccount.id)).toHaveLength(3);

      await CardRepository.archive(card.id);
      const paused = await RecurringRepository.generateDue('2026-06-30');
      expect(paused).toBe(3); // só a regra da conta (abril, maio e junho)
      expect(await cardTxs(onCard.id)).toHaveLength(3);
      expect(await cardTxs(onAccount.id)).toHaveLength(6);

      const listed = (await RecurringRepository.list()).find((r: any) => r.id === onCard.id);
      expect(listed.card_archived).toBe(1);
      expect(listed.card_name).toBe('Nubank');

      await CardRepository.unarchive(card.id);
      const caught = await RecurringRepository.generateDue('2026-06-30');
      expect(caught).toBe(3); // abril, maio e junho da regra do cartão
      expect((await cardTxs(onCard.id)).map((t: any) => t.date)).toEqual([
        '2026-01-10',
        '2026-02-10',
        '2026-03-10',
        '2026-04-10',
        '2026-05-10',
        '2026-06-10',
      ]);
      expect(await RecurringRepository.generateDue('2026-06-30')).toBe(0);
    });

    it('o atraso depois de desarquivar também respeita o limite de 24', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2020-01-10', { card_id: card.id }));
      await CardRepository.archive(card.id);
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(0);
      await CardRepository.unarchive(card.id);
      expect(await RecurringRepository.generateDue('2026-11-10')).toBe(24);
      expect(await cardTxs(rule.id)).toHaveLength(24);
    });
  });

  describe('fatura, limite, saldo, orçamento e relatórios', () => {
    it('ocorrência em fatura já paga: gera, a fatura reabre com valor a pagar e o histórico fica', async () => {
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 10000,
        description: 'Compra',
        date: '2026-10-05',
        card_id: card.id,
      });
      const payment = await CardInvoiceRepository.payInvoice({
        card_id: card.id,
        invoice_month: '2026-10',
        amount_cents: 10000,
        paid_date: '2026-10-27',
      });
      const paid = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-28');
      expect(paid.status).toBe('paid');

      const rule = await RecurringRepository.create(monthlyRule(12, '2026-10-12', { card_id: card.id }));
      expect(await RecurringRepository.generateDue('2026-10-28')).toBe(1);

      const reopened = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-28');
      expect(reopened.total_cents).toBe(13990);
      expect(reopened.paid_cents).toBe(10000);
      expect(reopened.to_pay_cents).toBe(3990);
      expect(reopened.status).not.toBe('paid');
      expect(reopened.payments.map((p: any) => p.id)).toEqual([payment.id]);
      expect((await cardTxs(rule.id))[0].card_id).toBe(card.id);
    });

    it('o limite disponível conta as ocorrências como compras comuns, sem nunca bloquear', async () => {
      const small = await CardRepository.create({
        name: 'Pequeno',
        limit_cents: 5000,
        closing_day: 20,
        due_day: 27,
      });
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: small.id }));
      const [before] = (await CardInvoiceRepository.getOverviews('2026-10-09')).filter(
        (o: any) => o.card.id === small.id
      );
      expect(before.available_cents).toBe(5000);

      // R$ 39,90 por mês contra um limite de R$ 50,00: a segunda estoura, mas é gerada
      expect(await RecurringRepository.generateDue('2026-11-30')).toBe(2);
      expect(await cardTxs(rule.id)).toHaveLength(2);
      expect(await CardInvoiceRepository.getOpenCents(small.id)).toBe(7980);
      const [after] = (await CardInvoiceRepository.getOverviews('2026-11-30')).filter(
        (o: any) => o.card.id === small.id
      );
      expect(after.open_cents).toBe(7980);
      expect(after.available_cents).toBe(5000 - 7980);
    });

    it('o saldo da conta não muda por ocorrência no cartão, só ao pagar a fatura', async () => {
      await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      await RecurringRepository.generateDue('2026-12-31');
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(account0);

      await CardInvoiceRepository.payInvoice({
        card_id: card.id,
        invoice_month: '2026-10',
        amount_cents: 3990,
        paid_date: '2026-10-27',
      });
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(account0 - 3990);
    });

    it('orçamento e relatórios contam pela data da ocorrência, não pela fatura', async () => {
      await BudgetRepository.upsert({ category_id: 'cat-fun', month: '2026-10', limit_cents: 10000 });
      // Dia 25 (depois do fechamento): a fatura é a de novembro, mas o gasto é de outubro
      const rule = await RecurringRepository.create(monthlyRule(25, '2026-10-25', { card_id: card.id }));
      await RecurringRepository.generateDue('2026-11-30');
      expect(await cardTxs(rule.id)).toHaveLength(2);

      const budgets = await BudgetRepository.getByMonthWithUsage('2026-10');
      expect(budgets[0].spent_cents).toBe(3990);
      const oct = await ReportRepository.getMonthlySummary('2026-10');
      expect(oct.total_expense_cents).toBe(3990);
      expect(oct.card_expense_cents).toBe(3990);
      expect(oct.available_account_cents).toBe(account0);
      const slices = await ReportRepository.getExpensesByCategory('2026-10');
      expect(slices).toHaveLength(1);
      expect(slices[0].total_cents).toBe(3990);
      const nov = await ReportRepository.getMonthlySummary('2026-11');
      expect(nov.card_expense_cents).toBe(3990);
    });
  });

  describe('editar a ocorrência', () => {
    async function firstOccurrence(extra: Record<string, unknown> = {}) {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id, ...extra }));
      await RecurringRepository.generateDue('2026-10-31');
      return { rule, tx: (await cardTxs(rule.id))[0] };
    }

    const sameFields = (tx: any, extra: Record<string, unknown> = {}) => ({
      id: tx.id,
      category_id: tx.category_id,
      type: tx.type,
      amount_cents: tx.amount_cents,
      description: tx.description,
      date: tx.date,
      card_id: tx.card_id,
      ...extra,
    });

    it('descrição e categoria mudam normalmente e a ocorrência continua no cartão e na regra', async () => {
      const { rule, tx } = await firstOccurrence();
      const updated = await TransactionRepository.update(
        sameFields(tx, { description: 'Streaming', category_id: 'cat-food' })
      );
      expect(updated.description).toBe('Streaming');
      expect(updated.category_id).toBe('cat-food');
      expect(updated.card_id).toBe(card.id);
      expect(updated.recurring_rule_id).toBe(rule.id);
      expect(updated.occurrence_date).toBe('2026-10-10');
    });

    it('editar sem informar o cartão (card_id ausente) também funciona', async () => {
      const { tx } = await firstOccurrence();
      const { card_id: _omit, ...withoutCard } = sameFields(tx, { description: 'Outro nome' });
      const updated = await TransactionRepository.update(withoutCard);
      expect(updated.description).toBe('Outro nome');
      expect(updated.card_id).toBe(card.id);
    });

    it('valor e data de uma ocorrência em fatura aberta podem mudar', async () => {
      const { tx } = await firstOccurrence();
      const updated = await TransactionRepository.update(
        sameFields(tx, { amount_cents: 5000, date: '2026-10-11' })
      );
      expect(updated.amount_cents).toBe(5000);
      expect(updated.date).toBe('2026-10-11');
    });

    it('mudar o cartão de uma ocorrência individual é bloqueado, para outro cartão ou para a conta', async () => {
      const { tx } = await firstOccurrence();
      const other = await CardRepository.create({
        name: 'Outro',
        limit_cents: 100000,
        closing_day: 1,
        due_day: 8,
      });
      await expect(
        TransactionRepository.update(sameFields(tx, { card_id: other.id }))
      ).rejects.toThrow(/muda pela regra recorrente/);
      await expect(
        TransactionRepository.update(sameFields(tx, { card_id: null }))
      ).rejects.toThrow(/muda pela regra recorrente/);
      const row = await mockDb.getFirstAsync<any>(`SELECT card_id FROM transactions WHERE id = ?;`, [tx.id]);
      expect(row.card_id).toBe(card.id);
    });

    it('ocorrência da conta também não vai para o cartão individualmente', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10'));
      await RecurringRepository.generateDue('2026-10-31');
      const [tx] = await cardTxs(rule.id);
      await expect(
        TransactionRepository.update(sameFields(tx, { card_id: card.id }))
      ).rejects.toThrow(/muda pela regra recorrente/);
    });

    it('valor, data e exclusão ficam travados quando a fatura está paga', async () => {
      const { tx } = await firstOccurrence();
      await CardInvoiceRepository.payInvoice({
        card_id: card.id,
        invoice_month: '2026-10',
        amount_cents: 3990,
        paid_date: '2026-10-27',
      });
      await expect(
        TransactionRepository.update(sameFields(tx, { amount_cents: 1 }))
      ).rejects.toThrow(/fatura/i);
      await expect(
        TransactionRepository.update(sameFields(tx, { date: '2026-10-12' }))
      ).rejects.toThrow(/fatura/i);
      await expect(TransactionRepository.delete(tx.id)).rejects.toThrow(/fatura/i);

      // Descrição e categoria continuam editáveis
      const updated = await TransactionRepository.update(sameFields(tx, { description: 'Renomeada' }));
      expect(updated.description).toBe('Renomeada');
    });

    it('as parcelas continuam protegidas: uma ocorrência nunca tem campos de parcela', async () => {
      const { tx } = await firstOccurrence();
      expect(tx.installment_group_id).toBeNull();
      expect(tx.installment_no).toBeNull();
      expect(tx.installment_total).toBeNull();
    });
  });

  describe('trocar o cartão da regra', () => {
    it('vale só para as próximas ocorrências; as geradas ficam no cartão antigo', async () => {
      const other = await CardRepository.create({
        name: 'Outro',
        limit_cents: 1000000,
        closing_day: 20,
        due_day: 27,
      });
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      await RecurringRepository.generateDue('2026-11-30');
      await RecurringRepository.update({ id: rule.id, ...monthlyRule(10, '2026-10-10'), card_id: other.id });
      await RecurringRepository.generateDue('2027-01-31');

      const txs = await cardTxs(rule.id);
      expect(txs.map((t: any) => [t.occurrence_date, t.card_id])).toEqual([
        ['2026-10-10', card.id],
        ['2026-11-10', card.id],
        ['2026-12-10', other.id],
        ['2027-01-10', other.id],
      ]);
    });
  });

  describe('apagar cartão e regra', () => {
    it('apagar um cartão com regra é bloqueado, com mensagem pedindo para excluir ou trocar a regra', async () => {
      const lonely = await CardRepository.create({
        name: 'Só regra',
        limit_cents: 100000,
        closing_day: 10,
        due_day: 15,
      });
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: lonely.id }));

      expect(await CardRepository.getUsage(lonely.id)).toEqual({ purchases: 0, payments: 0, rules: 1 });
      await expect(CardRepository.delete(lonely.id)).rejects.toThrow(
        /regras recorrentes.*Exclua as regras ou troque o cartão/
      );
      expect(await CardRepository.getById(lonely.id)).not.toBeNull();

      // Excluir a regra libera o cartão (sem compras nem pagamentos)
      await RecurringRepository.delete(rule.id);
      await CardRepository.delete(lonely.id);
      expect(await CardRepository.getById(lonely.id)).toBeNull();
    });

    it('arquivar e desarquivar funcionam com regra no cartão', async () => {
      await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      const archived = await CardRepository.archive(card.id);
      expect(archived.archived).toBe(1);
      const back = await CardRepository.unarchive(card.id);
      expect(back.archived).toBe(0);
    });

    it('excluir a regra mantém as compras no cartão, agora avulsas', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      await RecurringRepository.generateDue('2026-12-31');
      expect(await cardTxs(rule.id)).toHaveLength(3);

      await RecurringRepository.delete(rule.id);
      const rows = await mockDb.getAllAsync<any>(
        `SELECT card_id, recurring_rule_id FROM transactions WHERE description = 'Assinatura';`
      );
      expect(rows).toHaveLength(3);
      expect(rows.every((r: any) => r.card_id === card.id && r.recurring_rule_id === null)).toBe(true);
      const total = await CardInvoiceRepository.getOpenCents(card.id);
      expect(total).toBe(3 * 3990);
      // Não gera mais nada
      expect(await RecurringRepository.generateDue('2027-06-30')).toBe(0);
    });
  });

  describe('telas existentes com uma regra no cartão', () => {
    it('lista de recorrentes, fatura e Próximas Contas continuam funcionando', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      await RecurringRepository.generateDue('2026-10-31');

      const list = await RecurringRepository.list();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        id: rule.id,
        card_id: card.id,
        card_name: 'Nubank',
        card_archived: 0,
        category_name: 'Lazer',
      });

      const invoice = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-31');
      expect(invoice.purchases).toHaveLength(1);
      expect(invoice.purchases[0].recurring_rule_id).toBe(rule.id);
      // A fatura de outubro vence em 27/10; em 21/10 ela ainda é "próxima"
      const upcoming = await CardInvoiceRepository.listUpcoming('2026-10-21', 30);
      expect(upcoming.map((u: any) => u.invoice_month)).toEqual(['2026-10']);
      expect(upcoming[0].to_pay_cents).toBe(3990);

      const txs = await TransactionRepository.list({ month: '2026-10' });
      expect(txs.some((t: any) => t.recurring_rule_id === rule.id && t.card_name === 'Nubank')).toBe(true);
    });
  });

  describe('tela da regra (8.3): salvar, lista e edição', () => {
    /** Mesma sequência do hook useCreateRecurringRule: cria a regra e, se tem cartão, gera já. */
    async function saveFromScreen(input: any, today: string) {
      const rule = await RecurringRepository.create(input);
      if (rule.card_id) await RecurringRepository.generateDue(today);
      return rule;
    }

    it('salvar a regra no cartão cria a ocorrência na fatura certa, sem duplicar', async () => {
      // Fecha dia 20: a ocorrência de 25/10 cai na fatura de novembro
      const rule = await saveFromScreen(
        monthlyRule(25, '2026-10-25', { card_id: card.id }),
        '2026-10-25'
      );
      const txs = await cardTxs(rule.id);
      expect(txs).toHaveLength(1);
      expect(txs[0].card_id).toBe(card.id);
      const nov = await CardInvoiceRepository.getInvoice(card.id, '2026-11', '2026-10-25');
      expect(nov.purchases.map((p: any) => p.recurring_rule_id)).toEqual([rule.id]);
      const oct = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-25');
      expect(oct.purchases).toHaveLength(0);

      // Abrir o app depois (generateDue de novo) não duplica
      expect(await RecurringRepository.generateDue('2026-10-25')).toBe(0);
      expect(await RecurringRepository.generateDue('2026-10-30')).toBe(0);
      expect(await cardTxs(rule.id)).toHaveLength(1);
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(account0);
    });

    it('a primeira ocorrência antes do fechamento cai na fatura do próprio mês', async () => {
      const rule = await saveFromScreen(
        monthlyRule(10, '2026-10-10', { card_id: card.id }),
        '2026-10-12'
      );
      const oct = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-12');
      expect(oct.purchases.map((p: any) => p.recurring_rule_id)).toEqual([rule.id]);
    });

    it('a lista traz o cartão da regra e o estado muda ao arquivar e desarquivar', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      const account = await RecurringRepository.create(monthlyRule(11, '2026-10-11', { category_id: 'cat-food' }));
      const find = async (id: string) =>
        (await RecurringRepository.list()).find((r: any) => r.id === id);

      expect(getRuleCardState(await find(rule.id))).toEqual({
        hasCard: true,
        cardName: 'Nubank',
        pausedByArchivedCard: false,
      });
      expect(getRuleCardState(await find(account.id)).hasCard).toBe(false);

      await CardRepository.archive(card.id);
      expect(getRuleCardState(await find(rule.id)).pausedByArchivedCard).toBe(true);
      expect(getRuleCardState(await find(account.id)).pausedByArchivedCard).toBe(false);

      await CardRepository.unarchive(card.id);
      expect(getRuleCardState(await find(rule.id)).pausedByArchivedCard).toBe(false);
    });

    it('editar a regra para a conta não altera as ocorrências já geradas', async () => {
      const rule = await saveFromScreen(
        monthlyRule(10, '2026-10-10', { card_id: card.id }),
        '2026-11-30'
      );
      await RecurringRepository.generateDue('2026-11-30');
      const before = await cardTxs(rule.id);
      expect(before).toHaveLength(2);

      await RecurringRepository.update({
        id: rule.id,
        ...monthlyRule(10, '2026-10-10'),
        card_id: null,
      });
      expect(await cardTxs(rule.id)).toEqual(before);
      const updated = await RecurringRepository.getById(rule.id);
      expect(updated.card_id).toBeNull();

      await RecurringRepository.generateDue('2027-01-31');
      const after = await cardTxs(rule.id);
      expect(after.slice(0, 2)).toEqual(before);
      expect(after.slice(2).every((t: any) => t.card_id === null)).toBe(true);
    });

    it('editar sem mexer no cartão (como a tela faz) mantém o cartão, inclusive arquivado', async () => {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      await CardRepository.archive(card.id);
      const edited = await RecurringRepository.update({
        id: rule.id,
        ...monthlyRule(10, '2026-10-10', { amount_cents: 9999 }),
        card_id: card.id,
      });
      expect(edited.card_id).toBe(card.id);
      expect(edited.amount_cents).toBe(9999);
      expect(edited.card_archived).toBe(1);
    });

    it('o aviso de limite usa o valor em aberto real do cartão', async () => {
      const small = await CardRepository.create({
        name: 'Pequeno',
        limit_cents: 10000,
        closing_day: 20,
        due_day: 27,
      });
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 7000,
        date: '2026-10-05',
        card_id: small.id,
      });
      const open = await CardInvoiceRepository.getOpenCents(small.id);
      expect(open).toBe(7000);
      expect(checkRuleLimit({ limitCents: small.limit_cents, openCents: open, amountCents: 3000 }).exceeds).toBe(false);
      expect(checkRuleLimit({ limitCents: small.limit_cents, openCents: open, amountCents: 3001 }).exceeds).toBe(true);

      // Depois de salva, a regra já está no em aberto: salvar de novo sem mudar não avisa
      const rule = await saveFromScreen(
        monthlyRule(10, '2026-10-10', { card_id: small.id, amount_cents: 3000 }),
        '2026-10-10'
      );
      const openAfter = await CardInvoiceRepository.getOpenCents(small.id);
      expect(openAfter).toBe(10000);
      expect(
        checkRuleLimit({
          limitCents: small.limit_cents,
          openCents: openAfter,
          amountCents: 3000,
          currentRuleAmountCents: 3000,
        }).exceeds
      ).toBe(false);
      expect(rule.card_id).toBe(small.id);
    });
  });

  describe('formulário de transação (8.4)', () => {
    /** Mesmo dado que o formulário monta para despesa mensal com repetição. */
    const formRule = (extra: Record<string, unknown> = {}) => ({
      category_id: 'cat-fun',
      type: 'expense' as const,
      amount_cents: 4990,
      description: 'Streaming',
      frequency: 'monthly' as const,
      day_of_month: 10,
      weekday: null,
      start_date: '2026-10-10',
      end_date: null,
      is_active: 1,
      ...extra,
    });

    /** Mesmo dado que o formulário monta ao editar com "esta e as seguintes". */
    const futureRuleUpdate = (rule: any, values: { category_id: string; amount_cents: number; description: string }) => ({
      id: rule.id,
      category_id: values.category_id,
      type: 'expense' as const,
      amount_cents: values.amount_cents,
      description: values.description,
      frequency: rule.frequency,
      day_of_month: rule.day_of_month,
      weekday: rule.weekday,
      start_date: rule.start_date,
      end_date: rule.end_date,
      is_active: rule.is_active,
    });

    it('despesa mensal no cartão cria a regra com card_id e a primeira ocorrência na fatura certa', async () => {
      // Fecha dia 20: 25/10 entra na fatura de novembro; 10/10 na de outubro
      const { rule, firstTransaction } = await RecurringRepository.createWithFirstOccurrence(
        formRule({ start_date: '2026-10-25', day_of_month: 25 }),
        '2026-10-25'
      );
      const { rule: early } = await RecurringRepository.createWithFirstOccurrence(
        formRule({ description: 'Cedo', card_id: card.id }),
        '2026-10-10'
      );
      expect(rule.card_id ?? null).toBeNull(); // sem card_id no formulário a regra é da conta

      const { rule: onCard, firstTransaction: first } = await RecurringRepository.createWithFirstOccurrence(
        formRule({ start_date: '2026-10-25', day_of_month: 25, description: 'No cartão', card_id: card.id }),
        '2026-10-25'
      );
      expect(onCard.card_id).toBe(card.id);
      expect(first.card_id).toBe(card.id);
      expect(first.installment_group_id ?? null).toBeNull();
      expect(firstTransaction.card_id ?? null).toBeNull();

      const oct = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-25');
      const nov = await CardInvoiceRepository.getInvoice(card.id, '2026-11', '2026-10-25');
      expect(oct.purchases.map((p: any) => p.recurring_rule_id)).toEqual([early.id]);
      expect(nov.purchases.map((p: any) => p.recurring_rule_id)).toEqual([onCard.id]);
      // Só a regra do cartão mexe nas faturas; o saldo da conta só muda pelas da conta
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(account0 - 4990);
    });

    it('semanal e anual no cartão também criam a regra com o cartão', async () => {
      for (const [frequency, extra] of [
        ['weekly', { weekday: 2, day_of_month: null, start_date: '2026-10-06' }],
        ['yearly', { day_of_month: 10 }],
      ] as const) {
        const { rule, firstTransaction } = await RecurringRepository.createWithFirstOccurrence(
          formRule({ frequency, card_id: card.id, ...extra }),
          (extra as any).start_date ?? '2026-10-10'
        );
        expect(rule.card_id).toBe(card.id);
        expect(rule.frequency).toBe(frequency);
        expect(firstTransaction.card_id).toBe(card.id);
      }
    });

    it('compra no cartão sem repetir e sem parcelar continua igual: compra simples, sem regra', async () => {
      const tx = await TransactionRepository.create({
        category_id: 'cat-fun',
        type: 'expense',
        amount_cents: 7000,
        description: 'Cinema',
        date: '2026-10-12',
        card_id: card.id,
      });
      expect(tx.card_id).toBe(card.id);
      expect(tx.recurring_rule_id ?? null).toBeNull();
      expect(tx.installment_group_id ?? null).toBeNull();
      expect(await mockDb.getAllAsync(`SELECT id FROM recurring_rules;`)).toHaveLength(0);
    });

    it('receita recorrente continua só na conta', async () => {
      const { rule, firstTransaction } = await RecurringRepository.createWithFirstOccurrence(
        formRule({ type: 'income', category_id: 'cat-in', description: 'Salário', card_id: null }),
        '2026-10-10'
      );
      expect(rule.card_id ?? null).toBeNull();
      expect(firstTransaction.card_id ?? null).toBeNull();
    });

    it('fatura reaberta por uma ocorrência atrasada criada pelo formulário', async () => {
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 10000,
        date: '2026-10-05',
        card_id: card.id,
      });
      await CardInvoiceRepository.payInvoice({
        card_id: card.id,
        invoice_month: '2026-10',
        amount_cents: 10000,
        paid_date: '2026-10-27',
      });
      expect(
        (await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-28')).status
      ).toBe('paid');

      // Ocorrência com data passada, dentro da fatura de outubro já paga
      await RecurringRepository.createWithFirstOccurrence(
        formRule({ card_id: card.id, start_date: '2026-10-12', day_of_month: 12 }),
        '2026-10-12'
      );
      const inv = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-10-28');
      expect(inv.status).not.toBe('paid');
      expect(inv.to_pay_cents).toBe(4990);
      expect(inv.paid_cents).toBe(10000);
      expect(inv.payments).toHaveLength(1);
    });

    describe('edição de uma ocorrência no cartão', () => {
      async function occurrenceOnCard() {
        const rule = await RecurringRepository.create(formRule({ card_id: card.id }));
        await RecurringRepository.generateDue('2026-12-31');
        const txs = await cardTxs(rule.id);
        return { rule: await RecurringRepository.getById(rule.id), txs };
      }

      const asForm = (tx: any, extra: Record<string, unknown> = {}) => ({
        id: tx.id,
        category_id: tx.category_id,
        type: tx.type,
        amount_cents: tx.amount_cents,
        description: tx.description,
        date: tx.date,
        card_id: tx.card_id ?? null,
        ...extra,
      });

      it('só esta: descrição e categoria mudam, o cartão e a regra ficam como estão', async () => {
        const { rule, txs } = await occurrenceOnCard();
        const updated = await TransactionRepository.update(
          asForm(txs[1], { description: 'Só este mês', category_id: 'cat-food' })
        );
        expect(updated.description).toBe('Só este mês');
        expect(updated.category_id).toBe('cat-food');
        expect(updated.card_id).toBe(card.id);
        expect(updated.recurring_rule_id).toBe(rule.id);
        expect(updated.installment_group_id ?? null).toBeNull();
        const after = await RecurringRepository.getById(rule.id);
        expect(after.description).toBe('Streaming');
        expect(after.card_id).toBe(card.id);
        // As outras ocorrências não mudaram
        const others = await cardTxs(rule.id);
        expect(others[0].description).toBe('Streaming');
        expect(others[2].description).toBe('Streaming');
      });

      it('esta e as seguintes: a regra muda, o card_id dela não, e as próximas saem com o novo texto', async () => {
        const { rule, txs } = await occurrenceOnCard();
        expect(txs).toHaveLength(3);
        // Passos do formulário: atualiza a ocorrência e depois a regra, sem card_id
        await TransactionRepository.update(
          asForm(txs[2], { description: 'Streaming Plus', category_id: 'cat-food' })
        );
        await RecurringRepository.update(
          futureRuleUpdate(rule, {
            category_id: 'cat-food',
            amount_cents: txs[2].amount_cents,
            description: 'Streaming Plus',
          })
        );
        const after = await RecurringRepository.getById(rule.id);
        expect(after.card_id).toBe(card.id);
        expect(after.card_name).toBe('Nubank');
        expect(after.description).toBe('Streaming Plus');
        expect(after.category_id).toBe('cat-food');

        await RecurringRepository.generateDue('2027-02-28');
        const all = await cardTxs(rule.id);
        expect(all.map((t: any) => t.description)).toEqual([
          'Streaming',
          'Streaming',
          'Streaming Plus',
          'Streaming Plus',
          'Streaming Plus',
        ]);
        expect(all.every((t: any) => t.card_id === card.id)).toBe(true);
        expect(all.every((t: any) => t.installment_group_id === null)).toBe(true);
      });

      it('o cartão não muda por aqui: nem para outro cartão nem para a conta', async () => {
        const { txs } = await occurrenceOnCard();
        const other = await CardRepository.create({
          name: 'Outro',
          limit_cents: 100000,
          closing_day: 5,
          due_day: 12,
        });
        await expect(
          TransactionRepository.update(asForm(txs[0], { card_id: other.id }))
        ).rejects.toThrow(/muda pela regra recorrente/);
        await expect(
          TransactionRepository.update(asForm(txs[0], { card_id: null }))
        ).rejects.toThrow(/muda pela regra recorrente/);
      });

      it('valor e data seguem travados em fatura paga, e descrição e categoria continuam livres', async () => {
        const { rule, txs } = await occurrenceOnCard();
        await CardInvoiceRepository.payInvoice({
          card_id: card.id,
          invoice_month: '2026-10',
          amount_cents: 4990,
          paid_date: '2026-10-27',
        });
        await expect(
          TransactionRepository.update(asForm(txs[0], { amount_cents: 100 }))
        ).rejects.toThrow(/fatura/i);
        await expect(
          TransactionRepository.update(asForm(txs[0], { date: '2026-10-11' }))
        ).rejects.toThrow(/fatura/i);
        const ok = await TransactionRepository.update(
          asForm(txs[0], { description: 'Renomeada', category_id: 'cat-food' })
        );
        expect(ok.description).toBe('Renomeada');
        // As seguintes (fatura de novembro, em aberto) editam tudo
        const next = await TransactionRepository.update(asForm(txs[1], { amount_cents: 5500 }));
        expect(next.amount_cents).toBe(5500);
        expect((await RecurringRepository.getById(rule.id)).card_id).toBe(card.id);
      });

      it('regra da conta continua como antes: edita, "esta e as seguintes" não põe cartão', async () => {
        const rule = await RecurringRepository.create(formRule({ category_id: 'cat-food' }));
        await RecurringRepository.generateDue('2026-12-31');
        const txs = await cardTxs(rule.id);
        const edited = await TransactionRepository.update(
          asForm(txs[1], { description: 'Aluguel novo', amount_cents: 6000 })
        );
        expect(edited.amount_cents).toBe(6000);
        expect(edited.card_id ?? null).toBeNull();
        await RecurringRepository.update(
          futureRuleUpdate(await RecurringRepository.getById(rule.id), {
            category_id: 'cat-food',
            amount_cents: 6000,
            description: 'Aluguel novo',
          })
        );
        const after = await RecurringRepository.getById(rule.id);
        expect(after.card_id ?? null).toBeNull();
        expect(after.amount_cents).toBe(6000);
      });
    });

    describe('exclusão', () => {
      it('excluir uma ocorrência no cartão tira o valor da fatura e do limite', async () => {
        const rule = await RecurringRepository.create(formRule({ card_id: card.id, start_date: '2026-10-10' }));
        await RecurringRepository.generateDue('2026-12-31');
        const txs = await cardTxs(rule.id);
        expect(txs).toHaveLength(3);

        const before = await CardInvoiceRepository.getInvoice(card.id, '2026-11', '2026-12-31');
        expect(before.total_cents).toBe(4990);
        await TransactionRepository.delete(txs[1].id); // 10/11: fatura de novembro
        const after = await CardInvoiceRepository.getInvoice(card.id, '2026-11', '2026-12-31');
        expect(after.total_cents).toBe(0);
        expect(await CardInvoiceRepository.getOpenCents(card.id)).toBe(2 * 4990);
        // As outras faturas continuam
        const oct = await CardInvoiceRepository.getInvoice(card.id, '2026-10', '2026-12-31');
        expect(oct.total_cents).toBe(4990);
      });

      it('excluir a ocorrência de fatura paga continua bloqueado', async () => {
        const rule = await RecurringRepository.create(formRule({ card_id: card.id }));
        await RecurringRepository.generateDue('2026-10-31');
        const [tx] = await cardTxs(rule.id);
        await CardInvoiceRepository.payInvoice({
          card_id: card.id,
          invoice_month: '2026-10',
          amount_cents: 4990,
          paid_date: '2026-10-27',
        });
        await expect(TransactionRepository.delete(tx.id)).rejects.toThrow(/fatura/i);
      });

      it('excluir a regra mantém as compras anteriores no cartão e a fatura não muda', async () => {
        const rule = await RecurringRepository.create(formRule({ card_id: card.id }));
        await RecurringRepository.generateDue('2026-12-31');
        const totalBefore = await CardInvoiceRepository.getOpenCents(card.id);
        await RecurringRepository.delete(rule.id);
        expect(await CardInvoiceRepository.getOpenCents(card.id)).toBe(totalBefore);
        expect(await RecurringRepository.generateDue('2027-06-30')).toBe(0);
      });

      it('excluir só a última ocorrência: a mesma regra da conta vale no cartão (volta ao abrir o app)', async () => {
        // Comportamento atual, igual para a conta e o cartão: a geração parte da última
        // ocorrência existente, então a que foi excluída é gerada de novo. Está nas pendências.
        const onAccount = await RecurringRepository.create(formRule({ category_id: 'cat-food', description: 'Conta' }));
        const onCard = await RecurringRepository.create(formRule({ card_id: card.id, description: 'Cartão' }));
        await RecurringRepository.generateDue('2026-11-30');
        for (const rule of [onAccount, onCard]) {
          const txs = await cardTxs(rule.id);
          await TransactionRepository.delete(txs[txs.length - 1].id);
          expect(await cardTxs(rule.id)).toHaveLength(1);
        }
        await RecurringRepository.generateDue('2026-11-30');
        expect(await cardTxs(onAccount.id)).toHaveLength(2);
        expect(await cardTxs(onCard.id)).toHaveLength(2);
      });
    });
  });

  describe('Próximas Contas e acabamentos (8.5)', () => {
    const rule5 = (extra: Record<string, unknown> = {}) =>
      monthlyRule(10, '2026-09-10', { ...extra });

    /** O que a Home faz: lê regras e faturas dos repositórios e monta a lista. */
    async function homeList(today: string): Promise<any[]> {
      return buildUpcomingBills({
        today,
        invoices: await CardInvoiceRepository.listUpcoming(today, 30),
        rules: await RecurringRepository.list(),
      });
    }

    it('sem duplicar: a ocorrência de hoje já gerada some do cálculo (conta e cartão)', async () => {
      const onAccount = await RecurringRepository.create(
        rule5({ category_id: 'cat-food', description: 'Conta' })
      );
      const onCard = await RecurringRepository.create(rule5({ card_id: card.id, description: 'Cartão' }));
      await RecurringRepository.generateDue('2026-11-10'); // gera até hoje, inclusive o dia 10

      const items = await homeList('2026-11-10');
      const rules = items.filter((i) => i.kind === 'rule');
      // Só as de 10/12; nada de 10/11 (já virou transação e fatura)
      expect(rules.map((i) => [i.ruleId, i.date]).sort()).toEqual(
        [
          [onAccount.id, '2026-12-10'],
          [onCard.id, '2026-12-10'],
        ].sort()
      );
    });

    it('antes de gerar, a de hoje aparece uma vez; depois de gerar, deixa de aparecer', async () => {
      const r = await RecurringRepository.create(rule5({ category_id: 'cat-food' }));
      await RecurringRepository.generateDue('2026-11-09');
      let items = (await homeList('2026-11-10')).filter((i) => i.ruleId === r.id);
      expect(items.map((i) => i.date)).toEqual(['2026-11-10', '2026-12-10']);
      await RecurringRepository.generateDue('2026-11-10');
      items = (await homeList('2026-11-10')).filter((i) => i.ruleId === r.id);
      expect(items.map((i) => i.date)).toEqual(['2026-12-10']);
    });

    it('regra de cartão futura mostra o cartão e a fatura certa; arquivado some', async () => {
      const r = await RecurringRepository.create(rule5({ card_id: card.id }));
      await RecurringRepository.generateDue('2026-11-12');
      let items = (await homeList('2026-11-12')).filter((i) => i.ruleId === r.id);
      expect(items).toHaveLength(1);
      expect(items[0].date).toBe('2026-12-10');
      expect(items[0].note).toBe('No cartão Nubank · entra na fatura de dez/2026');
      expect(items[0].cashOutflow).toBe(false);

      await CardRepository.archive(card.id);
      items = (await homeList('2026-11-12')).filter((i) => i.ruleId === r.id);
      expect(items).toEqual([]);
      await CardRepository.unarchive(card.id);
      items = (await homeList('2026-11-12')).filter((i) => i.ruleId === r.id);
      expect(items).toHaveLength(1);
    });

    it('a ocorrência de cartão depois de gerada aparece só dentro da fatura', async () => {
      const r = await RecurringRepository.create(rule5({ card_id: card.id }));
      await RecurringRepository.generateDue('2026-11-10');
      // 10/11 saiu da lista calculada e está na fatura de novembro
      const items = (await homeList('2026-11-10')).filter((i) => i.ruleId === r.id);
      expect(items.map((i) => i.date)).toEqual(['2026-12-10']);
      const nov = await CardInvoiceRepository.getInvoice(card.id, '2026-11', '2026-11-10');
      expect(nov.purchases.filter((p: any) => p.recurring_rule_id === r.id)).toHaveLength(1);
    });

    it('fatura vencida e não paga continua na lista como vencida e some ao pagar', async () => {
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 20000,
        date: '2026-10-05',
        card_id: card.id,
      }); // fatura de out: fecha 20/10, vence 27/10

      // Em 10/11 venceu há 14 dias
      let items = (await homeList('2026-11-10')).filter((i) => i.kind === 'invoice');
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ overdue: true, amount_cents: 20000 });
      expect(items[0].subtitle).toBe('Fatura de out/2026 • venceu em 27/10/2026');

      // Antes de vencer não está marcada
      items = (await homeList('2026-10-21')).filter((i) => i.kind === 'invoice');
      expect(items[0].overdue).toBe(false);

      await CardInvoiceRepository.payInvoice({
        card_id: card.id,
        invoice_month: '2026-10',
        amount_cents: 20000,
        paid_date: '2026-11-10',
      });
      expect(
        (await homeList('2026-11-10')).filter((i) => i.kind === 'invoice')
      ).toEqual([]);
    });

    it('fatura a vencer em até 30 dias continua como antes; mais longe não entra', async () => {
      await TransactionRepository.create({
        category_id: 'cat-food',
        type: 'expense',
        amount_cents: 9000,
        date: '2026-10-05',
        card_id: card.id,
      });
      const near = await CardInvoiceRepository.listUpcoming('2026-10-01', 30);
      expect(near.map((u: any) => [u.invoice_month, u.overdue])).toEqual([['2026-10', false]]);
      const far = await CardInvoiceRepository.listUpcoming('2026-08-01', 30);
      expect(far).toEqual([]);
    });

    it('a lista de recorrentes traz a última ocorrência gerada e o cartão', async () => {
      const r = await RecurringRepository.create(rule5({ card_id: card.id }));
      const before = (await RecurringRepository.list()).find((x: any) => x.id === r.id);
      expect(before.last_occurrence_date).toBeNull();
      await RecurringRepository.generateDue('2026-11-10');
      const after = (await RecurringRepository.list()).find((x: any) => x.id === r.id);
      expect(after.last_occurrence_date).toBe('2026-11-10');
      expect(after.card_closing_day).toBe(20);
      await CardRepository.archive(card.id);
      const paused = (await RecurringRepository.list()).find((x: any) => x.id === r.id);
      expect(getRuleCardState(paused).pausedByArchivedCard).toBe(true);
    });

    it('apagar cartão com regra continua bloqueado, com mensagem clara e a opção de arquivar', async () => {
      const lonely = await CardRepository.create({
        name: 'Só regra',
        limit_cents: 100000,
        closing_day: 10,
        due_day: 15,
      });
      await RecurringRepository.create(rule5({ card_id: lonely.id }));
      let message = '';
      try {
        await CardRepository.delete(lonely.id);
      } catch (err: any) {
        message = err.message;
        expect(err.code).toBe('CARD_IN_USE');
      }
      expect(message).toContain('regras recorrentes');
      expect(message).toContain('Exclua as regras ou troque o cartão delas em Recorrentes');
      expect(message).toContain('arquive o cartão');
      expect(await CardRepository.getById(lonely.id)).not.toBeNull();
    });
  });

  describe('backup', () => {
    const roundTrip = (payload: unknown) => JSON.parse(JSON.stringify(payload));

    async function rawTables() {
      const out: Record<string, unknown[]> = {};
      for (const t of [
        'recurring_rules',
        'credit_cards',
        'transactions',
        'card_payments',
        'budgets',
        'goals',
        'goal_contributions',
      ]) {
        out[t] = await mockDb.getAllAsync<any>(`SELECT * FROM ${t} ORDER BY id ASC;`);
      }
      return out;
    }

    async function seedCardRule() {
      const rule = await RecurringRepository.create(monthlyRule(10, '2026-10-10', { card_id: card.id }));
      await RecurringRepository.create(monthlyRule(12, '2026-10-12', { category_id: 'cat-food' }));
      await RecurringRepository.generateDue('2026-12-31');
      await CardInvoiceRepository.payInvoice({
        card_id: card.id,
        invoice_month: '2026-10',
        amount_cents: 1000,
        paid_date: '2026-10-27',
      });
      return rule;
    }

    it('ida e volta completa: regra no cartão, ocorrências, fatura e saldo idênticos', async () => {
      const rule = await seedCardRule();
      const rawBefore = await rawTables();
      const balance = await ReportRepository.getAvailableAccountBalance();
      const invoices = async () =>
        Promise.all(
          ['2026-10', '2026-11', '2026-12', '2027-01'].map((m) =>
            CardInvoiceRepository.getInvoice(card.id, m, '2026-12-31')
          )
        );
      const invoicesBefore = await invoices();

      const backup = roundTrip(await BackupRepository.exportBackupData());
      const exportedRule = backup.data.recurring_rules.find((r: any) => r.id === rule.id);
      expect(exportedRule.card_id).toBe(card.id);
      const accountRule = backup.data.recurring_rules.find((r: any) => r.id !== rule.id);
      expect(accountRule).toHaveProperty('card_id', null);
      expect(Object.keys(exportedRule).sort()).toEqual(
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
      const validated = validateBackupPayload(backup);
      expect(validated.valid).toBe(true);

      await BackupRepository.clearAllData();
      expect(await mockDb.getAllAsync(`SELECT id FROM recurring_rules;`)).toHaveLength(0);
      expect(await mockDb.getAllAsync(`SELECT id FROM credit_cards;`)).toHaveLength(0);

      await BackupRepository.importBackupData(validated.payload);
      expect(await rawTables()).toEqual(rawBefore);
      expect(await ReportRepository.getAvailableAccountBalance()).toBe(balance);
      expect(await invoices()).toEqual(invoicesBefore);

      // A regra continua viva: não duplica e segue o cartão restaurado
      expect(await RecurringRepository.generateDue('2026-12-31')).toBe(0);
      expect(await RecurringRepository.generateDue('2027-01-31')).toBe(2);
      const txs = await cardTxs(rule.id);
      expect(txs.at(-1).card_id).toBe(card.id);
    });

    it('importar sobre um banco que já tem regras no cartão troca tudo, respeitando as chaves estrangeiras', async () => {
      await seedCardRule();
      const rawBefore = await rawTables();
      const backup = roundTrip(await BackupRepository.exportBackupData());

      const extra = await CardRepository.create({
        name: 'Extra',
        limit_cents: 100000,
        closing_day: 1,
        due_day: 8,
      });
      await RecurringRepository.create(monthlyRule(5, '2026-10-05', { card_id: extra.id }));

      await BackupRepository.importBackupData(validateBackupPayload(backup).payload);
      expect(await rawTables()).toEqual(rawBefore);
    });

    it('v3 antigo, sem card_id nas regras, importa com o campo nulo', async () => {
      const backup = roundTrip(await BackupRepository.exportBackupData());
      backup.data.recurring_rules = [
        {
          id: 'rule-v3-old',
          category_id: 'cat-food',
          type: 'expense',
          amount_cents: 2500,
          description: 'Antiga',
          frequency: 'monthly',
          day_of_month: 3,
          weekday: null,
          start_date: '2026-01-03',
          end_date: null,
          is_active: 1,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ];
      backup.data.transactions = [];
      const validated = validateBackupPayload(backup);
      expect(validated.valid).toBe(true);
      expect(validated.payload.data.recurring_rules[0].card_id).toBeNull();
      await BackupRepository.importBackupData(validated.payload);
      const row = await mockDb.getFirstAsync<any>(`SELECT * FROM recurring_rules WHERE id = 'rule-v3-old';`);
      expect(row.card_id).toBeNull();
      expect(row.amount_cents).toBe(2500);
    });

    it('backup versão 2 com card_id perdido nas regras é importado com o campo descartado', async () => {
      const backup = {
        app: 'Guardô',
        version: 2,
        exported_at: '2026-10-26T12:00:00Z',
        data: {
          categories: [
            { id: 'cat-v', name: 'Saúde', icon: 'Heart', color: '#10B981', type: 'expense', is_default: 1, created_at: '2026-02-01' },
          ],
          recurring_rules: [
            { id: 'r2', category_id: 'cat-v', type: 'expense', amount_cents: 1000, description: null, frequency: 'monthly', day_of_month: 1, weekday: null, start_date: '2026-01-01', end_date: null, is_active: 1, created_at: '2026-01-01', card_id: 'fantasma' },
          ],
          transactions: [],
          budgets: [],
          goals: [],
          goal_contributions: [],
        },
      };
      const validated = validateBackupPayload(backup);
      expect(validated.valid).toBe(true);
      await BackupRepository.importBackupData(validated.payload);
      const row = await mockDb.getFirstAsync<any>(`SELECT card_id FROM recurring_rules WHERE id = 'r2';`);
      expect(row.card_id).toBeNull();
    });

    describe('arquivos inválidos novos não alteram nenhum dado', () => {
      const cases: [string, (b: any) => void, RegExp][] = [
        [
          'regra apontando para cartão inexistente',
          (b) => {
            b.data.recurring_rules.find((r: any) => r.card_id).card_id = 'cartao-fantasma';
          },
          /cartão inexistente/,
        ],
        [
          'regra de receita com cartão',
          (b) => {
            const r = b.data.recurring_rules.find((x: any) => x.card_id);
            r.type = 'income';
            r.category_id = 'cat-in';
          },
          /é uma receita, mas tem cartão/,
        ],
        [
          'card_id da regra com tipo errado',
          (b) => {
            b.data.recurring_rules.find((x: any) => x.card_id).card_id = 123;
          },
          /Formato de backup inválido/,
        ],
        [
          'card_id da regra vazio',
          (b) => {
            b.data.recurring_rules.find((x: any) => x.card_id).card_id = '';
          },
          /Formato de backup inválido/,
        ],
        [
          'parcela com recurring_rule_id',
          (b) => {
            const parcel = b.data.transactions.find((t: any) => t.installment_group_id);
            parcel.recurring_rule_id = b.data.recurring_rules[0].id;
            parcel.occurrence_date = '2030-01-01';
          },
          /não podem ser parceladas/,
        ],
      ];

      it.each(cases)('%s', async (_name, mutate, message) => {
        const rule = await seedCardRule();
        // Uma parcela para o último caso
        await mockDb.runAsync(
          `INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, card_id, installment_group_id, installment_no, installment_total)
           VALUES ('parcela-1', 'cat-fun', 'expense', 1000, 'Parcela', '2026-10-02', '2026-10-02', ?, 'grp-1', 1, 2),
                  ('parcela-2', 'cat-fun', 'expense', 1000, 'Parcela', '2026-11-02', '2026-10-02', ?, 'grp-1', 2, 2);`,
          [card.id, card.id]
        );
        expect(rule.id).toBeDefined();
        const rawBefore = await rawTables();
        const backup = roundTrip(await BackupRepository.exportBackupData());
        mutate(backup);

        const result = validateBackupPayload(backup);
        expect(result.valid).toBe(false);
        expect(result.error).toMatch(message);

        // O repositório valida de novo e recusa sem apagar nada
        await expect(BackupRepository.importBackupData(backup)).rejects.toThrow(message);
        expect(await rawTables()).toEqual(rawBefore);
      });
    });

    it('falha no meio da importação desfaz tudo, inclusive regras e cartões', async () => {
      await seedCardRule();
      const rawBefore = await rawTables();
      const backup = roundTrip(await BackupRepository.exportBackupData());
      const validated = validateBackupPayload(backup);

      const realRun = (mockDb as any).runAsync.bind(mockDb);
      const spy = jest
        .spyOn(mockDb as any, 'runAsync')
        .mockImplementation(async (...args: any[]) => {
          if (String(args[0]).includes('INSERT INTO card_payments')) {
            throw new Error('falha simulada');
          }
          return realRun(...args);
        });
      await expect(BackupRepository.importBackupData(validated.payload)).rejects.toThrow('falha simulada');
      spy.mockRestore();
      expect(await rawTables()).toEqual(rawBefore);
    });
  });
});
