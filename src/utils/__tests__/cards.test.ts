import { cardFormSchema, createCardFormSchema } from '@/features/schemas';
import { CreditCard } from '@/types';
import {
  isDuplicateCardName,
  normalizeCardName,
  removeCardFromList,
  upsertCardInList,
} from '@/utils/cards';

const validCard = {
  name: 'Nubank',
  limit_cents: 500000,
  closing_day: 25,
  due_day: 5,
};

function makeCard(overrides: Partial<CreditCard>): CreditCard {
  return {
    id: 'c1',
    name: 'Nubank',
    limit_cents: 100000,
    closing_day: 10,
    due_day: 20,
    archived: 0,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('Validação do formulário de cartão', () => {
  it('aceita dados válidos e apara o nome', () => {
    const result = cardFormSchema.safeParse({ ...validCard, name: '  Nubank  ' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.name).toBe('Nubank');
  });

  it('exige o nome', () => {
    const result = cardFormSchema.safeParse({ ...validCard, name: '   ' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Informe o nome do cartão.');
    }
  });

  it('limita o tamanho do nome', () => {
    const result = cardFormSchema.safeParse({ ...validCard, name: 'a'.repeat(31) });
    expect(result.success).toBe(false);
  });

  it('exige limite maior que zero', () => {
    for (const limit of [0, -100]) {
      const result = cardFormSchema.safeParse({ ...validCard, limit_cents: limit });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toBe('O limite deve ser maior que R$ 0,00.');
      }
    }
  });

  it('aceita no máximo 2 casas decimais (centavos inteiros)', () => {
    const result = cardFormSchema.safeParse({ ...validCard, limit_cents: 1234.5 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe(
        'O limite deve ter no máximo 2 casas decimais.'
      );
    }
    expect(cardFormSchema.safeParse({ ...validCard, limit_cents: 1 }).success).toBe(true);
  });

  it('aceita dias de 1 a 31 e recusa fora disso', () => {
    for (const day of [1, 15, 31]) {
      expect(
        cardFormSchema.safeParse({ ...validCard, closing_day: day, due_day: day }).success
      ).toBe(true);
    }
    for (const day of [0, 32, -1, 10.5]) {
      expect(cardFormSchema.safeParse({ ...validCard, closing_day: day }).success).toBe(false);
      expect(cardFormSchema.safeParse({ ...validCard, due_day: day }).success).toBe(false);
    }
  });

  it('pede os dias quando ausentes', () => {
    const result = cardFormSchema.safeParse({
      ...validCard,
      closing_day: undefined,
      due_day: undefined,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message);
      expect(messages).toContain('Informe o dia de fechamento.');
      expect(messages).toContain('Informe o dia de vencimento.');
    }
  });

  it('recusa nome repetido entre os ativos, sem diferenciar maiúsculas e acentos', () => {
    const schema = createCardFormSchema(['Itaú Platinum', 'Inter']);

    const dup = schema.safeParse({ ...validCard, name: 'ITAU platinum' });
    expect(dup.success).toBe(false);
    if (!dup.success) {
      expect(dup.error.issues[0].message).toBe('Você já tem um cartão ativo com esse nome.');
    }

    expect(schema.safeParse({ ...validCard, name: 'Nubank' }).success).toBe(true);
  });
});

describe('Utilitários de cartão', () => {
  it('normaliza nomes sem acentos, em minúsculas e sem espaços sobrando', () => {
    expect(normalizeCardName('  Itaú   PLATINUM ')).toBe('itau platinum');
    expect(isDuplicateCardName('cartão', ['Cartao'])).toBe(true);
    expect(isDuplicateCardName('', [''])).toBe(false);
    expect(isDuplicateCardName('Outro', ['Cartao'])).toBe(false);
  });

  it('atualiza a lista em cache movendo o cartão entre ativos e arquivados', () => {
    const a = makeCard({ id: 'a', name: 'Banco A' });
    const b = makeCard({ id: 'b', name: 'Banco B' });

    let list = upsertCardInList(undefined, b);
    list = upsertCardInList(list, a);
    expect(list.active.map((c) => c.id)).toEqual(['a', 'b']);

    list = upsertCardInList(list, { ...a, archived: 1 });
    expect(list.active.map((c) => c.id)).toEqual(['b']);
    expect(list.archived.map((c) => c.id)).toEqual(['a']);

    list = upsertCardInList(list, { ...b, name: 'Zeta' });
    expect(list.active[0].name).toBe('Zeta');

    list = removeCardFromList(list, 'a');
    expect(list.archived).toEqual([]);
  });
});
