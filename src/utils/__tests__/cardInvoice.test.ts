import {
  addDaysToYmd,
  checkCardLimit,
  computeAllInvoiceTotals,
  computeAvailableLimit,
  computeInvoiceTotals,
  computeLimitUsagePercent,
  computeOpenCents,
  getClosingDate,
  getDueDate,
  getInvoiceStatus,
  listInvoicesDueOrOverdue,
  listInvoicesDueWithin,
  pickFocusInvoiceMonth,
} from '@/utils/cardInvoice';

const card = { closing_day: 25, due_day: 5 };

const buy = (date: string, amount_cents: number) => ({ date, amount_cents });
const pay = (invoice_month: string, amount_cents: number) => ({
  invoice_month,
  amount_cents,
});

describe('Datas da fatura', () => {
  it('fechamento no dia configurado', () => {
    expect(getClosingDate(card, '2026-10')).toBe('2026-10-25');
  });

  it('fechamento 31 usa o último dia do mês (inclusive fevereiro bissexto)', () => {
    const c = { closing_day: 31, due_day: 10 };
    expect(getClosingDate(c, '2026-02')).toBe('2026-02-28');
    expect(getClosingDate(c, '2028-02')).toBe('2028-02-29');
    expect(getClosingDate(c, '2026-04')).toBe('2026-04-30');
    expect(getClosingDate(c, '2026-01')).toBe('2026-01-31');
  });

  it('vencimento depois do fechamento vence no mesmo mês', () => {
    expect(getDueDate({ closing_day: 10, due_day: 20 }, '2026-10')).toBe('2026-10-20');
  });

  it('vencimento antes ou no dia do fechamento vence no mês seguinte', () => {
    expect(getDueDate(card, '2026-10')).toBe('2026-11-05');
    expect(getDueDate({ closing_day: 10, due_day: 10 }, '2026-10')).toBe('2026-11-10');
  });

  it('vencimento na virada de ano', () => {
    expect(getDueDate(card, '2026-12')).toBe('2027-01-05');
  });

  it('vencimento 31 usa o último dia do mês', () => {
    expect(getDueDate({ closing_day: 10, due_day: 31 }, '2026-02')).toBe('2026-02-28');
    expect(getDueDate({ closing_day: 31, due_day: 30 }, '2026-01')).toBe('2026-02-28');
  });

  it('soma dias sem depender do fuso horário', () => {
    expect(addDaysToYmd('2026-12-20', 30)).toBe('2027-01-19');
    expect(addDaysToYmd('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysToYmd('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('Totais e estado da fatura', () => {
  const purchases = [
    buy('2026-10-05', 10000), // fatura de out/2026 (fecha dia 25)
    buy('2026-10-24', 5000), // out/2026
    buy('2026-10-25', 7000), // no fechamento: nov/2026
    buy('2026-12-30', 3000), // jan/2027 (virada de ano)
  ];

  it('soma só as compras que entram na fatura, pela data da compra', () => {
    expect(computeInvoiceTotals(card, purchases, [], '2026-10').totalCents).toBe(15000);
    expect(computeInvoiceTotals(card, purchases, [], '2026-11').totalCents).toBe(7000);
    expect(computeInvoiceTotals(card, purchases, [], '2027-01').totalCents).toBe(3000);
  });

  it('mês sem compras tem total zero', () => {
    const t = computeInvoiceTotals(card, purchases, [], '2026-09');
    expect(t).toEqual({ totalCents: 0, paidCents: 0, toPayCents: 0 });
    expect(getInvoiceStatus(t, '2026-09-25', '2026-10-01')).toBe('empty');
  });

  it('calcula pago e a pagar com pagamento parcial e vários pagamentos', () => {
    const payments = [pay('2026-10', 4000), pay('2026-10', 1000), pay('2026-11', 500)];
    const t = computeInvoiceTotals(card, purchases, payments, '2026-10');
    expect(t).toEqual({ totalCents: 15000, paidCents: 5000, toPayCents: 10000 });
  });

  it('estado: aberta antes do fechamento, fechada no dia e depois', () => {
    const t = computeInvoiceTotals(card, purchases, [], '2026-10');
    expect(getInvoiceStatus(t, '2026-10-25', '2026-10-24')).toBe('open');
    expect(getInvoiceStatus(t, '2026-10-25', '2026-10-25')).toBe('closed');
    expect(getInvoiceStatus(t, '2026-10-25', '2026-11-30')).toBe('closed');
  });

  it('estado: paga quando não há nada a pagar, mesmo aberta', () => {
    const t = computeInvoiceTotals(card, purchases, [pay('2026-10', 15000)], '2026-10');
    expect(t.toPayCents).toBe(0);
    expect(getInvoiceStatus(t, '2026-10-25', '2026-10-10')).toBe('paid');
    expect(getInvoiceStatus(t, '2026-10-25', '2026-11-10')).toBe('paid');
  });

  it('o a pagar nunca fica negativo', () => {
    const t = computeInvoiceTotals(card, purchases, [pay('2026-10', 99999)], '2026-10');
    expect(t.toPayCents).toBe(0);
  });
});

describe('Limite disponível', () => {
  const purchases = [
    buy('2026-10-05', 10000),
    buy('2026-10-25', 7000),
    buy('2026-12-30', 3000),
  ];

  it('o em aberto soma o a pagar de todas as faturas, inclusive futuras', () => {
    const all = computeAllInvoiceTotals(card, purchases, []);
    expect(computeOpenCents(all)).toBe(20000);
  });

  it('pagamento total ou parcial libera o limite', () => {
    const all = computeAllInvoiceTotals(card, purchases, [
      pay('2026-10', 10000),
      pay('2026-11', 2000),
    ]);
    expect(computeOpenCents(all)).toBe(8000); // 5.000 de nov + 3.000 de jan
  });

  it('limite disponível = limite menos o em aberto e pode ficar negativo', () => {
    expect(computeAvailableLimit(100000, 20000)).toBe(80000);
    expect(computeAvailableLimit(10000, 20000)).toBe(-10000);
    expect(computeLimitUsagePercent(100000, 20000)).toBe(20);
    expect(computeLimitUsagePercent(0, 20000)).toBe(0);
  });
});

describe('Aviso de limite', () => {
  it('não avisa quando a compra cabe no limite disponível', () => {
    expect(checkCardLimit(100000, 20000, 80000)).toEqual({
      availableCents: 80000,
      overByCents: 0,
      exceeds: false,
    });
  });

  it('avisa quando a compra passa do limite disponível', () => {
    expect(checkCardLimit(100000, 20000, 80001)).toEqual({
      availableCents: 80000,
      overByCents: 1,
      exceeds: true,
    });
  });

  it('com o limite já estourado, toda compra passa', () => {
    const c = checkCardLimit(10000, 20000, 500);
    expect(c.availableCents).toBe(-10000);
    expect(c.exceeds).toBe(true);
    expect(c.overByCents).toBe(500);
  });

  it('valor zero não gera aviso', () => {
    expect(checkCardLimit(10000, 0, 0).exceeds).toBe(false);
  });
});

describe('Fatura em destaque e vencimentos próximos', () => {
  const purchases = [buy('2026-10-05', 10000), buy('2026-11-05', 4000)];

  it('destaca a fatura fechada mais antiga com valor a pagar', () => {
    const all = computeAllInvoiceTotals(card, purchases, []);
    // Hoje 10/11: a de out fechou em 25/10 e não foi paga
    expect(pickFocusInvoiceMonth(card, all, '2026-11-10')).toBe('2026-10');
  });

  it('sem fatura fechada pendente, destaca a fatura em que uma compra de hoje entraria', () => {
    const all = computeAllInvoiceTotals(card, purchases, [pay('2026-10', 10000)]);
    expect(pickFocusInvoiceMonth(card, all, '2026-11-10')).toBe('2026-11');
    // Depois do fechamento de nov, a próxima compra vai para dez
    expect(pickFocusInvoiceMonth(card, all, '2026-11-26')).toBe('2026-11');
  });

  it('lista as faturas que vencem na janela de dias, com valor a pagar', () => {
    const all = computeAllInvoiceTotals(card, purchases, []);
    // out vence em 05/11; nov vence em 05/12
    expect(
      listInvoicesDueWithin(card, all, '2026-11-01', 30).map((u) => u.invoiceMonth)
    ).toEqual(['2026-10']); // 30 dias a partir de 01/11 termina em 01/12

    const upcoming = listInvoicesDueWithin(card, all, '2026-11-01', 40);
    expect(upcoming.map((u) => u.invoiceMonth)).toEqual(['2026-10', '2026-11']);
    expect(upcoming[0]).toEqual({
      invoiceMonth: '2026-10',
      dueDate: '2026-11-05',
      toPayCents: 10000,
    });

    // 30 dias a partir de 07/11 vai até 07/12: só a de nov (venceu a de out)
    const later = listInvoicesDueWithin(card, all, '2026-11-07', 30);
    expect(later.map((u) => u.invoiceMonth)).toEqual(['2026-11']);

    // Paga não aparece
    const paid = computeAllInvoiceTotals(card, purchases, [pay('2026-10', 10000)]);
    expect(
      listInvoicesDueWithin(card, paid, '2026-11-01', 40).map((u) => u.invoiceMonth)
    ).toEqual(['2026-11']);
  });

  it('fatura vencida e não paga continua na lista, marcada como vencida, e some quando paga', () => {
    const all = computeAllInvoiceTotals(card, purchases, []);
    // Em 07/11 a de outubro (vence 05/11) está vencida; a de novembro vence em 05/12
    const list = listInvoicesDueOrOverdue(card, all, '2026-11-07', 30);
    expect(list.map((u) => [u.invoiceMonth, u.overdue])).toEqual([
      ['2026-10', true],
      ['2026-11', false],
    ]);
    // No dia do vencimento ainda não está vencida
    expect(listInvoicesDueOrOverdue(card, all, '2026-11-05', 30)[0].overdue).toBe(false);
    // Paga: some
    const paid = computeAllInvoiceTotals(card, purchases, [pay('2026-10', 10000)]);
    expect(listInvoicesDueOrOverdue(card, paid, '2026-11-07', 30).map((u) => u.invoiceMonth)).toEqual([
      '2026-11',
    ]);
    // Paga em parte continua aparecendo, com o saldo restante
    const partial = computeAllInvoiceTotals(card, purchases, [pay('2026-10', 4000)]);
    expect(listInvoicesDueOrOverdue(card, partial, '2026-11-07', 30)[0]).toMatchObject({
      invoiceMonth: '2026-10',
      toPayCents: 6000,
      overdue: true,
    });
  });

  it('vencimento na virada de ano entra na janela de 30 dias', () => {
    const all = computeAllInvoiceTotals(card, [buy('2026-12-10', 9000)], []);
    const upcoming = listInvoicesDueWithin(card, all, '2026-12-20', 30);
    expect(upcoming).toEqual([
      { invoiceMonth: '2026-12', dueDate: '2027-01-05', toPayCents: 9000 },
    ]);
  });
});
