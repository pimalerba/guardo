import { getDatabase, runInTransaction } from '@/db';
import { seedDefaultCategories } from '@/db/seed';
import { CURRENT_BACKUP_VERSION, validateBackupPayload } from '@/utils/backup';
import {
  Budget,
  CardPayment,
  Category,
  CreditCard,
  GuardoBackupPayload,
  Goal,
  GoalContribution,
  RecurringRule,
  Transaction,
} from '@/types';

const ONBOARDING_KEY = 'onboarding_completed';

export interface IBackupRepository {
  exportBackupData(): Promise<GuardoBackupPayload>;
  importBackupData(payload: GuardoBackupPayload): Promise<void>;
  clearAllData(): Promise<void>;
  isOnboardingCompleted(): Promise<boolean>;
  completeOnboarding(): Promise<void>;
}

export const BackupRepository: IBackupRepository = {
  async exportBackupData(): Promise<GuardoBackupPayload> {
    const db = await getDatabase();
    const [
      categories,
      recurring_rules,
      transactions,
      budgets,
      goals,
      goal_contributions,
      credit_cards,
      card_payments,
    ] = await Promise.all([
      db.getAllAsync<Category>(`SELECT * FROM categories ORDER BY created_at ASC;`),
      db.getAllAsync<RecurringRule>(
        `SELECT id, category_id, type, amount_cents, description, frequency, day_of_month,
                weekday, start_date, end_date, is_active, created_at, card_id
         FROM recurring_rules ORDER BY created_at ASC, id ASC;`
      ),
      db.getAllAsync<Transaction>(
        `SELECT id, category_id, type, amount_cents, description, date, created_at,
                recurring_rule_id, occurrence_date,
                card_id, installment_group_id, installment_no, installment_total
         FROM transactions ORDER BY date ASC, created_at ASC, id ASC;`
      ),
      db.getAllAsync<Budget>(`SELECT * FROM budgets ORDER BY month ASC;`),
      db.getAllAsync<Goal>(`SELECT * FROM goals ORDER BY created_at ASC;`),
      db.getAllAsync<GoalContribution>(
        `SELECT * FROM goal_contributions ORDER BY date ASC;`
      ),
      db.getAllAsync<CreditCard>(
        `SELECT id, name, limit_cents, closing_day, due_day, archived, created_at
         FROM credit_cards ORDER BY created_at ASC, id ASC;`
      ),
      db.getAllAsync<CardPayment>(
        `SELECT id, card_id, invoice_month, amount_cents, paid_date, created_at
         FROM card_payments ORDER BY paid_date ASC, created_at ASC, id ASC;`
      ),
    ]);

    return {
      app: 'Guardô',
      version: CURRENT_BACKUP_VERSION,
      exported_at: new Date().toISOString(),
      data: {
        categories,
        recurring_rules,
        transactions,
        budgets,
        goals,
        goal_contributions,
        credit_cards,
        card_payments,
      },
    };
  },

  async importBackupData(rawPayload: GuardoBackupPayload): Promise<void> {
    // Valida o arquivo INTEIRO antes de tocar no banco. Se algo estiver errado,
    // lança o erro sem apagar nada.
    const validation = validateBackupPayload(rawPayload);
    if (!validation.valid || !validation.payload) {
      throw new Error(validation.error ?? 'Backup inválido.');
    }
    const payload = validation.payload;
    const data = payload.data;

    const db = await getDatabase();

    // Apagar e inserir acontecem numa única transação: qualquer falha desfaz tudo.
    await runInTransaction(db, async (txn) => {
      // Ordem das chaves estrangeiras: pagamentos, transações e regras recorrentes
      // saem antes dos cartões; os cartões entram antes das regras, das transações
      // e dos pagamentos.
      await txn.execAsync(`
        DELETE FROM card_payments;
        DELETE FROM goal_contributions;
        DELETE FROM goals;
        DELETE FROM budgets;
        DELETE FROM transactions;
        DELETE FROM recurring_rules;
        DELETE FROM credit_cards;
        DELETE FROM categories;
        DELETE FROM app_meta WHERE key LIKE 'budget_month_resolved:%';
      `);

      for (const cat of payload.data.categories) {
        await txn.runAsync(
          `INSERT INTO categories (id, name, icon, color, type, is_default, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?);`,
          [
            cat.id,
            cat.name,
            cat.icon,
            cat.color,
            cat.type,
            cat.is_default ? 1 : 0,
            cat.created_at,
          ]
        );
      }

      for (const card of data.credit_cards ?? []) {
        await txn.runAsync(
          `INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?);`,
          [
            card.id,
            card.name,
            Math.trunc(card.limit_cents),
            card.closing_day,
            card.due_day,
            card.archived ? 1 : 0,
            card.created_at,
          ]
        );
      }

      for (const rule of data.recurring_rules ?? []) {
        await txn.runAsync(
          `INSERT INTO recurring_rules (
            id, category_id, type, amount_cents, description, frequency, day_of_month, weekday,
            start_date, end_date, is_active, created_at, card_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            rule.id,
            rule.category_id,
            rule.type,
            Math.trunc(rule.amount_cents),
            rule.description ?? null,
            rule.frequency,
            rule.day_of_month ?? null,
            rule.weekday ?? null,
            rule.start_date,
            rule.end_date ?? null,
            rule.is_active ? 1 : 0,
            rule.created_at,
            rule.card_id ?? null,
          ]
        );
      }

      for (const tx of data.transactions) {
        await txn.runAsync(
          `INSERT INTO transactions (
            id, category_id, type, amount_cents, description, date, created_at, recurring_rule_id, occurrence_date,
            card_id, installment_group_id, installment_no, installment_total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            tx.id,
            tx.category_id,
            tx.type,
            Math.trunc(tx.amount_cents),
            tx.description ?? null,
            tx.date,
            tx.created_at,
            tx.recurring_rule_id ?? null,
            tx.occurrence_date ?? null,
            tx.card_id ?? null,
            tx.installment_group_id ?? null,
            tx.installment_no ?? null,
            tx.installment_total ?? null,
          ]
        );
      }

      for (const p of data.card_payments ?? []) {
        await txn.runAsync(
          `INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
           VALUES (?, ?, ?, ?, ?, ?);`,
          [
            p.id,
            p.card_id,
            p.invoice_month,
            Math.trunc(p.amount_cents),
            p.paid_date,
            p.created_at,
          ]
        );
      }

      for (const b of payload.data.budgets) {
        await txn.runAsync(
          `INSERT INTO budgets (id, category_id, month, limit_cents)
           VALUES (?, ?, ?, ?);`,
          [b.id, b.category_id, b.month, Math.trunc(b.limit_cents)]
        );
      }

      for (const g of payload.data.goals) {
        await txn.runAsync(
          `INSERT INTO goals (id, name, icon, target_cents, deadline, created_at)
           VALUES (?, ?, ?, ?, ?, ?);`,
          [
            g.id,
            g.name,
            g.icon,
            Math.trunc(g.target_cents),
            g.deadline ?? null,
            g.created_at,
          ]
        );
      }

      for (const gc of payload.data.goal_contributions) {
        await txn.runAsync(
          `INSERT INTO goal_contributions (id, goal_id, amount_cents, date, created_at)
           VALUES (?, ?, ?, ?, ?);`,
          [
            gc.id,
            gc.goal_id,
            Math.trunc(gc.amount_cents),
            gc.date,
            gc.created_at,
          ]
        );
      }

      // Garante que as categorias padrão existam mesmo se o backup não tinha alguma
      await seedDefaultCategories(txn, { inTransaction: true });
    });
  },

  async clearAllData(): Promise<void> {
    const db = await getDatabase();
    await runInTransaction(db, async (txn) => {
      await txn.execAsync(`
        DELETE FROM card_payments;
        DELETE FROM goal_contributions;
        DELETE FROM goals;
        DELETE FROM budgets;
        DELETE FROM transactions;
        DELETE FROM recurring_rules;
        DELETE FROM credit_cards;
        DELETE FROM categories;
        DELETE FROM app_meta WHERE key LIKE 'budget_month_resolved:%';
      `);
      await seedDefaultCategories(txn, { inTransaction: true });
    });
  },

  async isOnboardingCompleted(): Promise<boolean> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM app_meta WHERE key = ?;`,
      [ONBOARDING_KEY]
    );
    return row?.value === '1';
  },

  async completeOnboarding(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, '1');`,
      [ONBOARDING_KEY]
    );
  },
};
