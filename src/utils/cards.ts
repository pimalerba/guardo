import { CreditCard } from '@/types';

/** Normaliza o nome do cartão: sem acentos, sem diferenciar maiúsculas e sem espaços sobrando. */
export function normalizeCardName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Indica se já existe um nome igual (ignorando acentos e maiúsculas) na lista informada. */
export function isDuplicateCardName(name: string, existingNames: string[]): boolean {
  const target = normalizeCardName(name);
  if (target === '') return false;
  return existingNames.some((n) => normalizeCardName(n) === target);
}

export interface CardsList {
  active: CreditCard[];
  archived: CreditCard[];
}

function sortByName(cards: CreditCard[]): CreditCard[] {
  return [...cards].sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
  );
}

/** Insere ou atualiza um cartão na lista em cache, colocando-o no grupo certo. */
export function upsertCardInList(list: CardsList | undefined, card: CreditCard): CardsList {
  const base = list ?? { active: [], archived: [] };
  const active = base.active.filter((c) => c.id !== card.id);
  const archived = base.archived.filter((c) => c.id !== card.id);
  if (card.archived === 1) {
    archived.push(card);
  } else {
    active.push(card);
  }
  return { active: sortByName(active), archived: sortByName(archived) };
}

/** Remove um cartão da lista em cache. */
export function removeCardFromList(list: CardsList | undefined, id: string): CardsList {
  const base = list ?? { active: [], archived: [] };
  return {
    active: base.active.filter((c) => c.id !== id),
    archived: base.archived.filter((c) => c.id !== id),
  };
}
