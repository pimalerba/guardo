import {
  addMonthsToYearMonth,
  formatInvoiceMonthLabel,
  getEffectiveClosingDay,
  getInvoiceMonth,
  getInvoicePreview,
} from '@/utils/invoice';

const card = (closing_day: number) => ({ closing_day });

describe('Regra da fatura do cartão', () => {
  it('compra antes do fechamento entra na fatura que fecha neste mês', () => {
    expect(getInvoiceMonth(card(25), '2026-10-01')).toBe('2026-10');
    expect(getInvoiceMonth(card(25), '2026-10-24')).toBe('2026-10');
  });

  it('compra no dia do fechamento entra na fatura do mês seguinte', () => {
    expect(getInvoiceMonth(card(25), '2026-10-25')).toBe('2026-11');
  });

  it('compra depois do fechamento entra na fatura do mês seguinte', () => {
    expect(getInvoiceMonth(card(25), '2026-10-26')).toBe('2026-11');
    expect(getInvoiceMonth(card(25), '2026-10-31')).toBe('2026-11');
  });

  it('fechamento no dia 1: só o dia 1 em diante já cai no mês seguinte', () => {
    expect(getInvoiceMonth(card(1), '2026-05-01')).toBe('2026-06');
    expect(getInvoiceMonth(card(1), '2026-05-31')).toBe('2026-06');
  });

  it('virada de dezembro para janeiro', () => {
    expect(getInvoiceMonth(card(10), '2026-12-09')).toBe('2026-12');
    expect(getInvoiceMonth(card(10), '2026-12-10')).toBe('2027-01');
    expect(getInvoiceMonth(card(10), '2026-12-31')).toBe('2027-01');
  });

  it('fechamento 31 em fevereiro de ano não bissexto usa o dia 28', () => {
    expect(getEffectiveClosingDay(2026, 2, 31)).toBe(28);
    expect(getInvoiceMonth(card(31), '2026-02-27')).toBe('2026-02');
    expect(getInvoiceMonth(card(31), '2026-02-28')).toBe('2026-03');
  });

  it('fechamento 31 em fevereiro de ano bissexto usa o dia 29', () => {
    expect(getEffectiveClosingDay(2028, 2, 31)).toBe(29);
    expect(getInvoiceMonth(card(31), '2028-02-28')).toBe('2028-02');
    expect(getInvoiceMonth(card(31), '2028-02-29')).toBe('2028-03');
  });

  it('trata corretamente séculos (1900 não é bissexto, 2000 é)', () => {
    expect(getEffectiveClosingDay(1900, 2, 30)).toBe(28);
    expect(getEffectiveClosingDay(2000, 2, 30)).toBe(29);
  });

  it('fechamento 31 em meses de 30 dias usa o dia 30', () => {
    expect(getEffectiveClosingDay(2026, 4, 31)).toBe(30);
    expect(getInvoiceMonth(card(31), '2026-04-29')).toBe('2026-04');
    expect(getInvoiceMonth(card(31), '2026-04-30')).toBe('2026-05');
  });

  it('fechamento 31 em mês de 31 dias vale só no dia 31', () => {
    expect(getInvoiceMonth(card(31), '2026-01-30')).toBe('2026-01');
    expect(getInvoiceMonth(card(31), '2026-01-31')).toBe('2026-02');
  });

  it('rejeita datas e dias de fechamento inválidos', () => {
    expect(() => getInvoiceMonth(card(10), '2026-02-30')).toThrow(/inválida/);
    expect(() => getInvoiceMonth(card(10), '26-02-10')).toThrow(/inválida/);
    expect(() => getInvoiceMonth(card(10), '2026-13-01')).toThrow(/inválida/);
    expect(() => getInvoiceMonth(card(0), '2026-02-10')).toThrow(/fechamento/);
    expect(() => getInvoiceMonth(card(32), '2026-02-10')).toThrow(/fechamento/);
  });

  it('soma e subtrai meses com virada de ano', () => {
    expect(addMonthsToYearMonth('2026-12', 1)).toBe('2027-01');
    expect(addMonthsToYearMonth('2027-01', -1)).toBe('2026-12');
    expect(addMonthsToYearMonth('2026-05', 14)).toBe('2027-07');
  });

  it('a prévia do formulário muda ao trocar a data de antes para depois do fechamento', () => {
    const c = card(25);
    // Mesma sequência de datas que o usuário escolhe no seletor, uma após a outra.
    const steps: [string, string][] = [
      ['2026-10-20', 'out/2026'], // antes do fechamento
      ['2026-10-25', 'nov/2026'], // no dia do fechamento
      ['2026-10-30', 'nov/2026'], // depois do fechamento
      ['2026-10-10', 'out/2026'], // volta para antes
    ];
    for (const [date, label] of steps) {
      expect(getInvoicePreview(c, date)?.label).toBe(label);
    }
  });

  it('a prévia muda do fim de um mês para o início do seguinte', () => {
    const c = card(10);
    expect(getInvoicePreview(c, '2026-10-31')).toEqual({
      invoiceMonth: '2026-11',
      label: 'nov/2026',
    });
    expect(getInvoicePreview(c, '2026-11-01')).toEqual({
      invoiceMonth: '2026-11',
      label: 'nov/2026',
    });
    expect(getInvoicePreview(c, '2026-11-10')?.label).toBe('dez/2026');

    // Fim de dezembro para o início de janeiro: o ano da fatura acompanha
    expect(getInvoicePreview(c, '2026-12-31')?.label).toBe('jan/2027');
    expect(getInvoicePreview(c, '2027-01-01')?.label).toBe('jan/2027');

    // Fechamento no último dia do mês
    const last = card(31);
    expect(getInvoicePreview(last, '2026-10-31')?.label).toBe('nov/2026');
    expect(getInvoicePreview(last, '2026-11-01')?.label).toBe('nov/2026');
    expect(getInvoicePreview(last, '2026-11-29')?.label).toBe('nov/2026');
    expect(getInvoicePreview(last, '2026-11-30')?.label).toBe('dez/2026');
  });

  it('a prévia usa o cartão e a data informados, sem guardar valor anterior', () => {
    const a = card(5);
    const b = card(28);
    expect(getInvoicePreview(a, '2026-10-15')?.label).toBe('nov/2026');
    expect(getInvoicePreview(b, '2026-10-15')?.label).toBe('out/2026');
    expect(getInvoicePreview(a, '2026-10-15')?.label).toBe('nov/2026');
  });

  it('a prévia é nula, sem lançar erro, quando falta cartão ou a data é inválida', () => {
    expect(getInvoicePreview(null, '2026-10-15')).toBeNull();
    expect(getInvoicePreview(undefined, '2026-10-15')).toBeNull();
    expect(getInvoicePreview(card(10), '')).toBeNull();
    expect(getInvoicePreview(card(10), undefined)).toBeNull();
    expect(getInvoicePreview(card(10), '2026-10-')).toBeNull();
    expect(getInvoicePreview(card(10), '2026-02-30')).toBeNull();
  });

  it('formata o rótulo curto do mês da fatura', () => {
    expect(formatInvoiceMonthLabel('2026-12')).toBe('dez/2026');
    expect(formatInvoiceMonthLabel('2027-01')).toBe('jan/2027');
    expect(formatInvoiceMonthLabel('invalido')).toBe('invalido');
  });
});
