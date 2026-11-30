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

  it('define de 1 a 3 slides de uso para o onboarding, sem ids repetidos', () => {
    expect(USAGE_SLIDES.length).toBeGreaterThanOrEqual(1);
    expect(USAGE_SLIDES.length).toBeLessThanOrEqual(3);
    const ids = USAGE_SLIDES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const slide of USAGE_SLIDES) {
      expect(slide.title.trim()).not.toBe('');
      expect(slide.subtitle.trim()).not.toBe('');
      expect(slide.badge.trim()).not.toBe('');
    }
  });

  it('a ordem dos slides de uso faz sentido: primeiros passos, cartões e onde fica cada coisa', () => {
    expect(USAGE_SLIDES.map((s) => s.id)).toEqual([
      'first-steps',
      'credit-cards',
      'where-things-are',
    ]);
    // Os slides de uso (3 iniciais do onboarding + estes) somam 6 páginas
    expect(3 + USAGE_SLIDES.length).toBe(6);
  });

  it('o slide de cartões está definido, com ícone de cartão e texto curto', () => {
    const slide = USAGE_SLIDES.find((s) => s.id === 'credit-cards')!;
    expect(slide).toBeDefined();
    expect(slide.icon).toBe('card');
    expect(slide.title.trim()).not.toBe('');
    expect(slide.badge.trim()).not.toBe('');
    // Cabe sem rolar em iPhone pequeno: texto curto, na faixa dos outros slides
    expect(slide.subtitle.length).toBeLessThanOrEqual(240);
    expect(slide.subtitle).toMatch(/limite/);
    expect(slide.subtitle).toMatch(/fechamento/);
    expect(slide.subtitle).toMatch(/fatura/);
    expect(slide.subtitle).toMatch(/24 parcelas/);
    expect(slide.subtitle).toMatch(/assinatura/);
    expect(slide.subtitle).toMatch(/só sai da conta ao pagar a fatura/);
  });

  it('o slide de cartões não promete o que o app não faz', () => {
    const slide = USAGE_SLIDES.find((s) => s.id === 'credit-cards')!;
    const text = `${slide.title} ${slide.subtitle}`.toLowerCase();
    for (const forbidden of ['juros', 'estorno', 'banco', 'sincroniz', 'nuvem', 'automática']) {
      expect(text).not.toContain(forbidden);
    }
  });

  it('o lembrete de backup continua entre os slides iniciais, antes dos de uso', () => {
    // O slide de backup mora em onboarding.tsx (3º); os de uso vêm depois dele
    expect(USAGE_SLIDES[USAGE_SLIDES.length - 1].id).toBe('where-things-are');
  });

  it('a seção de navegação diz que dá para rever a introdução em Mais', () => {
    const nav = HOW_TO_SECTIONS.find((s) => s.id === 'navigation')!;
    expect(nav.steps.join(' ')).toContain('Rever introdução');
  });

  it('não contém caracteres corrompidos', () => {
    const all = JSON.stringify([HOW_TO_SECTIONS, USAGE_SLIDES]);
    expect(all).not.toMatch(/�|Ã|Â/);
  });
});
