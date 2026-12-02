/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';
import { seedDefaultCategories } from '@/db/seed';
import { DEFAULT_REMINDER_PREFS, REMINDER_STORAGE_KEY } from '@/utils/reminders';

const { DatabaseSync } = require('node:sqlite');

const mockStore = new Map<string, string>();
const mockScheduled = new Map<string, any>();
const mockPermission = { granted: true, afterRequest: true };

jest.mock('expo-sqlite/kv-store', () => ({
  Storage: {
    getItemSync: (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null),
    getItemAsync: async (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null),
    setItemAsync: async (k: string, v: string) => {
      mockStore.set(k, v);
    },
  },
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Linking: { openSettings: jest.fn(async () => {}) },
}));

jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  AndroidImportance: { DEFAULT: 5 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: mockPermission.granted })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: mockPermission.afterRequest })),
  getAllScheduledNotificationsAsync: jest.fn(async () =>
    [...mockScheduled.keys()].map((identifier) => ({ identifier }))
  ),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
    mockScheduled.delete(id);
  }),
  scheduleNotificationAsync: jest.fn(async (request: any) => {
    mockScheduled.set(request.identifier, request);
    return request.identifier;
  }),
  getExpoPushTokenAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
}));

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

let mockIdCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `reminder-uuid-${++mockIdCounter}`,
}));

jest.mock('@/db', () => {
  const actualDb = jest.requireActual('@/db');
  return { ...actualDb, getDatabase: jest.fn() };
});

const Notifications = require('expo-notifications');
const { getDatabase } = require('@/db');
const { BackupRepository } = require('../BackupRepository');
const { CardRepository } = require('../CardRepository');
const { CardInvoiceRepository } = require('../CardInvoiceRepository');
const { RecurringRepository } = require('../RecurringRepository');
const { TransactionRepository } = require('../TransactionRepository');
const native = require('@/utils/reminderNative');
const { syncReminders, toggleReminders } = require('@/utils/reminderActions');

const NOW = new Date(2026, 11, 2, 8, 0);
const deps = { ...native.reminderSyncDeps, now: () => NOW };
const ON = { ...DEFAULT_REMINDER_PREFS, enabled: true };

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

describe('lembretes com banco e expo-notifications simulado', () => {
  let db: SQLite.SQLiteDatabase;
  let categoryId: string;

  beforeEach(async () => {
    mockStore.clear();
    mockScheduled.clear();
    mockPermission.granted = true;
    mockPermission.afterRequest = true;
    jest.clearAllMocks();
    db = createSqliteAdapter();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    await seedDefaultCategories(db);
    const row = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM categories WHERE type = 'expense' LIMIT 1;`
    );
    categoryId = row!.id;
    await native.saveReminderPrefs(ON);
  });

  const createRule = () =>
    RecurringRepository.create({
      category_id: categoryId,
      type: 'expense',
      amount_cents: 12000,
      description: 'Conta de Luz',
      frequency: 'monthly',
      day_of_month: 10,
      start_date: '2026-12-10',
      end_date: '2026-12-31',
    });

  async function createInvoice() {
    const card = await CardRepository.create({
      name: 'PiBank',
      limit_cents: 500000,
      closing_day: 5,
      due_day: 15,
    });
    await TransactionRepository.create({
      category_id: categoryId,
      type: 'expense',
      amount_cents: 45000,
      date: '2026-12-01',
      card_id: card.id,
    });
    return card;
  }

  it('agenda por data, com identificador estável e sem duplicar ao repetir', async () => {
    await createRule();
    await syncReminders(deps);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(1);
    const [request] = [...mockScheduled.values()];
    expect(request.identifier).toMatch(/^guardo-bill:rule_/);
    expect(request.content.title).toBe('Conta de Luz vence amanhã');
    expect(request.trigger.type).toBe('date');
    expect(request.trigger.date).toEqual(new Date(2026, 11, 9, 9, 0));
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(Notifications.getDevicePushTokenAsync).not.toHaveBeenCalled();
  });

  it('cancela só os avisos do Guardô', async () => {
    mockScheduled.set('outro-app', {});
    mockScheduled.set('guardo-bill:antigo', {});
    await syncReminders(deps);
    expect([...mockScheduled.keys()]).toEqual(['outro-app']);
  });

  it('regra pausada ou apagada deixa de avisar', async () => {
    const rule = await createRule();
    await syncReminders(deps);
    await RecurringRepository.toggleActive(rule.id, false);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);
    await RecurringRepository.toggleActive(rule.id, true);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(1);
    await RecurringRepository.delete(rule.id);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);
  });

  it('fatura a pagar avisa; paga deixa de avisar', async () => {
    const card = await createInvoice();
    await syncReminders(deps);
    const [request] = [...mockScheduled.values()];
    expect(request.content.title).toBe('Fatura PiBank vence amanhã');
    expect(request.content.data.invoice).toEqual({ cardId: card.id, invoiceMonth: '2026-12' });

    await CardInvoiceRepository.payInvoice({
      card_id: card.id,
      invoice_month: '2026-12',
      amount_cents: 45000,
      paid_date: '2026-12-02',
    });
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);
  });

  it('cartão arquivado não avisa', async () => {
    const card = await createInvoice();
    await db.runAsync('UPDATE credit_cards SET archived = 1 WHERE id = ?;', [card.id]);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);
  });

  it('desligar cancela os avisos', async () => {
    await createRule();
    await syncReminders(deps);
    await native.saveReminderPrefs({ ...ON, enabled: false });
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);
  });

  it('reagendar sem permissão não pede nada e não agenda', async () => {
    await createRule();
    mockPermission.granted = false;
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('permissão negada ao ligar: continua desligado', async () => {
    mockStore.clear();
    mockPermission.granted = false;
    mockPermission.afterRequest = false;
    const result = await toggleReminders(DEFAULT_REMINDER_PREFS, true, {
      requestPermission: native.requestReminderPermission,
      save: native.saveReminderPrefs,
    });
    expect(result).toEqual({ prefs: DEFAULT_REMINDER_PREFS, changed: false, denied: true });
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockStore.has(REMINDER_STORAGE_KEY)).toBe(false);
  });

  it('permissão concedida liga; desligar não pede permissão', async () => {
    mockPermission.granted = false;
    const actions = {
      requestPermission: native.requestReminderPermission,
      save: native.saveReminderPrefs,
    };
    const on = await toggleReminders(DEFAULT_REMINDER_PREFS, true, actions);
    expect(on.prefs.enabled).toBe(true);
    jest.clearAllMocks();
    const off = await toggleReminders(on.prefs, false, actions);
    expect(off.prefs.enabled).toBe(false);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('preferências ficam fora do backup v3', async () => {
    const payload = await BackupRepository.exportBackupData();
    expect(payload.version).toBe(3);
    expect(Object.keys(payload).sort()).toEqual(['app', 'data', 'exported_at', 'version']);
    expect(JSON.stringify(payload)).not.toMatch(/lembrete|reminder|leadDays|showAmounts/i);
    const meta = await db.getAllAsync<{ key: string }>('SELECT key FROM app_meta;');
    expect(meta.some((r) => /lembrete|reminder/i.test(r.key))).toBe(false);
  });

  it('Limpar dados e Importar backup preservam as preferências', async () => {
    const prefs = { enabled: true, leadDays: 3 as const, time: '18:30', showAmounts: true };
    await native.saveReminderPrefs(prefs);
    await createRule();
    const payload = await BackupRepository.exportBackupData();

    await BackupRepository.clearAllData();
    expect(await native.loadReminderPrefs()).toEqual(prefs);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(0);

    await BackupRepository.importBackupData(payload);
    expect(await native.loadReminderPrefs()).toEqual(prefs);
    await syncReminders(deps);
    expect(mockScheduled.size).toBe(1);
  });
});

describe('fila de reagendamento', () => {
  const { createSyncQueue } = require('@/utils/reminderActions');

  it('nunca roda duas vezes ao mesmo tempo e junta os pedidos em espera', async () => {
    let running = 0;
    let peak = 0;
    let runs = 0;
    const request = createSyncQueue(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      runs += 1;
    });
    const first = request();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.all([first, request(), request(), request()]);
    expect(peak).toBe(1);
    expect(runs).toBe(2);
  });
});
