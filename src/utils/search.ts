/**
 * Busca de transações: texto sem acentos e sem diferença entre maiúsculas e minúsculas,
 * faixa de valor e período. Funções puras.
 *
 * O LOWER() do SQLite só converte letras ASCII, então "Água" nunca casaria com "agua".
 * A busca normaliza o termo digitado aqui (NFD sem marcas) e normaliza as colunas no
 * próprio SQL com uma cadeia de REPLACE (sqlFoldColumn).
 */

/** Letra sem acento -> variantes com acento (minúsculas e maiúsculas), em escapes unicode. */
const ACCENT_GROUPS: Record<string, string> = {
  a: 'áàâãäÁÀÂÃÄ',
  e: 'éèêëÉÈÊË',
  i: 'íìîïÍÌÎÏ',
  o: 'óòôõöÓÒÔÕÖ',
  u: 'úùûüÚÙÛÜ',
  c: 'çÇ',
  n: 'ñÑ',
};

/** Minúsculas e sem acentos: "Água" e "AGUA" viram "agua". */
export function foldSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Escapa % e _ para o termo digitado ser buscado literalmente (use com ESCAPE '\'). */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Expressão SQL que devolve a coluna sem acentos e em minúsculas.
 * Aceita só nomes de coluna fixos do código (nunca texto digitado pelo usuário).
 */
export function sqlFoldColumn(column: string): string {
  let expr = `COALESCE(${column}, '')`;
  for (const [plain, accented] of Object.entries(ACCENT_GROUPS)) {
    for (const ch of accented) {
      expr = `REPLACE(${expr}, '${ch}', '${plain}')`;
    }
  }
  return `LOWER(${expr})`;
}

export interface AmountRange {
  minCents?: number;
  maxCents?: number;
}

/** Faixa de valor válida: ignora vazio/zero e inverte min e max se vierem trocados. */
export function normalizeAmountRange(
  minCents?: number | null,
  maxCents?: number | null
): AmountRange {
  const min = minCents && minCents > 0 ? Math.trunc(minCents) : undefined;
  const max = maxCents && maxCents > 0 ? Math.trunc(maxCents) : undefined;
  if (min !== undefined && max !== undefined && min > max) {
    return { minCents: max, maxCents: min };
  }
  return { minCents: min, maxCents: max };
}

export interface DateRange {
  startDate?: string;
  endDate?: string;
}

/** Período válido (AAAA-MM-DD): ignora vazio e inverte início e fim se vierem trocados. */
export function normalizeDateRange(
  start?: string | null,
  end?: string | null
): DateRange {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const s = start && iso.test(start) ? start : undefined;
  const e = end && iso.test(end) ? end : undefined;
  if (s && e && s > e) return { startDate: e, endDate: s };
  return { startDate: s, endDate: e };
}

export function hasAdvancedSearchFilters(filters: {
  minCents?: number | null;
  maxCents?: number | null;
  startDate?: string | null;
  endDate?: string | null;
}): boolean {
  const amount = normalizeAmountRange(filters.minCents, filters.maxCents);
  const dates = normalizeDateRange(filters.startDate, filters.endDate);
  return Boolean(
    amount.minCents !== undefined ||
      amount.maxCents !== undefined ||
      dates.startDate ||
      dates.endDate
  );
}
