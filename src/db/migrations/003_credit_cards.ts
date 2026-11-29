import { Migration } from './001_initial';

/**
 * Cartão de crédito e parcelamentos (etapa 1: apenas esquema).
 * Somente tabelas novas e ADD COLUMN nulos, preservando os dados existentes.
 */
export const migration003CreditCards: Migration = {
  version: 3,
  name: '003_credit_cards',
  upSql: `
    CREATE TABLE IF NOT EXISTS credit_cards (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      limit_cents INTEGER NOT NULL CHECK (limit_cents > 0),
      closing_day INTEGER NOT NULL CHECK (closing_day >= 1 AND closing_day <= 31),
      due_day INTEGER NOT NULL CHECK (due_day >= 1 AND due_day <= 31),
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS card_payments (
      id TEXT PRIMARY KEY NOT NULL,
      card_id TEXT NOT NULL,
      invoice_month TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      paid_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (card_id) REFERENCES credit_cards(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_card_payments_card_month ON card_payments(card_id, invoice_month);

    ALTER TABLE transactions ADD COLUMN card_id TEXT NULL REFERENCES credit_cards(id) ON DELETE RESTRICT;
    ALTER TABLE transactions ADD COLUMN installment_group_id TEXT NULL;
    ALTER TABLE transactions ADD COLUMN installment_no INTEGER NULL;
    ALTER TABLE transactions ADD COLUMN installment_total INTEGER NULL;

    CREATE INDEX IF NOT EXISTS idx_transactions_card_id ON transactions(card_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_installment_group ON transactions(installment_group_id);
  `,
};
