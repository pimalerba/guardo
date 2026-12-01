/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `budget-uuid-${++idCounter}`,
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

const { BudgetRepository } = require('../BudgetRepository');
const { BackupRepository } = require('../BackupRepository');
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

describe('BudgetRepository: orçamento se repete no mês seguinte', () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = createSqliteAdapter();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    for (const [id, name] of [
      ['cat-a', 'Alimentação'],
      ['cat-b', 'Transporte'],
    ]) {
      await db.runAsync(
        `INSERT INTO categories (id, name, icon, color, type, is_default, created_at)
         VALUES (?, ?, 'Tag', '#F07167', 'expense', 0, '2026-01-01');`,
        [id, name]
      );
    }
  });

  const limitsOf = async (month: string) =>
    (await BudgetRepository.getByMonthWithUsage(month))
      .map((b: any) => [b.category_id, b.limit_cents])
      .sort();

  it('copia os limites do mês anterior ao abrir um mês vazio', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    await BudgetRepository.upsert({ category_id: 'cat-b', month: '2026-10', limit_cents: 20000 });

    expect(await limitsOf('2026-11')).toEqual([
      ['cat-a', 50000],
      ['cat-b', 20000],
    ]);
  });

  it('usa o mês anterior mais recente que tiver limites, pulando meses vazios', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-03', limit_cents: 10000 });
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-06', limit_cents: 30000 });

    expect(await limitsOf('2026-09')).toEqual([['cat-a', 30000]]);
  });

  it('não copia de meses posteriores nem quando não há mês anterior', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-12', limit_cents: 10000 });

    expect(await limitsOf('2026-11')).toEqual([]);
  });

  it('não mexe num mês que já tem limites', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    await BudgetRepository.upsert({ category_id: 'cat-b', month: '2026-11', limit_cents: 7000 });

    expect(await limitsOf('2026-11')).toEqual([['cat-b', 7000]]);
  });

  it('editar ou apagar um limite copiado afeta só aquele mês', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    await BudgetRepository.upsert({ category_id: 'cat-b', month: '2026-10', limit_cents: 20000 });

    const nov = await BudgetRepository.getByMonthWithUsage('2026-11');
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-11', limit_cents: 60000 });
    await BudgetRepository.delete(nov.find((b: any) => b.category_id === 'cat-b').id);

    expect(await limitsOf('2026-11')).toEqual([['cat-a', 60000]]);
    expect(await limitsOf('2026-10')).toEqual([
      ['cat-a', 50000],
      ['cat-b', 20000],
    ]);
  });

  it('apagar o último limite do mês não faz a cópia voltar', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    const nov = await BudgetRepository.getByMonthWithUsage('2026-11');
    await BudgetRepository.delete(nov[0].id);

    expect(await limitsOf('2026-11')).toEqual([]);
    expect(await limitsOf('2026-11')).toEqual([]);
  });

  it('mudar o mês anterior depois da cópia não altera o mês já copiado', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    await limitsOf('2026-11');
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 99000 });

    expect(await limitsOf('2026-11')).toEqual([['cat-a', 50000]]);
  });

  it('abrir o mesmo mês várias vezes não duplica nem falha', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    await Promise.all([limitsOf('2026-11'), limitsOf('2026-11')]);

    expect(await limitsOf('2026-11')).toEqual([['cat-a', 50000]]);
  });

  it('limpar todos os dados também apaga as marcações de meses', async () => {
    await BudgetRepository.upsert({ category_id: 'cat-a', month: '2026-10', limit_cents: 50000 });
    await limitsOf('2026-11');
    await BackupRepository.clearAllData();

    const marks = await db.getAllAsync(
      `SELECT key FROM app_meta WHERE key LIKE 'budget_month_resolved:%';`
    );
    expect(marks).toEqual([]);
  });
});
