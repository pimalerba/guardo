import { HOW_TO_SECTIONS, USAGE_SLIDES } from '@/utils/howToContent';

describe('Conteúdo do "Como usar"', () => {
  it('define as seções esperadas, sem ids repetidos', () => {
    const ids = HOW_TO_SECTIONS.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'transactions',
        'categories',
        'budgets',
        'goals',
        'recurring',
        'cards',
        'installments',
        'card-subscriptions',
        'reports',
        'backup',
        'navigation',
      ])
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('não tem textos vazios', () => {
    for (const section of HOW_TO_SECTIONS) {
      expect(section.title.trim()).not.toBe('');
      expect(section.summary.trim()).not.toBe('');
      expect(section.steps.length).toBeGreaterThan(0);
      for (const step of section.steps) {
        expect(step.trim()).not.toBe('');
      }
    }
  });

  it('explica que o saldo da conta desconta os cofrinhos e os alertas de 80% e 100%', () => {
    const goals = HOW_TO_SECTIONS.find((s) => s.id === 'goals')!;
    expect(goals.steps.join(' ')).toMatch(/saldo/i);
    expect(goals.steps.join(' ')).toMatch(/cofrinhos/i);
    const budgets = HOW_TO_SECTIONS.find((s) => s.id === 'budgets')!;
    expect(budgets.steps.join(' ')).toContain('80%');
    expect(budgets.steps.join(' ')).toContain('100%');
  });

  it('explica as assinaturas no cartão: como criar, fatura, troca de cartão, arquivado e como parar', () => {
    const section = HOW_TO_SECTIONS.find((s) => s.id === 'card-subscriptions')!;
    const text = section.steps.join(' ');
    expect(text).toContain('Recorrentes');
    expect(text).toContain('Nova Transação');
    expect(text).toMatch(/fatura/);
    expect(text).toMatch(/só para as próximas/);
    expect(text).toMatch(/arquivado/);
    expect(text).toMatch(/pause ou exclua a regra/);
  });

  it('define 1 ou 2 slides de uso para o onboarding', () => {
    expect(USAGE_SLIDES.length).toBeGreaterThanOrEqual(1);
    expect(USAGE_SLIDES.length).toBeLessThanOrEqual(2);
    for (const slide of USAGE_SLIDES) {
      expect(slide.title.trim()).not.toBe('');
      expect(slide.subtitle.trim()).not.toBe('');
      expect(slide.badge.trim()).not.toBe('');
    }
  });

  it('não contém caracteres corrompidos', () => {
    const all = JSON.stringify([HOW_TO_SECTIONS, USAGE_SLIDES]);
    expect(all).not.toMatch(/�|Ã|Â/);
  });
});
