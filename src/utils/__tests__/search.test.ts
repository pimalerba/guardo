import {
  escapeLikePattern,
  foldSearchText,
  hasAdvancedSearchFilters,
  normalizeAmountRange,
  normalizeDateRange,
  sqlFoldColumn,
} from '../search';

describe('foldSearchText', () => {
  it('tira acentos e ignora maiúsculas', () => {
    expect(foldSearchText('Água')).toBe('agua');
    expect(foldSearchText('AÇÃO')).toBe('acao');
    expect(foldSearchText('  Pão   de Açúcar ')).toBe('pao de acucar');
    expect(foldSearchText('Café Ñandú')).toBe('cafe nandu');
  });
});

describe('escapeLikePattern', () => {
  it('escapa %, _ e barra para a busca ser literal', () => {
    expect(escapeLikePattern('10%')).toBe('10\\%');
    expect(escapeLikePattern('a_b')).toBe('a\\_b');
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b');
  });
});

describe('sqlFoldColumn', () => {
  it('monta a expressão sobre a coluna dada, sem texto do usuário', () => {
    const sql = sqlFoldColumn('t.description');
    expect(sql.startsWith('LOWER(')).toBe(true);
    expect(sql).toContain("COALESCE(t.description, '')");
  });
});

describe('normalizeAmountRange', () => {
  it('ignora vazio e zero', () => {
    expect(normalizeAmountRange(0, 0)).toEqual({ minCents: undefined, maxCents: undefined });
    expect(normalizeAmountRange(null, undefined)).toEqual({
      minCents: undefined,
      maxCents: undefined,
    });
  });
  it('mantém só uma ponta quando a outra está vazia', () => {
    expect(normalizeAmountRange(1000, 0)).toEqual({ minCents: 1000, maxCents: undefined });
    expect(normalizeAmountRange(0, 5000)).toEqual({ minCents: undefined, maxCents: 5000 });
  });
  it('inverte mínimo e máximo quando vêm trocados', () => {
    expect(normalizeAmountRange(9000, 1000)).toEqual({ minCents: 1000, maxCents: 9000 });
  });
});

describe('normalizeDateRange', () => {
  it('ignora datas inválidas ou incompletas', () => {
    expect(normalizeDateRange('2026-1', '')).toEqual({ startDate: undefined, endDate: undefined });
    expect(normalizeDateRange(null, '2026-10-31')).toEqual({
      startDate: undefined,
      endDate: '2026-10-31',
    });
  });
  it('inverte início e fim quando vêm trocados', () => {
    expect(normalizeDateRange('2026-10-31', '2026-10-01')).toEqual({
      startDate: '2026-10-01',
      endDate: '2026-10-31',
    });
  });
});

describe('hasAdvancedSearchFilters', () => {
  it('é falso sem valor nem período, verdadeiro com qualquer um', () => {
    expect(hasAdvancedSearchFilters({})).toBe(false);
    expect(hasAdvancedSearchFilters({ minCents: 0, maxCents: 0 })).toBe(false);
    expect(hasAdvancedSearchFilters({ minCents: 100 })).toBe(true);
    expect(hasAdvancedSearchFilters({ endDate: '2026-10-31' })).toBe(true);
    expect(hasAdvancedSearchFilters({ startDate: 'lixo' })).toBe(false);
  });
});
