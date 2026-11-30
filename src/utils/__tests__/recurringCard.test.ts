import { CreditCard } from '@/types';
import {
  checkRuleLimit,
  getRuleCardOptions,
  getDeleteConfirmMessage,
  getRuleCardState,
  getRuleNextDateText,
  normalizeRuleCardId,
  RULE_CARD_CHANGE_NOTE,
  RULE_CARD_NOTE,
  RULE_PAUSED_CARD_LABEL,
  shouldShowCardChangeNote,
  shouldShowRuleCardPicker,
} from '../recurringCard';

const card = (id: string, archived = 0, limit = 100000): CreditCard => ({
  id,
  name: `Cartão ${id}`,
  limit_cents: limit,
  closing_day: 10,
  due_day: 17,
  archived,
  created_at: '2026-01-01',
});

describe('Seletor "Pagar com" da regra recorrente', () => {
  const a = card('a');
  const b = card('b');
  const old = card('old', 1);
  const list = { active: [a, b], archived: [old, card('old2', 1)] };

  it('oferece só os cartões ativos numa regra nova ou da conta', () => {
    expect(getRuleCardOptions(list, null).map((c) => c.id)).toEqual(['a', 'b']);
    expect(getRuleCardOptions(list, undefined).map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('ao editar regra de cartão arquivado, mostra só esse arquivado, sem permitir outro', () => {
    expect(getRuleCardOptions(list, 'old').map((c) => c.id)).toEqual(['a', 'b', 'old']);
  });

  it('regra de cartão ativo não acrescenta arquivados', () => {
    expect(getRuleCardOptions(list, 'a').map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('só oferece cartão para despesa e com cartão disponível', () => {
    expect(shouldShowRuleCardPicker('expense', [a])).toBe(true);
    expect(shouldShowRuleCardPicker('income', [a])).toBe(false);
    expect(shouldShowRuleCardPicker('expense', [])).toBe(false);
    expect(shouldShowRuleCardPicker('expense', getRuleCardOptions({ active: [], archived: [] }, null))).toBe(false);
    expect(shouldShowRuleCardPicker('expense', getRuleCardOptions(undefined, null))).toBe(false);
    // Regra de cartão arquivado e nenhum cartão ativo: o arquivado aparece selecionado
    expect(
      shouldShowRuleCardPicker('expense', getRuleCardOptions({ active: [], archived: [old] }, 'old'))
    ).toBe(true);
  });

  it('trocar para receita volta para a conta', () => {
    expect(normalizeRuleCardId('income', 'a')).toBeNull();
    expect(normalizeRuleCardId('expense', 'a')).toBe('a');
    expect(normalizeRuleCardId('expense', null)).toBeNull();
    expect(normalizeRuleCardId('expense', undefined)).toBeNull();
  });
});

describe('Textos explicativos', () => {
  it('têm o texto combinado, com acentuação correta', () => {
    expect(RULE_CARD_NOTE).toBe(
      'As compras desta regra entram na fatura do cartão e só saem da conta quando a fatura for paga.'
    );
    expect(RULE_CARD_CHANGE_NOTE).toBe('Vale para as próximas ocorrências. As já geradas não mudam.');
    expect(RULE_PAUSED_CARD_LABEL).toBe('Pausada: cartão arquivado');
  });

  it('o aviso de mudança só aparece ao editar e quando o cartão muda (inclusive voltar para a conta)', () => {
    expect(shouldShowCardChangeNote(false, null, 'a')).toBe(false);
    expect(shouldShowCardChangeNote(true, 'a', 'a')).toBe(false);
    expect(shouldShowCardChangeNote(true, null, null)).toBe(false);
    expect(shouldShowCardChangeNote(true, 'a', 'b')).toBe(true);
    expect(shouldShowCardChangeNote(true, 'a', null)).toBe(true);
    expect(shouldShowCardChangeNote(true, null, 'a')).toBe(true);
    expect(shouldShowCardChangeNote(true, undefined, null)).toBe(false);
  });
});

describe('Aviso de limite da regra', () => {
  it('regra nova: compara o valor com o limite disponível', () => {
    // limite 1.000, em aberto 900: sobram 100
    expect(checkRuleLimit({ limitCents: 100000, openCents: 90000, amountCents: 10000 }).exceeds).toBe(false);
    const over = checkRuleLimit({ limitCents: 100000, openCents: 90000, amountCents: 10001 });
    expect(over.exceeds).toBe(true);
    expect(over.availableCents).toBe(10000);
    expect(over.overByCents).toBe(1);
  });

  it('limite já estourado avisa para qualquer valor positivo', () => {
    const check = checkRuleLimit({ limitCents: 50000, openCents: 60000, amountCents: 100 });
    expect(check.exceeds).toBe(true);
    expect(check.availableCents).toBe(-10000);
  });

  it('regra que já existe no mesmo cartão não conta o valor dela em dobro', () => {
    // Regra de 100 já está no em aberto (900 de 1.000). Salvar sem mudar não avisa
    expect(
      checkRuleLimit({ limitCents: 100000, openCents: 100000, amountCents: 10000, currentRuleAmountCents: 10000 })
        .exceeds
    ).toBe(false);
    // Aumentar de 100 para 150 conta só o aumento (50) contra o disponível
    expect(
      checkRuleLimit({ limitCents: 100000, openCents: 95000, amountCents: 15000, currentRuleAmountCents: 10000 })
        .exceeds
    ).toBe(false);
    expect(
      checkRuleLimit({ limitCents: 100000, openCents: 98000, amountCents: 15000, currentRuleAmountCents: 10000 })
        .exceeds
    ).toBe(true);
    // Reduzir o valor nunca avisa
    expect(
      checkRuleLimit({ limitCents: 100000, openCents: 120000, amountCents: 5000, currentRuleAmountCents: 10000 })
        .exceeds
    ).toBe(false);
  });

  it('sem valor da regra existente (outro cartão ou regra nova), conta o valor inteiro', () => {
    expect(
      checkRuleLimit({ limitCents: 100000, openCents: 95000, amountCents: 10000, currentRuleAmountCents: null }).exceeds
    ).toBe(true);
  });
});

describe('Campo da próxima data na lista de recorrentes', () => {
  const fmt = (d: string) => d.split('-').reverse().join('/');

  it('regra pausada por cartão arquivado mostra "Pausada" no lugar de "Sem ocorrência futura"', () => {
    expect(getRuleNextDateText(null, true, fmt)).toBe('Pausada');
  });

  it('regra comum sem próxima data mantém "Sem ocorrência futura"; com data mostra a data', () => {
    expect(getRuleNextDateText(null, false, fmt)).toBe('Sem ocorrência futura');
    expect(getRuleNextDateText('2026-12-10', false, fmt)).toBe('Próxima: 10/12/2026');
  });
});

describe('Confirmação ao excluir uma transação', () => {
  it('ocorrência de regra ganha a frase sobre pausar ou excluir a regra', () => {
    const msg = getDeleteConfirmMessage({ recurring_rule_id: 'r1' });
    expect(msg).toContain('Deseja realmente excluir esta transação?');
    expect(msg).toContain(
      'Para parar esta assinatura, pause ou exclua a regra em Recorrentes. Se você apagar só esta compra, ela pode voltar.'
    );
  });

  it('transação comum, parcela e sem dados mantêm a mensagem de antes', () => {
    expect(getDeleteConfirmMessage({ recurring_rule_id: null })).toBe(
      'Deseja realmente excluir esta transação?'
    );
    expect(getDeleteConfirmMessage({})).toBe('Deseja realmente excluir esta transação?');
    expect(getDeleteConfirmMessage(undefined)).toBe('Deseja realmente excluir esta transação?');
  });
});

describe('Estado do cartão na lista de recorrentes', () => {
  it('regra da conta não tem selo nem pausa', () => {
    expect(getRuleCardState({ card_id: null })).toEqual({
      hasCard: false,
      cardName: null,
      pausedByArchivedCard: false,
    });
    expect(getRuleCardState({})).toMatchObject({ hasCard: false, pausedByArchivedCard: false });
  });

  it('regra de cartão ativo mostra o nome e não fica pausada', () => {
    expect(getRuleCardState({ card_id: 'a', card_name: 'Nubank', card_archived: 0 })).toEqual({
      hasCard: true,
      cardName: 'Nubank',
      pausedByArchivedCard: false,
    });
  });

  it('regra de cartão arquivado fica pausada e volta ao normal ao desarquivar', () => {
    expect(getRuleCardState({ card_id: 'a', card_name: 'Nubank', card_archived: 1 }).pausedByArchivedCard).toBe(true);
    expect(getRuleCardState({ card_id: 'a', card_name: 'Nubank', card_archived: 0 }).pausedByArchivedCard).toBe(false);
  });
});
