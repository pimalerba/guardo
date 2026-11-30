/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

let idCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `card-uuid-${++idCounter}`,
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

let mockDb: SQLite.SQLiteDatabase;
jest.mock('@/db', () => ({
  getDatabase: async () => mockDb,
  runInTransaction: async (db: any, task: (txn: any) => Promise<any>) => task(db),
}));

const { CardRepository, isCardError } = require('../CardRepository');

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
  };
  return adapter as unknown as SQLite.SQLiteDatabase;
}

const baseInput = {
  name: 'Nubank',
  limit_cents: 500000,
  closing_day: 25,
  due_day: 5,
};

describe('CardRepository', () => {
  beforeEach(async () => {
    mockDb = createSqliteAdapter();
    await mockDb.runAsync(
      `INSERT INTO categories (id, name, icon, color, type, is_default, created_at)
       VALUES ('cat-1', 'Compras', 'ShoppingBag', '#6366F1', 'expense', 1, '2026-01-01T00:00:00Z');`
    );
  });

  it('cria um cartão e o encontra por id', async () => {
    const card = await CardRepository.create({ ...baseInput, name: '  Nubank  ' });

    expect(card).toMatchObject({
      name: 'Nubank',
      limit_cents: 500000,
      closing_day: 25,
      due_day: 5,
      archived: 0,
    });
    expect(card.id).toBeTruthy();

    const found = await CardRepository.getById(card.id);
    expect(found).toEqual(card);
    expect(await CardRepository.getById('inexistente')).toBeNull();
  });

  it('lista separando ativos e arquivados, em ordem alfabética', async () => {
    const b = await CardRepository.create({ ...baseInput, name: 'Banco B' });
    await CardRepository.create({ ...baseInput, name: 'Água Card' });
    const c = await CardRepository.create({ ...baseInput, name: 'Cartão C' });
    await CardRepository.archive(c.id);

    const list = await CardRepository.list();
    expect(list.active.map((x: any) => x.name)).toEqual(['Banco B', 'Água Card']);
    expect(list.archived.map((x: any) => x.id)).toEqual([c.id]);
    expect(list.active.some((x: any) => x.id === b.id)).toBe(true);
  });

  it('edita nome, limite e dias', async () => {
    const card = await CardRepository.create(baseInput);
    const updated = await CardRepository.update({
      id: card.id,
      name: 'Nubank Ultravioleta',
      limit_cents: 900000,
      closing_day: 31,
      due_day: 10,
    });

    expect(updated).toMatchObject({
      id: card.id,
      name: 'Nubank Ultravioleta',
      limit_cents: 900000,
      closing_day: 31,
      due_day: 10,
      archived: 0,
      created_at: card.created_at,
    });
  });

  it('permite editar um cartão mantendo o próprio nome', async () => {
    const card = await CardRepository.create(baseInput);
    await expect(
      CardRepository.update({ ...baseInput, id: card.id, limit_cents: 700000 })
    ).resolves.toMatchObject({ limit_cents: 700000 });
  });

  it('recusa nomes duplicados entre ativos, sem diferenciar maiúsculas e acentos', async () => {
    await CardRepository.create({ ...baseInput, name: 'Itaú Platinum' });

    await expect(
      CardRepository.create({ ...baseInput, name: 'itau  platinum' })
    ).rejects.toMatchObject({ code: 'CARD_DUPLICATE_NAME' });

    const other = await CardRepository.create({ ...baseInput, name: 'Outro' });
    await expect(
      CardRepository.update({ ...baseInput, id: other.id, name: 'ITAÚ PLATINUM' })
    ).rejects.toMatchObject({ code: 'CARD_DUPLICATE_NAME' });
  });

  it('libera o nome ao arquivar e recusa desarquivar se o nome já foi retomado', async () => {
    const first = await CardRepository.create({ ...baseInput, name: 'Inter' });
    await CardRepository.archive(first.id);

    const second = await CardRepository.create({ ...baseInput, name: 'Inter' });
    expect(second.id).not.toBe(first.id);

    await expect(CardRepository.unarchive(first.id)).rejects.toMatchObject({
      code: 'CARD_DUPLICATE_NAME',
    });

    await CardRepository.archive(second.id);
    const restored = await CardRepository.unarchive(first.id);
    expect(restored.archived).toBe(0);
  });

  it('arquiva e desarquiva', async () => {
    const card = await CardRepository.create(baseInput);

    const archived = await CardRepository.archive(card.id);
    expect(archived.archived).toBe(1);

    const restored = await CardRepository.unarchive(card.id);
    expect(restored.archived).toBe(0);
  });

  it('apaga um cartão sem compras nem pagamentos', async () => {
    const card = await CardRepository.create(baseInput);
    await CardRepository.delete(card.id);
    expect(await CardRepository.getById(card.id)).toBeNull();
  });

  it('bloqueia apagar cartão com compras, com mensagem clara', async () => {
    const card = await CardRepository.create(baseInput);
    await mockDb.runAsync(
      `INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, card_id)
       VALUES ('tx-1', 'cat-1', 'expense', 10000, 'Compra', '2026-02-01', '2026-02-01T10:00:00Z', ?);`,
      [card.id]
    );

    let caught: unknown;
    try {
      await CardRepository.delete(card.id);
    } catch (err) {
      caught = err;
    }

    expect(isCardError(caught, 'CARD_IN_USE')).toBe(true);
    expect((caught as Error).message).toMatch(/não pode ser apagado/);
    expect((caught as Error).message).toMatch(/Arquive/);
    expect(await CardRepository.getById(card.id)).not.toBeNull();
    expect(await CardRepository.getUsage(card.id)).toEqual({ purchases: 1, payments: 0, rules: 0 });
  });

  it('bloqueia apagar cartão com pagamentos de fatura', async () => {
    const card = await CardRepository.create(baseInput);
    await mockDb.runAsync(
      `INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
       VALUES ('pay-1', ?, '2026-02', 5000, '2026-02-10', '2026-02-10T10:00:00Z');`,
      [card.id]
    );

    await expect(CardRepository.delete(card.id)).rejects.toMatchObject({
      code: 'CARD_IN_USE',
    });
    expect(await CardRepository.getById(card.id)).not.toBeNull();
    expect(await CardRepository.getUsage(card.id)).toEqual({ purchases: 0, payments: 1, rules: 0 });
  });

  it('um cartão arquivado com compras continua bloqueado para exclusão', async () => {
    const card = await CardRepository.create(baseInput);
    await mockDb.runAsync(
      `INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, card_id)
       VALUES ('tx-2', 'cat-1', 'expense', 2000, 'Compra', '2026-02-01', '2026-02-01T10:00:00Z', ?);`,
      [card.id]
    );
    await CardRepository.archive(card.id);

    await expect(CardRepository.delete(card.id)).rejects.toMatchObject({
      code: 'CARD_IN_USE',
    });
  });

  it('rejeita dados inválidos e cartões inexistentes', async () => {
    await expect(CardRepository.create({ ...baseInput, name: '   ' })).rejects.toMatchObject({
      code: 'CARD_INVALID',
    });
    await expect(
      CardRepository.create({ ...baseInput, limit_cents: 0 })
    ).rejects.toMatchObject({ code: 'CARD_INVALID' });
    await expect(
      CardRepository.create({ ...baseInput, closing_day: 32 })
    ).rejects.toMatchObject({ code: 'CARD_INVALID' });
    await expect(
      CardRepository.create({ ...baseInput, due_day: 0 })
    ).rejects.toMatchObject({ code: 'CARD_INVALID' });

    await expect(CardRepository.archive('nao-existe')).rejects.toMatchObject({
      code: 'CARD_NOT_FOUND',
    });
    await expect(CardRepository.delete('nao-existe')).rejects.toMatchObject({
      code: 'CARD_NOT_FOUND',
    });
  });
});
