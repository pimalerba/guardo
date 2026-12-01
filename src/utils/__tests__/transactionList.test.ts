import { CardPaymentWithCard, TransactionWithCategory } from '@/types';
import {
  buildDaySections,
  computeListTotals,
  filterCardPayments,
  formatPaymentSubtitle,
  getEntryAccountDelta,
  matchesPaymentSearch,
  shouldShowCardPayments,
} from '@/utils/transactionList';

function tx(overrides: Partial<TransactionWithCategory>): TransactionWithCategory {
  return {
    id: 't',
    category_id: 'cat',
    type: 'expense',
    amount_cents: 1000,
    description: null,
    date: '2026-11-10',
    created_at: '2026-11-10T10:00:00Z',
    category_name: 'Alimentação',
    category_icon: 'Utensils',
    category_color: '#EF4444',
    ...overrides,
  };
}

function pay(overrides: Partial<CardPaymentWithCard>): CardPaymentWithCard {
  return {
    id: 'p',
    card_id: 'card-1',
    invoice_month: '2026-11',
    amount_cents: 5000,
    paid_date: '2026-11-10',
    created_at: '2026-11-10T12:00:00Z',
    card_name: 'PiBank',
    ...overrides,
  };
}

describe('Lista de Transações com pagamentos de fatura', () => {
  it('junta transações e pagamentos em ordem de data, do mais recente ao mais antigo', () => {
    const sections = buildDaySections(
      [
        tx({ id: 'a', date: '2026-11-03' }),
        tx({ id: 'b', date: '2026-11-20' }),
        tx({ id: 'c', date: '2026-11-10' }),
      ],
      [
        pay({ id: 'p1', paid_date: '2026-11-10' }),
        pay({ id: 'p2', paid_date: '2026-11-25' }),
        pay({ id: 'p3', paid_date: '2026-11-01' }),
      ]
    );

    expect(sections.map((s) => s.date)).toEqual([
      '2026-11-25',
      '2026-11-20',
      '2026-11-10',
      '2026-11-03',
      '2026-11-01',
    ]);
    // No dia 10 a transação e o pagamento ficam juntos
    const day10 = sections.find((s) => s.date === '2026-11-10')!;
    expect(day10.data.map((e) => `${e.kind}:${e.id}`).sort()).toEqual([
      'payment:p1',
      'transaction:c',
    ]);
  });

  it('dentro do dia, a linha mais recente (created_at) vem primeiro', () => {
    const [day] = buildDaySections(
      [tx({ id: 'cedo', created_at: '2026-11-10T08:00:00Z' })],
      [pay({ id: 'tarde', created_at: '2026-11-10T18:00:00Z' })]
    );
    expect(day.data.map((e) => e.id)).toEqual(['tarde', 'cedo']);
  });

  it('a linha de pagamento usa a data do pagamento e guarda cartão e mês da fatura', () => {
    const [day] = buildDaySections([], [pay({ paid_date: '2026-12-02', invoice_month: '2026-11' })]);
    expect(day.date).toBe('2026-12-02');
    const entry = day.data[0];
    expect(entry.kind).toBe('payment');
    if (entry.kind === 'payment') {
      expect(entry.payment.card_id).toBe('card-1');
      expect(entry.payment.invoice_month).toBe('2026-11');
    }
  });

  it('formata o subtítulo com o nome do cartão e o mês da fatura', () => {
    expect(formatPaymentSubtitle(pay({ invoice_month: '2026-11' }))).toBe(
      'PiBank • fatura de nov/2026'
    );
  });
});

describe('Filtros e busca dos pagamentos', () => {
  const payments = [pay({ id: 'p1' }), pay({ id: 'p2', card_name: 'Nubank Ultravioleta' })];
  const all = { type: 'all' as const, categoryId: null, search: '' };

  it('Todos mostra os pagamentos; Despesas e Receitas não', () => {
    expect(shouldShowCardPayments({ type: 'all', categoryId: null })).toBe(true);
    expect(shouldShowCardPayments({ type: 'expense', categoryId: null })).toBe(false);
    expect(shouldShowCardPayments({ type: 'income', categoryId: null })).toBe(false);
    expect(filterCardPayments(payments, all)).toHaveLength(2);
    expect(filterCardPayments(payments, { ...all, type: 'expense' })).toEqual([]);
    expect(filterCardPayments(payments, { ...all, type: 'income' })).toEqual([]);
  });

  it('com uma categoria selecionada, não mostra pagamentos', () => {
    expect(shouldShowCardPayments({ type: 'all', categoryId: 'cat-food' })).toBe(false);
    expect(filterCardPayments(payments, { ...all, categoryId: 'cat-food' })).toEqual([]);
  });

  it('a busca encontra pelo nome do cartão, sem diferenciar maiúsculas e acentos', () => {
    expect(matchesPaymentSearch(payments[1], 'nubank')).toBe(true);
    expect(matchesPaymentSearch(payments[1], 'ULTRAVIOLETA')).toBe(true);
    expect(matchesPaymentSearch(payments[0], 'nubank')).toBe(false);
    expect(matchesPaymentSearch(pay({ card_name: 'Cartão Itaú' }), 'itau')).toBe(true);
    expect(matchesPaymentSearch(pay({ card_name: 'Cartão Itaú' }), 'cartao')).toBe(true);
  });

  it('a busca encontra pelas palavras pagamento e fatura', () => {
    expect(matchesPaymentSearch(payments[0], 'pagamento')).toBe(true);
    expect(matchesPaymentSearch(payments[0], 'fatura')).toBe(true);
    expect(matchesPaymentSearch(payments[0], 'Pagamento de fatura')).toBe(true);
    expect(matchesPaymentSearch(payments[0], 'mercado')).toBe(false);
    expect(filterCardPayments(payments, { ...all, search: 'pagamento' })).toHaveLength(2);
    expect(filterCardPayments(payments, { ...all, search: 'nubank' })).toEqual([payments[1]]);
    expect(filterCardPayments(payments, { ...all, search: 'zzz' })).toEqual([]);
  });

  it('a faixa de valor também vale para os pagamentos', () => {
    const faturas = [
      pay({ id: 'a', amount_cents: 10000 }),
      pay({ id: 'b', amount_cents: 50000 }),
    ];
    expect(filterCardPayments(faturas, { ...all, minCents: 20000 }).map((p) => p.id)).toEqual(['b']);
    expect(filterCardPayments(faturas, { ...all, maxCents: 20000 }).map((p) => p.id)).toEqual(['a']);
    expect(
      filterCardPayments(faturas, { ...all, minCents: 60000, maxCents: 5000 })
    ).toHaveLength(2);
  });

  it('busca vazia mostra todos', () => {
    expect(matchesPaymentSearch(payments[0], '')).toBe(true);
    expect(matchesPaymentSearch(payments[0], '   ')).toBe(true);
  });
});

describe('Total do dia: movimento da conta', () => {
  it('soma receitas, subtrai despesas da conta e subtrai pagamentos de fatura', () => {
    const [day] = buildDaySections(
      [
        tx({ id: 'sal', type: 'income', amount_cents: 100000 }),
        tx({ id: 'mercado', type: 'expense', amount_cents: 20000 }),
      ],
      [pay({ amount_cents: 30000 })]
    );
    expect(day.totalDayCents).toBe(100000 - 20000 - 30000);
    expect(day.hasAccountMovement).toBe(true);
  });

  it('não conta compras no cartão (nem parcelas)', () => {
    const [day] = buildDaySections(
      [
        tx({ id: 'conta', amount_cents: 1000 }),
        tx({ id: 'cartao', amount_cents: 99999, card_id: 'card-1' }),
        tx({
          id: 'parcela',
          amount_cents: 5000,
          card_id: 'card-1',
          installment_group_id: 'g',
          installment_no: 2,
          installment_total: 3,
        }),
      ],
      []
    );
    expect(day.totalDayCents).toBe(-1000);
  });

  it('um dia só com compra no cartão não tem movimento da conta', () => {
    const [day] = buildDaySections([tx({ card_id: 'card-1' })], []);
    expect(day.totalDayCents).toBe(0);
    expect(day.hasAccountMovement).toBe(false);
  });

  it('um dia só com pagamento de fatura tem movimento negativo', () => {
    const [day] = buildDaySections([], [pay({ amount_cents: 7000 })]);
    expect(day.totalDayCents).toBe(-7000);
    expect(day.hasAccountMovement).toBe(true);
  });

  it('o movimento de cada linha', () => {
    const [day] = buildDaySections(
      [tx({ id: 'r', type: 'income', amount_cents: 300 })],
      [pay({ amount_cents: 200 })]
    );
    const deltas = Object.fromEntries(day.data.map((e) => [e.kind, getEntryAccountDelta(e)]));
    expect(deltas).toEqual({ transaction: 300, payment: -200 });
  });
});

describe('Totais do resumo lateral', () => {
  it('o pagamento desconta da conta, mas não é despesa', () => {
    const totals = computeListTotals(
      [
        tx({ id: 'sal', type: 'income', amount_cents: 100000 }),
        tx({ id: 'conta', amount_cents: 10000 }),
        tx({ id: 'cartao', amount_cents: 40000, card_id: 'card-1' }),
      ],
      [pay({ amount_cents: 15000 }), pay({ id: 'p2', amount_cents: 5000 })]
    );
    expect(totals.incomeCents).toBe(100000);
    expect(totals.expenseCents).toBe(50000); // sem os pagamentos
    expect(totals.cardCents).toBe(40000);
    expect(totals.paymentsCents).toBe(20000);
    expect(totals.netCents).toBe(100000 - 10000 - 20000);
  });
});
