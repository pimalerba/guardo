import { RecurringRuleWithCategory, UpcomingCardInvoice } from '@/types';
import { addDaysToToday, buildUpcomingBills } from '../upcomingBills';

const rule = (extra: Partial<RecurringRuleWithCategory> = {}): RecurringRuleWithCategory => ({
  id: 'r1',
  category_id: 'cat',
  type: 'expense',
  amount_cents: 5000,
  description: 'Internet',
  frequency: 'monthly',
  day_of_month: 10,
  weekday: null,
  start_date: '2026-01-10',
  end_date: null,
  is_active: 1,
  created_at: '2026-01-01',
  card_id: null,
  category_name: 'Moradia',
  category_icon: 'Home',
  category_color: '#BA68C8',
  card_name: null,
  card_archived: null,
  card_closing_day: null,
  last_occurrence_date: null,
  ...extra,
});

const cardRule = (extra: Partial<RecurringRuleWithCategory> = {}) =>
  rule({
    id: 'rc',
    description: 'Streaming',
    category_name: 'Lazer',
    card_id: 'card-1',
    card_name: 'Nubank',
    card_archived: 0,
    card_closing_day: 20,
    ...extra,
  });

const invoice = (extra: Partial<UpcomingCardInvoice> = {}): UpcomingCardInvoice => ({
  card_id: 'card-1',
  card_name: 'Nubank',
  invoice_month: '2026-11',
  to_pay_cents: 30000,
  due_date: '2026-12-05',
  overdue: false,
  ...extra,
});

describe('Próximas Contas: nunca mostra a mesma despesa duas vezes', () => {
  it('regra da conta: a ocorrência de hoje já gerada não aparece de novo', () => {
    const today = '2026-11-10';
    const gerada = buildUpcomingBills({
      today,
      invoices: [],
      rules: [rule({ last_occurrence_date: '2026-11-10' })],
    });
    // Só a de 10/12 (dentro dos 30 dias) fica; a de hoje já é uma transação
    expect(gerada.map((i) => i.date)).toEqual(['2026-12-10']);

    const naoGerada = buildUpcomingBills({
      today,
      invoices: [],
      rules: [rule({ last_occurrence_date: '2026-10-10' })],
    });
    expect(naoGerada.map((i) => i.date)).toEqual(['2026-11-10', '2026-12-10']);
  });

  it('regra de cartão: a ocorrência de hoje já gerada também não repete', () => {
    const items = buildUpcomingBills({
      today: '2026-11-10',
      invoices: [],
      rules: [cardRule({ last_occurrence_date: '2026-11-10' })],
    });
    expect(items.map((i) => i.date)).toEqual(['2026-12-10']);
  });

  it('regra sem nenhuma ocorrência gerada mostra as da janela', () => {
    const items = buildUpcomingBills({
      today: '2026-11-10',
      invoices: [],
      rules: [rule({ last_occurrence_date: null, start_date: '2026-11-01' })],
    });
    expect(items.map((i) => i.date)).toEqual(['2026-11-10', '2026-12-10']);
  });
});

describe('Próximas Contas: regras no cartão', () => {
  it('mostra só as futuras, com o cartão e a fatura certa (antes e depois do fechamento)', () => {
    // Fecha dia 20: 10/12 entra na fatura de dez/2026; 25/12 na de jan/2027
    const antes = buildUpcomingBills({
      today: '2026-11-11',
      invoices: [],
      rules: [cardRule({ last_occurrence_date: '2026-11-10' })],
    });
    expect(antes).toHaveLength(1);
    expect(antes[0].date).toBe('2026-12-10');
    expect(antes[0].note).toBe('No cartão Nubank · entra na fatura de dez/2026');
    expect(antes[0].isCard).toBe(true);
    expect(antes[0].kind).toBe('rule');
    expect(antes[0].ruleId).toBe('rc');

    const depois = buildUpcomingBills({
      today: '2026-12-20',
      invoices: [],
      rules: [cardRule({ day_of_month: 25, last_occurrence_date: '2026-11-25' })],
    });
    expect(depois[0].date).toBe('2026-12-25');
    expect(depois[0].note).toBe('No cartão Nubank · entra na fatura de jan/2027');
  });

  it('não conta como saída de caixa: nem a ocorrência do cartão nem a fatura', () => {
    const items = buildUpcomingBills({
      today: '2026-11-11',
      invoices: [invoice()],
      rules: [
        cardRule({ last_occurrence_date: '2026-11-10' }),
        rule({ id: 'conta', last_occurrence_date: '2026-11-10' }),
        rule({ id: 'sal', type: 'income', category_name: 'Salário', description: 'Salário', last_occurrence_date: '2026-11-10' }),
      ],
    });
    const byKey = (prefix: string) => items.find((i) => i.key.startsWith(prefix))!;
    expect(byKey('rule_rc').cashOutflow).toBe(false);
    expect(byKey('invoice_').cashOutflow).toBe(false);
    expect(byKey('rule_conta').cashOutflow).toBe(true);
    expect(byKey('rule_sal').cashOutflow).toBe(false); // receita não é saída
    const outflow = items.filter((i) => i.cashOutflow).reduce((s, i) => s + i.amount_cents, 0);
    expect(outflow).toBe(5000); // só a regra da conta
  });

  it('regra de cartão arquivado (pausada) não aparece, e regra pausada à mão também não', () => {
    const items = buildUpcomingBills({
      today: '2026-11-11',
      invoices: [],
      rules: [
        cardRule({ card_archived: 1, last_occurrence_date: '2026-11-10' }),
        rule({ id: 'off', is_active: 0, last_occurrence_date: '2026-11-10' }),
      ],
    });
    expect(items).toEqual([]);
  });

  it('sem o dia de fechamento ainda mostra o cartão, sem inventar a fatura', () => {
    const items = buildUpcomingBills({
      today: '2026-11-11',
      invoices: [],
      rules: [cardRule({ card_closing_day: null, last_occurrence_date: '2026-11-10' })],
    });
    expect(items[0].note).toBe('No cartão Nubank');
  });
});

describe('Próximas Contas: faturas', () => {
  it('fatura a vencer mostra o vencimento e a vencida ganha a marca', () => {
    const items = buildUpcomingBills({
      today: '2026-11-07',
      invoices: [
        invoice({ invoice_month: '2026-10', due_date: '2026-11-05', overdue: true, to_pay_cents: 10000 }),
        invoice(),
      ],
      rules: [],
    });
    expect(items.map((i) => [i.invoice?.invoiceMonth, i.overdue])).toEqual([
      ['2026-10', true],
      ['2026-11', false],
    ]);
    expect(items[0].subtitle).toBe('Fatura de out/2026 • venceu em 05/11/2026');
    expect(items[1].subtitle).toBe('Fatura de nov/2026 • vence 05/12/2026');
    expect(items[0].title).toBe('Fatura Nubank');
    // Nenhum texto fixo termina em reticências
    for (const item of items) {
      expect(`${item.title}${item.subtitle}${item.note ?? ''}`).not.toMatch(/…|\.\.\./);
    }
  });

  it('a fatura paga some porque a lista de entrada já não a traz', () => {
    const items = buildUpcomingBills({ today: '2026-11-07', invoices: [], rules: [] });
    expect(items).toEqual([]);
  });

  it('mostra no máximo 5 itens, em ordem de data', () => {
    const invoices = [1, 2, 3].map((n) =>
      invoice({ card_id: `c${n}`, invoice_month: `2026-1${n}`, due_date: `2026-11-0${n}` })
    );
    const items = buildUpcomingBills({
      today: '2026-11-01',
      invoices,
      rules: [rule({ last_occurrence_date: '2026-10-10' }), cardRule({ last_occurrence_date: '2026-10-10' })],
    });
    expect(items).toHaveLength(5);
    const dates = items.map((i) => i.date);
    expect([...dates].sort()).toEqual(dates);
  });
});

describe('Regra da conta como antes', () => {
  it('mostra descrição, categoria e data, sem ícone de cartão nem nota', () => {
    const items = buildUpcomingBills({
      today: '2026-11-05',
      invoices: [],
      rules: [rule({ last_occurrence_date: '2026-10-10' })],
    });
    expect(items[0]).toMatchObject({
      title: 'Internet',
      subtitle: 'Moradia • 10/11/2026',
      note: null,
      isCard: false,
      overdue: false,
      cashOutflow: true,
      icon: 'Home',
    });
  });

  it('sem descrição usa o nome da categoria', () => {
    const items = buildUpcomingBills({
      today: '2026-11-05',
      invoices: [],
      rules: [rule({ description: null })],
    });
    expect(items[0].title).toBe('Moradia');
  });

  it('janela de 30 dias', () => {
    expect(addDaysToToday('2026-12-20', 30)).toBe('2027-01-19');
  });
});
