import { CreditCard } from '@/types';
import {
  applyCardChange,
  applyInstallmentChange,
  applyRepeatChange,
  applyTypeChange,
  CreateChoices,
  getFirstInvoiceLabel,
  getOccurrenceCardInfo,
  getRepeatInstallmentUi,
  getRepeatPreview,
  NOTE_INSTALLMENT_NO_REPEAT,
  NOTE_RECURRING_CARD_FIXED,
  NOTE_RECURRING_NO_INSTALLMENT,
  resolveCreateKind,
} from '../transactionFormRules';

const MIN = 1;
const MAX = 24;

const base: CreateChoices = { type: 'expense', cardId: 'card-a', installmentCount: 1, repeat: 'never' };

const card = (id: string, name: string, archived = 0): CreditCard => ({
  id,
  name,
  limit_cents: 100000,
  closing_day: 20,
  due_day: 27,
  archived,
  created_at: '2026-01-01',
});

describe('Repetição e parcelas no formulário de transação', () => {
  it('escolher uma repetição deixa a compra à vista e desativa o seletor de parcelas', () => {
    const parcelada: CreateChoices = { ...base, installmentCount: 6 };
    // Com parcelas, "Repetir" está desativado: a UI não chega a aplicar a repetição.
    expect(getRepeatInstallmentUi(parcelada.repeat, parcelada.installmentCount).repeatDisabled).toBe(true);

    const repetindo = applyRepeatChange(base, 'monthly');
    expect(repetindo).toMatchObject({ repeat: 'monthly', installmentCount: 1, cardId: 'card-a' });
    const ui = getRepeatInstallmentUi(repetindo.repeat, repetindo.installmentCount);
    expect(ui.installmentsDisabled).toBe(true);
    expect(ui.installmentsNote).toBe(NOTE_INSTALLMENT_NO_REPEAT);
    expect(ui.installmentsNote).toBe('Compra parcelada não se repete.');
    expect(ui.repeatDisabled).toBe(false);
  });

  it('escolher mais de uma parcela volta a repetição para Nunca e a desativa', () => {
    const repetindo = applyRepeatChange(base, 'weekly');
    // O seletor está desativado; se fosse forçado, a regra pura ainda protege
    const forcado = applyInstallmentChange(repetindo, 3, MIN, MAX);
    expect(forcado).toMatchObject({ installmentCount: 3, repeat: 'never' });

    const ui = getRepeatInstallmentUi(forcado.repeat, forcado.installmentCount);
    expect(ui.repeatDisabled).toBe(true);
    expect(ui.repeatNote).toBe(NOTE_RECURRING_NO_INSTALLMENT);
    expect(ui.repeatNote).toBe('Compra recorrente não se parcela.');
    expect(ui.installmentsDisabled).toBe(false);
  });

  it('voltar a "Nunca" ou à vista libera os dois', () => {
    const ui = getRepeatInstallmentUi('never', 1);
    expect(ui).toEqual({
      installmentsDisabled: false,
      installmentsNote: null,
      repeatDisabled: false,
      repeatNote: null,
    });
    expect(applyRepeatChange({ ...base, repeat: 'monthly' }, 'never').repeat).toBe('never');
    expect(applyInstallmentChange({ ...base, installmentCount: 4 }, 1, MIN, MAX).installmentCount).toBe(1);
  });

  it('o número de parcelas respeita o mínimo e o máximo', () => {
    expect(applyInstallmentChange(base, 0, MIN, MAX).installmentCount).toBe(1);
    expect(applyInstallmentChange(base, 99, MIN, MAX).installmentCount).toBe(24);
    expect(applyInstallmentChange(base, 24, MIN, MAX).repeat).toBe('never');
  });

  it('trocar para Receita zera cartão, parcelas e repetição; voltar para Despesa não inventa nada', () => {
    const cheio: CreateChoices = { type: 'expense', cardId: 'card-a', installmentCount: 1, repeat: 'monthly' };
    expect(applyTypeChange(cheio, 'income')).toEqual({
      type: 'income',
      cardId: null,
      installmentCount: 1,
      repeat: 'never',
    });
    const parcelado: CreateChoices = { ...base, installmentCount: 8 };
    expect(applyTypeChange(parcelado, 'income')).toMatchObject({ cardId: null, installmentCount: 1, repeat: 'never' });

    const receita: CreateChoices = { type: 'income', cardId: null, installmentCount: 1, repeat: 'never' };
    expect(applyTypeChange(receita, 'expense')).toEqual({ ...receita, type: 'expense' });
    // Tocar de novo no tipo já escolhido não apaga a repetição da receita (salário mensal)
    const salario: CreateChoices = { ...receita, repeat: 'monthly' };
    expect(applyTypeChange(salario, 'income')).toBe(salario);
  });

  it('receita nunca recebe cartão', () => {
    const receita: CreateChoices = { type: 'income', cardId: null, installmentCount: 1, repeat: 'never' };
    expect(applyCardChange(receita, 'card-a').cardId).toBeNull();
  });

  it('voltar para Conta zera as parcelas, mas mantém a repetição', () => {
    const next = applyCardChange({ ...base, installmentCount: 5 }, null);
    expect(next).toMatchObject({ cardId: null, installmentCount: 1 });
    const repetindo = applyCardChange({ ...base, repeat: 'monthly' }, null);
    expect(repetindo.repeat).toBe('monthly');
    // Cartão com repetição: a repetição continua valendo (compra recorrente no cartão)
    expect(applyCardChange({ ...base, cardId: null, repeat: 'yearly' }, 'card-b')).toMatchObject({
      cardId: 'card-b',
      repeat: 'yearly',
    });
  });
});

describe('Como a criação é gravada', () => {
  it('cartão com parcelas é parcelamento', () => {
    expect(resolveCreateKind({ cardId: 'c', installmentCount: 3, repeat: 'never' })).toBe('installments');
  });

  it('compra no cartão sem repetir e sem parcelar continua uma compra simples', () => {
    expect(resolveCreateKind({ cardId: 'c', installmentCount: 1, repeat: 'never' })).toBe('single');
    expect(resolveCreateKind({ cardId: null, installmentCount: 1, repeat: 'never' })).toBe('single');
  });

  it('com repetição vira regra recorrente, no cartão ou na conta', () => {
    expect(resolveCreateKind({ cardId: 'c', installmentCount: 1, repeat: 'monthly' })).toBe('recurring');
    expect(resolveCreateKind({ cardId: null, installmentCount: 1, repeat: 'weekly' })).toBe('recurring');
  });
});

describe('Prévia da repetição', () => {
  it('mostra "Repete todo mês, a partir de nov/2026"', () => {
    expect(getRepeatPreview('monthly', '2026-11-10')).toBe('Repete todo mês, a partir de nov/2026');
  });

  it('semana e ano', () => {
    expect(getRepeatPreview('weekly', '2026-11-03')).toBe('Repete toda semana, a partir de 03/11/2026');
    expect(getRepeatPreview('yearly', '2026-01-15')).toBe('Repete todo ano, a partir de jan/2026');
  });

  it('sem repetição ou sem data não há prévia', () => {
    expect(getRepeatPreview('never', '2026-11-10')).toBeNull();
    expect(getRepeatPreview('monthly', '')).toBeNull();
  });

  it('a fatura da primeira ocorrência sai da data e do fechamento do cartão', () => {
    expect(getFirstInvoiceLabel({ closing_day: 20 }, '2026-11-10')).toBe('nov/2026');
    expect(getFirstInvoiceLabel({ closing_day: 20 }, '2026-11-25')).toBe('dez/2026');
    expect(getFirstInvoiceLabel({ closing_day: 20 }, '2026-12-25')).toBe('jan/2027');
    expect(getFirstInvoiceLabel(null, '2026-11-10')).toBeNull();
  });
});

describe('Cartão da ocorrência na edição (só informação)', () => {
  const cards = { active: [card('a', 'Nubank')], archived: [card('z', 'Antigo', 1)] };

  it('ocorrência no cartão mostra o nome do cartão', () => {
    expect(getOccurrenceCardInfo({ recurring_rule_id: 'r', card_id: 'a' }, cards)).toEqual({
      cardName: 'Nubank',
      archived: false,
    });
  });

  it('cartão arquivado aparece identificado', () => {
    expect(getOccurrenceCardInfo({ recurring_rule_id: 'r', card_id: 'z' }, cards)).toEqual({
      cardName: 'Antigo',
      archived: true,
    });
  });

  it('ocorrência da conta, compra comum e carregando não mostram nada', () => {
    expect(getOccurrenceCardInfo({ recurring_rule_id: 'r', card_id: null }, cards)).toBeNull();
    expect(getOccurrenceCardInfo({ recurring_rule_id: null, card_id: 'a' }, cards)).toBeNull();
    expect(getOccurrenceCardInfo(undefined, cards)).toBeNull();
  });

  it('a frase de orientação é a combinada', () => {
    expect(NOTE_RECURRING_CARD_FIXED).toBe(
      'Para trocar o cartão desta assinatura, edite a regra em Recorrentes.'
    );
  });
});
