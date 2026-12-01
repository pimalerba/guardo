/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `search-uuid-${++idCounter}`,
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

jest.mock('@/db', () => {
  const actualDb = jest.requireActual('@/db');
  return {
    ...actualDb,
    getDatabase: jest.fn(),
  };
});

const { TransactionRepository } = require('../TransactionRepository');
const { CardInvoiceRepository } = require('../CardInvoiceRepository');
const { getDatabase } = require('@/db');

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

describe('TransactionRepository.list: busca sem acentos, valor e período', () => {
  let db: SQLite.SQLiteDatabase;

  const add = (
    categoryId: string,
    description: string | null,
    amountCents: number,
    date: string,
    type: 'expense' | 'income' = 'expense'
  ) =>
    TransactionRepository.create({
      category_id: categoryId,
      type,
      amount_cents: amountCents,
      description,
      date,
    });

  const descriptions = async (filters: Record<string, unknown>) =>
    (await TransactionRepository.list(filters)).map((t: any) => t.description ?? '(sem)').sort();

  beforeEach(async () => {
    db = createSqliteAdapter();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    for (const [id, name] of [
      ['cat-agua', 'Água e Luz'],
      ['cat-mercado', 'Mercado'],
      ['cat-saude', 'Saúde'],
    ]) {
      await db.runAsync(
        `INSERT INTO categories (id, name, icon, color, type, is_default, created_at)
         VALUES (?, ?, 'Tag', '#F07167', 'expense', 0, '2026-01-01');`,
        [id, name]
      );
    }
    await add('cat-agua', 'Conta de Água', 8000, '2026-10-05');
    await add('cat-mercado', 'Pão de Açúcar', 25000, '2026-10-12');
    await add('cat-mercado', 'FEIRA', 4500, '2026-10-20');
    await add('cat-saude', 'Farmácia', 12000, '2026-11-03');
    await add('cat-mercado', null, 1500, '2026-11-10');
  });

  describe('texto', () => {
    it('"agua" e "água" acham "Água" na descrição, em qualquer caixa', async () => {
      for (const q of ['agua', 'água', 'AGUA', 'ÁGUA', 'Água']) {
        expect(await descriptions({ search: q })).toContain('Conta de Água');
      }
    });

    it('acha descrição com acento digitando sem acento e vice-versa', async () => {
      expect(await descriptions({ search: 'acucar' })).toEqual(['Pão de Açúcar']);
      expect(await descriptions({ search: 'pão de açúcar' })).toEqual(['Pão de Açúcar']);
      expect(await descriptions({ search: 'farmacia' })).toEqual(['Farmácia']);
      expect(await descriptions({ search: 'feira' })).toEqual(['FEIRA']);
    });

    it('acha pelo nome da categoria sem acento ("saude" acha "Saúde")', async () => {
      expect(await descriptions({ search: 'saude' })).toEqual(['Farmácia']);
      expect(await descriptions({ search: 'AGUA E LUZ' })).toEqual(['Conta de Água']);
    });

    it('acha também transações sem descrição pela categoria', async () => {
      expect(await descriptions({ search: 'mercado' })).toEqual([
        '(sem)',
        'FEIRA',
        'Pão de Açúcar',
      ]);
    });

    it('trata % e _ como texto comum, não como curinga', async () => {
      expect(await descriptions({ search: '%' })).toEqual([]);
      expect(await descriptions({ search: '_' })).toEqual([]);
    });

    it('busca vazia ou só com espaços não filtra', async () => {
      expect(await descriptions({ search: '   ' })).toHaveLength(5);
    });
  });

  describe('faixa de valor', () => {
    it('mínimo e máximo são inclusivos', async () => {
      expect(await descriptions({ minCents: 8000, maxCents: 12000 })).toEqual([
        'Conta de Água',
        'Farmácia',
      ]);
    });

    it('só mínimo ou só máximo', async () => {
      expect(await descriptions({ minCents: 12000 })).toEqual(['Farmácia', 'Pão de Açúcar']);
      expect(await descriptions({ maxCents: 4500 })).toEqual(['(sem)', 'FEIRA']);
    });

    it('mínimo maior que o máximo é invertido, não zera o resultado', async () => {
      expect(await descriptions({ minCents: 12000, maxCents: 8000 })).toEqual([
        'Conta de Água',
        'Farmácia',
      ]);
    });
  });

  describe('período de datas', () => {
    it('início e fim são inclusivos e atravessam meses', async () => {
      expect(await descriptions({ startDate: '2026-10-20', endDate: '2026-11-03' })).toEqual([
        'FEIRA',
        'Farmácia',
      ]);
    });

    it('só início ou só fim', async () => {
      expect(await descriptions({ startDate: '2026-11-01' })).toEqual(['(sem)', 'Farmácia']);
      expect(await descriptions({ endDate: '2026-10-05' })).toEqual(['Conta de Água']);
    });

    it('datas trocadas são invertidas', async () => {
      expect(await descriptions({ startDate: '2026-11-03', endDate: '2026-10-20' })).toEqual([
        'FEIRA',
        'Farmácia',
      ]);
    });

    it('data inválida é ignorada em vez de quebrar a consulta', async () => {
      expect(await descriptions({ startDate: '2026-1', endDate: 'abc' })).toHaveLength(5);
    });
  });

  it('combina texto, valor e período com tipo e categoria', async () => {
    expect(
      await descriptions({
        search: 'mercado',
        minCents: 5000,
        startDate: '2026-10-01',
        endDate: '2026-10-31',
      })
    ).toEqual(['Pão de Açúcar']);

    expect(await descriptions({ categoryId: 'cat-mercado', maxCents: 2000 })).toEqual(['(sem)']);
    expect(await descriptions({ type: 'income' })).toEqual([]);
  });

  it('continua respeitando o mês e o limite como antes', async () => {
    expect(await descriptions({ month: '2026-11' })).toEqual(['(sem)', 'Farmácia']);
    expect(await TransactionRepository.list({ limit: 2 })).toHaveLength(2);
  });
});

describe('CardInvoiceRepository.listPaymentsInRange', () => {
  it('traz pagamentos entre as datas, inclusive, de vários meses', async () => {
    const db = createSqliteAdapter();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    await db.runAsync(
      `INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
       VALUES ('card-1', 'PiBank', 500000, 5, 12, 0, '2026-01-01');`
    );
    for (const [id, month, paid] of [
      ['p1', '2026-09', '2026-10-10'],
      ['p2', '2026-10', '2026-11-12'],
      ['p3', '2026-11', '2026-12-12'],
    ]) {
      await db.runAsync(
        `INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
         VALUES (?, 'card-1', ?, 10000, ?, '2026-01-01');`,
        [id, month, paid]
      );
    }

    const found = await CardInvoiceRepository.listPaymentsInRange('2026-10-10', '2026-11-12');
    expect(found.map((p: any) => p.id).sort()).toEqual(['p1', 'p2']);
    expect(found[0].card_name).toBe('PiBank');
  });
});
