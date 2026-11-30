import { Migration } from './001_initial';

/**
 * Recorrentes no cartão (etapa 8.1).
 * Somente ADD COLUMN nulo e índice: as regras existentes continuam sendo da conta.
 */
export const migration004RecurringCards: Migration = {
  version: 4,
  name: '004_recurring_cards',
  upSql: `
    ALTER TABLE recurring_rules ADD COLUMN card_id TEXT NULL REFERENCES credit_cards(id) ON DELETE RESTRICT;

    CREATE INDEX IF NOT EXISTS idx_recurring_rules_card_id ON recurring_rules(card_id);
  `,
};
