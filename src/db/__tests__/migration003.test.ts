import { migration001Initial } from '../migrations/001_initial';
import { migration002Recurring } from '../migrations/002_recurring';
import { migration003CreditCards } from '../migrations/003_credit_cards';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

function createV2Database() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(migration001Initial.upSql);
  db.exec(migration002Recurring.upSql);
  db.exec('PRAGMA user_version = 2;');

  db.exec(`
    INSERT INTO categories (id, name, icon, color, type, is_default, created_at)
    VALUES
      ('cat-1', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
      ('cat-2', 'Aluguel', 'Home', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z');

    INSERT INTO recurring_rules (
      id, category_id, type, amount_cents, description, frequency, day_of_month, weekday, start_date, end_date, is_active, created_at
    ) VALUES (
      'rule-1', 'cat-2', 'expense', 150000, 'Aluguel', 'monthly', 10, NULL, '2026-01-10', NULL, 1, '2026-01-01T00:00:00Z'
    );

    INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, recurring_rule_id, occurrence_date)
    VALUES
      ('tx-1', 'cat-1', 'income', 500000, 'Salário Janeiro', '2026-01-05', '2026-01-05T10:00:00Z', NULL, NULL),
      ('tx-2', 'cat-2', 'expense', 150000, 'Aluguel Janeiro', '2026-01-10', '2026-01-10T10:00:00Z', 'rule-1', '2026-01-10');

    INSERT INTO budgets (id, category_id, month, limit_cents)
    VALUES ('bud-1', 'cat-2', '2026-01', 200000);

    INSERT INTO goals (id, name, icon, target_cents, deadline, created_at)
    VALUES ('goal-1', 'Viagem', 'Plane', 1000000, '2026-12-31', '2026-01-01T00:00:00Z');

    INSERT INTO goal_contributions (id, goal_id, amount_cents, date, created_at)
    VALUES
      ('gc-1', 'goal-1', 30000, '2026-01-06', '2026-01-06T10:00:00Z'),
      ('gc-2', 'goal-1', -5000, '2026-01-20', '2026-01-20T10:00:00Z');
  `);
  return db;
}

describe('Migração 003 - Cartão de crédito e parcelamentos', () => {
  it('preserva os dados da versão 2 e deixa as colunas novas nulas', () => {
    const db = createV2Database();

    db.exec(migration003CreditCards.upSql);
    db.exec('PRAGMA user_version = 3;');

    const version = db.prepare('PRAGMA user_version;').get() as { user_version: number };
    expect(version.user_version).toBe(3);

    const txs = db.prepare('SELECT * FROM transactions ORDER BY id ASC;').all() as any[];
    expect(txs).toHaveLength(2);
    expect(txs[0]).toMatchObject({
      id: 'tx-1',
      category_id: 'cat-1',
      type: 'income',
      amount_cents: 500000,
      description: 'Salário Janeiro',
      date: '2026-01-05',
      recurring_rule_id: null,
      occurrence_date: null,
    });
    expect(txs[1]).toMatchObject({
      id: 'tx-2',
      amount_cents: 150000,
      recurring_rule_id: 'rule-1',
      occurrence_date: '2026-01-10',
    });
    for (const tx of txs) {
      expect(tx.card_id).toBeNull();
      expect(tx.installment_group_id).toBeNull();
      expect(tx.installment_no).toBeNull();
      expect(tx.installment_total).toBeNull();
    }

    expect((db.prepare('SELECT COUNT(*) AS n FROM categories;').get() as any).n).toBe(2);
    expect((db.prepare('SELECT COUNT(*) AS n FROM recurring_rules;').get() as any).n).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS n FROM budgets;').get() as any).n).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS n FROM goals;').get() as any).n).toBe(1);
    const contribSum = db
      .prepare('SELECT SUM(amount_cents) AS total FROM goal_contributions;')
      .get() as any;
    expect(contribSum.total).toBe(25000);

    expect((db.prepare('SELECT COUNT(*) AS n FROM credit_cards;').get() as any).n).toBe(0);
    expect((db.prepare('SELECT COUNT(*) AS n FROM card_payments;').get() as any).n).toBe(0);
  });

  it('mantém a idempotência dos recorrentes após a migração', () => {
    const db = createV2Database();
    db.exec(migration003CreditCards.upSql);

    expect(() => {
      db.exec(`
        INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, recurring_rule_id, occurrence_date)
        VALUES ('tx-dup', 'cat-2', 'expense', 150000, 'Duplicada', '2026-01-10', '2026-01-10T11:00:00Z', 'rule-1', '2026-01-10');
      `);
    }).toThrow(/UNIQUE constraint failed/);
  });

  it('recusa card_id inexistente', () => {
    const db = createV2Database();
    db.exec(migration003CreditCards.upSql);

    expect(() => {
      db.exec(`
        INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at, card_id)
        VALUES ('tx-card', 'cat-2', 'expense', 1000, 'Compra', '2026-02-01', '2026-02-01T10:00:00Z', 'card-inexistente');
      `);
    }).toThrow(/FOREIGN KEY constraint failed/);
  });

  it('recusa pagamento de fatura para cartão inexistente', () => {
    const db = createV2Database();
    db.exec(migration003CreditCards.upSql);

    expect(() => {
      db.exec(`
        INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
        VALUES ('pay-1', 'card-inexistente', '2026-02', 1000, '2026-02-10', '2026-02-10T10:00:00Z');
      `);
    }).toThrow(/FOREIGN KEY constraint failed/);
  });

  it('não permite apagar cartão com compras nem com pagamentos', () => {
    const db = createV2Database();
    db.exec(migration003CreditCards.upSql);

    db.exec(`
      INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
      VALUES
        ('card-1', 'Nubank', 500000, 25, 5, 0, '2026-02-01T00:00:00Z'),
        ('card-2', 'Outro', 100000, 10, 20, 0, '2026-02-01T00:00:00Z');

      INSERT INTO transactions (
        id, category_id, type, amount_cents, description, date, created_at,
        card_id, installment_group_id, installment_no, installment_total
      ) VALUES (
        'tx-card', 'cat-2', 'expense', 33334, 'Notebook 1/3', '2026-02-01', '2026-02-01T10:00:00Z',
        'card-1', 'grp-1', 1, 3
      );

      INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
      VALUES ('pay-1', 'card-2', '2026-02', 1000, '2026-02-10', '2026-02-10T10:00:00Z');
    `);

    const stored = db.prepare('SELECT * FROM transactions WHERE id = ?;').get('tx-card') as any;
    expect(stored).toMatchObject({
      card_id: 'card-1',
      installment_group_id: 'grp-1',
      installment_no: 1,
      installment_total: 3,
    });

    expect(() => db.exec(`DELETE FROM credit_cards WHERE id = 'card-1';`)).toThrow(
      /FOREIGN KEY constraint failed/
    );
    expect(() => db.exec(`DELETE FROM credit_cards WHERE id = 'card-2';`)).toThrow(
      /FOREIGN KEY constraint failed/
    );

    // Arquivar continua permitido
    db.exec(`UPDATE credit_cards SET archived = 1 WHERE id = 'card-1';`);
    expect((db.prepare('SELECT archived FROM credit_cards WHERE id = ?;').get('card-1') as any).archived).toBe(1);

    // Sem compras nem pagamentos, o cartão pode ser apagado
    db.exec(`
      INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
      VALUES ('card-3', 'Vazio', 100000, 1, 10, 0, '2026-02-01T00:00:00Z');
      DELETE FROM credit_cards WHERE id = 'card-3';
    `);
    expect((db.prepare('SELECT COUNT(*) AS n FROM credit_cards WHERE id = ?;').get('card-3') as any).n).toBe(0);
  });

  it('valida os dias de fechamento e vencimento e o limite', () => {
    const db = createV2Database();
    db.exec(migration003CreditCards.upSql);

    const insert = (limit: number, closing: number, due: number) =>
      db.exec(`
        INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
        VALUES ('c-${limit}-${closing}-${due}', 'X', ${limit}, ${closing}, ${due}, 0, '2026-02-01T00:00:00Z');
      `);

    expect(() => insert(100000, 0, 10)).toThrow(/CHECK constraint failed/);
    expect(() => insert(100000, 32, 10)).toThrow(/CHECK constraint failed/);
    expect(() => insert(100000, 10, 0)).toThrow(/CHECK constraint failed/);
    expect(() => insert(0, 10, 10)).toThrow(/CHECK constraint failed/);
    expect(() => insert(100000, 31, 31)).not.toThrow();
  });
});
