/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';
import { APP_LOCK_STORAGE_KEY } from '@/utils/appLock';

const { DatabaseSync } = require('node:sqlite');

const mockStore = new Map<string, string>();

jest.mock('expo-sqlite/kv-store', () => ({
  Storage: {
    getItemSync: (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null),
    getItemAsync: async (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null),
    setItemAsync: async (k: string, v: string) => {
      mockStore.set(k, v);
    },
  },
}));

jest.mock('expo-local-authentication', () => ({}));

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

const { BackupRepository } = require('../BackupRepository');
const { getDatabase } = require('@/db');
const { loadAppLockSettings, saveAppLockSettings } = require('@/utils/appLockNative');

function createSqliteAdapter(): SQLite.SQLiteDatabase {
  const syncDb = new DatabaseSync(':memory:');
  syncDb.exec('PRAGMA foreign_keys = ON;');
  syncDb.exec(migration001Initial.upSql);
  syncDb.exec(migration002Recurring.upSql);
  syncDb.exec(migration003CreditCards.upSql);
  syncDb.exec(migration004RecurringCards.upSql);

  return {
    async execAsync(sql: string) {
      syncDb.exec(sql);
    },
    async runAsync(sql: string, params: any[] = []) {
      const r = syncDb.prepare(sql).run(...params);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getFirstAsync(sql: string, params: any[] = []) {
      return syncDb.prepare(sql).get(...params) ?? null;
    },
    async getAllAsync(sql: string, params: any[] = []) {
      return syncDb.prepare(sql).all(...params);
    },
    async withTransactionAsync(task: () => Promise<unknown>) {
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
  } as unknown as SQLite.SQLiteDatabase;
}

describe('configuração do bloqueio x backup', () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    mockStore.clear();
    db = createSqliteAdapter();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    await saveAppLockSettings({ enabled: true, delay: '5min' });
  });

  it('o backup v3 não contém a configuração do bloqueio e o formato não muda', async () => {
    const payload = await BackupRepository.exportBackupData();
    expect(payload.version).toBe(3);
    expect(Object.keys(payload).sort()).toEqual(['app', 'data', 'exported_at', 'version']);
    expect(Object.keys(payload.data).sort()).toEqual([
      'budgets',
      'card_payments',
      'categories',
      'credit_cards',
      'goal_contributions',
      'goals',
      'recurring_rules',
      'transactions',
    ]);
    const json = JSON.stringify(payload);
    expect(json).not.toMatch(/app_lock|bloqueio|delay/i);
  });

  it('a configuração não fica em app_meta (banco)', async () => {
    const rows = await db.getAllAsync<{ key: string }>('SELECT key FROM app_meta;');
    expect(rows.some((r) => /lock|bloqueio/i.test(r.key))).toBe(false);
    expect(mockStore.has(APP_LOCK_STORAGE_KEY)).toBe(true);
  });

  it('Limpar dados não apaga nem altera a configuração', async () => {
    await BackupRepository.clearAllData();
    expect(await loadAppLockSettings()).toEqual({ enabled: true, delay: '5min' });
  });

  it('Importar backup não apaga nem altera a configuração', async () => {
    const payload = await BackupRepository.exportBackupData();
    await BackupRepository.importBackupData(payload);
    expect(await loadAppLockSettings()).toEqual({ enabled: true, delay: '5min' });
  });
});
