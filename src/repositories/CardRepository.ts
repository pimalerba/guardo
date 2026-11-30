import { getDatabase } from '@/db';
import { CreditCard } from '@/types';
import { CardsList, isDuplicateCardName } from '@/utils/cards';
import { generateId } from '@/utils/uuid';

export type CardErrorCode =
  | 'CARD_IN_USE'
  | 'CARD_DUPLICATE_NAME'
  | 'CARD_NOT_FOUND'
  | 'CARD_INVALID';

export class CardError extends Error {
  readonly code: CardErrorCode;

  constructor(code: CardErrorCode, message: string) {
    super(message);
    Object.setPrototypeOf(this, CardError.prototype);
    this.name = 'CardError';
    this.code = code;
  }
}

export function isCardError(err: unknown, code?: CardErrorCode): err is CardError {
  return err instanceof CardError && (code === undefined || err.code === code);
}

export interface CreateCardInput {
  name: string;
  limit_cents: number;
  closing_day: number;
  due_day: number;
}

export interface UpdateCardInput extends CreateCardInput {
  id: string;
}

export interface CardUsage {
  purchases: number;
  payments: number;
  /** Regras recorrentes que lançam neste cartão. */
  rules: number;
}

export interface ICardRepository {
  list(): Promise<CardsList>;
  getById(id: string): Promise<CreditCard | null>;
  getUsage(id: string): Promise<CardUsage>;
  create(input: CreateCardInput): Promise<CreditCard>;
  update(input: UpdateCardInput): Promise<CreditCard>;
  archive(id: string): Promise<CreditCard>;
  unarchive(id: string): Promise<CreditCard>;
  delete(id: string): Promise<void>;
}

function assertValidInput(input: CreateCardInput): { name: string; limit: number } {
  const name = input.name?.trim() ?? '';
  if (name.length === 0) {
    throw new CardError('CARD_INVALID', 'Informe o nome do cartão.');
  }
  const limit = Math.trunc(input.limit_cents);
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new CardError('CARD_INVALID', 'O limite deve ser maior que R$ 0,00.');
  }
  for (const day of [input.closing_day, input.due_day]) {
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw new CardError('CARD_INVALID', 'Os dias devem estar entre 1 e 31.');
    }
  }
  return { name, limit };
}

const DUPLICATE_MESSAGE = 'Você já tem um cartão ativo com esse nome.';

async function assertNameAvailable(
  name: string,
  ignoreId?: string
): Promise<void> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ id: string; name: string }>(
    `SELECT id, name FROM credit_cards WHERE archived = 0;`
  );
  const others = rows.filter((r) => r.id !== ignoreId).map((r) => r.name);
  if (isDuplicateCardName(name, others)) {
    throw new CardError('CARD_DUPLICATE_NAME', DUPLICATE_MESSAGE);
  }
}

async function getRequired(id: string): Promise<CreditCard> {
  const db = await getDatabase();
  const card = await db.getFirstAsync<CreditCard>(
    `SELECT * FROM credit_cards WHERE id = ?;`,
    [id]
  );
  if (!card) {
    throw new CardError('CARD_NOT_FOUND', 'Cartão não encontrado.');
  }
  return card;
}

export const CardRepository: ICardRepository = {
  async list(): Promise<CardsList> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<CreditCard>(
      `SELECT * FROM credit_cards ORDER BY name COLLATE NOCASE ASC, created_at ASC;`
    );
    return {
      active: rows.filter((c) => c.archived === 0),
      archived: rows.filter((c) => c.archived === 1),
    };
  },

  async getById(id: string): Promise<CreditCard | null> {
    const db = await getDatabase();
    return db.getFirstAsync<CreditCard>(
      `SELECT * FROM credit_cards WHERE id = ?;`,
      [id]
    );
  },

  async getUsage(id: string): Promise<CardUsage> {
    const db = await getDatabase();
    const purchases = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE card_id = ?;`,
      [id]
    );
    const payments = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM card_payments WHERE card_id = ?;`,
      [id]
    );
    const rules = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM recurring_rules WHERE card_id = ?;`,
      [id]
    );
    return {
      purchases: purchases?.n ?? 0,
      payments: payments?.n ?? 0,
      rules: rules?.n ?? 0,
    };
  },

  async create(input: CreateCardInput): Promise<CreditCard> {
    const { name, limit } = assertValidInput(input);
    await assertNameAvailable(name);

    const db = await getDatabase();
    const card: CreditCard = {
      id: generateId(),
      name,
      limit_cents: limit,
      closing_day: input.closing_day,
      due_day: input.due_day,
      archived: 0,
      created_at: new Date().toISOString(),
    };

    await db.runAsync(
      `INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?);`,
      [
        card.id,
        card.name,
        card.limit_cents,
        card.closing_day,
        card.due_day,
        card.archived,
        card.created_at,
      ]
    );
    return card;
  },

  async update(input: UpdateCardInput): Promise<CreditCard> {
    const { name, limit } = assertValidInput(input);
    const existing = await getRequired(input.id);
    // Só cartões ativos disputam o nome; um cartão arquivado pode manter um nome repetido.
    if (existing.archived === 0) {
      await assertNameAvailable(name, input.id);
    }

    const db = await getDatabase();
    await db.runAsync(
      `UPDATE credit_cards
       SET name = ?, limit_cents = ?, closing_day = ?, due_day = ?
       WHERE id = ?;`,
      [name, limit, input.closing_day, input.due_day, input.id]
    );
    return getRequired(input.id);
  },

  async archive(id: string): Promise<CreditCard> {
    await getRequired(id);
    const db = await getDatabase();
    await db.runAsync(`UPDATE credit_cards SET archived = 1 WHERE id = ?;`, [id]);
    return getRequired(id);
  },

  async unarchive(id: string): Promise<CreditCard> {
    const existing = await getRequired(id);
    await assertNameAvailable(existing.name, id);
    const db = await getDatabase();
    await db.runAsync(`UPDATE credit_cards SET archived = 0 WHERE id = ?;`, [id]);
    return getRequired(id);
  },

  async delete(id: string): Promise<void> {
    await getRequired(id);
    const usage = await this.getUsage(id);
    if (usage.purchases > 0 || usage.payments > 0) {
      throw new CardError(
        'CARD_IN_USE',
        'Este cartão tem compras ou pagamentos registrados e não pode ser apagado. Arquive o cartão para escondê-lo sem perder o histórico.'
      );
    }
    if (usage.rules > 0) {
      throw new CardError(
        'CARD_IN_USE',
        'Este cartão tem regras recorrentes e não pode ser apagado. Exclua as regras ou troque o cartão delas em Recorrentes antes de apagar o cartão. Se preferir, arquive o cartão: as regras dele ficam pausadas.'
      );
    }
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM credit_cards WHERE id = ?;`, [id]);
  },
};
