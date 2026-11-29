import { getDatabase, runInTransaction } from '@/db';
import { Transaction, TransactionWithCategory } from '@/types';
import { getInvoiceMonth } from '@/utils/invoice';
import {
  buildInstallmentPlan,
  MAX_INSTALLMENTS,
} from '@/utils/installments';
import { generateId } from '@/utils/uuid';
import { getFullyPaidInvoiceMonths } from './CardInvoiceRepository';
import { assertCardAcceptsPurchases } from './TransactionRepository';

export type InstallmentScope = 'single' | 'following' | 'all';

export const PAID_INSTALLMENT_DELETE_MESSAGE =
  'Esta parcela está em uma fatura já paga e não pode ser excluída. Para mudar, desfaça o pagamento da fatura.';
export const PAID_INSTALLMENTS_MONEY_MESSAGE =
  'Há parcelas em fatura já paga, então valor, data e cartão não podem mudar. Você pode editar só a descrição e a categoria.';

export interface CreateInstallmentsInput {
  card_id: string;
  category_id: string;
  description?: string | null;
  total_cents: number;
  installments: number; // 2 a 24
  date: string; // yyyy-MM-dd da compra
}

export interface InstallmentParcel extends TransactionWithCategory {
  /** Parcela em fatura totalmente paga (valor, data, cartão e exclusão travados). */
  locked: boolean;
}

export interface InstallmentGroupView {
  group_id: string;
  card_id: string;
  card_name: string;
  installments_total: number;
  /** Todas as parcelas de 1 a N ainda existem (nenhuma foi excluída). */
  complete: boolean;
  total_cents: number;
  /** Data da compra original (data da parcela 1), quando ela existe. */
  first_date: string | null;
  any_locked: boolean;
  parcels: InstallmentParcel[];
}

export interface UpdateInstallmentGroupInput {
  transaction_id: string;
  scope: InstallmentScope;
  category_id: string;
  description?: string | null;
  /** Só vale no modo `all` e sem nenhuma parcela em fatura paga. */
  money?: { total_cents: number; date: string; card_id: string };
}

export interface DeleteInstallmentsInput {
  transaction_id: string;
  scope: InstallmentScope;
}

export interface IInstallmentRepository {
  getGroup(groupId: string): Promise<InstallmentGroupView | null>;
  createGroup(input: CreateInstallmentsInput): Promise<Transaction[]>;
  updateGroup(input: UpdateInstallmentGroupInput): Promise<{ updated: number }>;
  deleteGroup(input: DeleteInstallmentsInput): Promise<{ deleted: number; skipped: number }>;
}

type Db = Awaited<ReturnType<typeof getDatabase>>;

async function loadParcels(db: Db, groupId: string): Promise<TransactionWithCategory[]> {
  return db.getAllAsync<TransactionWithCategory>(
    `SELECT
      t.*,
      cc.name AS card_name,
      COALESCE(c.name, 'Sem categoria') AS category_name,
      COALESCE(c.icon, 'Tag') AS category_icon,
      COALESCE(c.color, '#6B6385') AS category_color
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN credit_cards cc ON cc.id = t.card_id
     WHERE t.installment_group_id = ?
     ORDER BY t.installment_no ASC;`,
    [groupId]
  );
}

function selectScope<T extends { installment_no?: number | null }>(
  parcels: T[],
  current: T,
  scope: InstallmentScope
): T[] {
  if (scope === 'all') return parcels;
  if (scope === 'following') {
    return parcels.filter((p) => (p.installment_no ?? 0) >= (current.installment_no ?? 0));
  }
  return parcels.filter((p) => p === current);
}

async function buildView(db: Db, groupId: string): Promise<InstallmentGroupView | null> {
  const rows = await loadParcels(db, groupId);
  if (rows.length === 0) return null;

  const first = rows[0];
  const cardId = first.card_id as string;
  const card = await db.getFirstAsync<{ closing_day: number }>(
    `SELECT closing_day FROM credit_cards WHERE id = ?;`,
    [cardId]
  );
  const paidMonths = await getFullyPaidInvoiceMonths(db, cardId);

  const parcels: InstallmentParcel[] = rows.map((r) => ({
    ...r,
    locked: card ? paidMonths.has(getInvoiceMonth(card, r.date)) : false,
  }));

  const installmentsTotal = first.installment_total ?? rows.length;
  const complete =
    rows.length === installmentsTotal &&
    rows.every((r, index) => r.installment_no === index + 1);
  const firstParcel = rows.find((r) => r.installment_no === 1);

  return {
    group_id: groupId,
    card_id: cardId,
    card_name: first.card_name ?? '',
    installments_total: installmentsTotal,
    complete,
    total_cents: rows.reduce((acc, r) => acc + r.amount_cents, 0),
    first_date: firstParcel?.date ?? null,
    any_locked: parcels.some((p) => p.locked),
    parcels,
  };
}

async function loadParcelById(db: Db, id: string): Promise<Transaction> {
  const parcel = await db.getFirstAsync<Transaction>(
    `SELECT * FROM transactions WHERE id = ?;`,
    [id]
  );
  if (!parcel) {
    throw new Error('Parcela não encontrada.');
  }
  if (!parcel.installment_group_id) {
    throw new Error('Esta transação não faz parte de um parcelamento.');
  }
  return parcel;
}

export const InstallmentRepository: IInstallmentRepository = {
  async getGroup(groupId: string): Promise<InstallmentGroupView | null> {
    const db = await getDatabase();
    return buildView(db, groupId);
  },

  async createGroup(input: CreateInstallmentsInput): Promise<Transaction[]> {
    if (
      !Number.isInteger(input.installments) ||
      input.installments < 2 ||
      input.installments > MAX_INSTALLMENTS
    ) {
      throw new Error(`O parcelamento deve ter de 2 a ${MAX_INSTALLMENTS} parcelas.`);
    }
    const db = await getDatabase();
    const total = Math.trunc(input.total_cents);
    const description = input.description?.trim() || null;

    return runInTransaction(db, async (txn) => {
      await assertCardAcceptsPurchases(txn, input.card_id);
      const card = await txn.getFirstAsync<{ closing_day: number }>(
        `SELECT closing_day FROM credit_cards WHERE id = ?;`,
        [input.card_id]
      );
      const plan = buildInstallmentPlan(card!, input.date, total, input.installments);

      const groupId = generateId();
      const now = new Date().toISOString();
      const created: Transaction[] = [];

      // Tudo ou nada: qualquer erro desfaz as parcelas já gravadas (transação do banco).
      for (const item of plan) {
        const id = generateId();
        await txn.runAsync(
          `INSERT INTO transactions (
            id, category_id, type, amount_cents, description, date, created_at,
            card_id, installment_group_id, installment_no, installment_total
           ) VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            id,
            input.category_id,
            item.amount_cents,
            description,
            item.date,
            now,
            input.card_id,
            groupId,
            item.installment_no,
            input.installments,
          ]
        );
        created.push({
          id,
          category_id: input.category_id,
          type: 'expense',
          amount_cents: item.amount_cents,
          description,
          date: item.date,
          created_at: now,
          card_id: input.card_id,
          installment_group_id: groupId,
          installment_no: item.installment_no,
          installment_total: input.installments,
        });
      }
      return created;
    });
  },

  async updateGroup(input: UpdateInstallmentGroupInput): Promise<{ updated: number }> {
    const db = await getDatabase();
    const description = input.description?.trim() || null;

    return runInTransaction(db, async (txn) => {
      const parcel = await loadParcelById(txn, input.transaction_id);
      const view = await buildView(txn, parcel.installment_group_id as string);
      if (!view) {
        throw new Error('Parcelamento não encontrado.');
      }
      const current = view.parcels.find((p) => p.id === parcel.id)!;
      const targets = selectScope(view.parcels, current, input.scope);

      // Descrição e categoria mudam em qualquer modo (não mexem em valores nem datas).
      for (const target of targets) {
        await txn.runAsync(
          `UPDATE transactions SET category_id = ?, description = ? WHERE id = ?;`,
          [input.category_id, description, target.id]
        );
      }

      const money = input.money;
      if (money) {
        const moneyChanged =
          money.total_cents !== view.total_cents ||
          money.date !== view.first_date ||
          money.card_id !== view.card_id;

        if (moneyChanged) {
          if (input.scope !== 'all') {
            throw new Error(
              'Valor total, data da compra e cartão só podem mudar no modo Todas as parcelas.'
            );
          }
          if (view.any_locked) {
            throw new Error(PAID_INSTALLMENTS_MONEY_MESSAGE);
          }
          if (!view.complete) {
            throw new Error(
              'Este parcelamento tem parcelas excluídas, então não dá para recalcular. Exclua o que restou e lance a compra de novo.'
            );
          }
          if (money.card_id !== view.card_id) {
            await assertCardAcceptsPurchases(txn, money.card_id);
          }
          const card = await txn.getFirstAsync<{ closing_day: number }>(
            `SELECT closing_day FROM credit_cards WHERE id = ?;`,
            [money.card_id]
          );
          const plan = buildInstallmentPlan(
            card!,
            money.date,
            Math.trunc(money.total_cents),
            view.installments_total
          );
          // O grupo é regerado: novo total dividido, novas datas e nova fatura de cada parcela.
          for (const item of plan) {
            const target = view.parcels.find((p) => p.installment_no === item.installment_no)!;
            await txn.runAsync(
              `UPDATE transactions SET amount_cents = ?, date = ?, card_id = ? WHERE id = ?;`,
              [item.amount_cents, item.date, money.card_id, target.id]
            );
          }
        }
      }

      return { updated: targets.length };
    });
  },

  async deleteGroup(
    input: DeleteInstallmentsInput
  ): Promise<{ deleted: number; skipped: number }> {
    const db = await getDatabase();

    return runInTransaction(db, async (txn) => {
      const parcel = await loadParcelById(txn, input.transaction_id);
      const view = await buildView(txn, parcel.installment_group_id as string);
      if (!view) {
        throw new Error('Parcelamento não encontrado.');
      }
      const current = view.parcels.find((p) => p.id === parcel.id)!;
      if (current.locked) {
        throw new Error(PAID_INSTALLMENT_DELETE_MESSAGE);
      }

      const targets = selectScope(view.parcels, current, input.scope);
      const deletable = targets.filter((p) => !p.locked);
      for (const target of deletable) {
        await txn.runAsync(`DELETE FROM transactions WHERE id = ?;`, [target.id]);
      }
      return { deleted: deletable.length, skipped: targets.length - deletable.length };
    });
  },
};
