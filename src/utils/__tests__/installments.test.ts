import {
  addMonthsClamped,
  buildInstallmentPlan,
  countScopeTargets,
  formatInstallmentCsvMark,
  formatInstallmentMark,
  getInstallmentPreview,
  isValidInstallmentCount,
  splitInstallments,
} from '@/utils/installments';

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('Divisão do parcelamento em centavos', () => {
  it('100,00 em 3x dá 33,34 / 33,33 / 33,33', () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333]);
  });

  it('divisão exata não deixa diferença', () => {
    expect(splitInstallments(9000, 3)).toEqual([3000, 3000, 3000]);
    expect(splitInstallments(10000, 2)).toEqual([5000, 5000]);
  });

  it('valores com poucos centavos: a diferença fica na primeira', () => {
    expect(splitInstallments(5, 3)).toEqual([3, 1, 1]);
    expect(splitInstallments(2, 3)).toEqual([2, 0, 0]);
    expect(splitInstallments(1, 2)).toEqual([1, 0]);
  });

  it('a soma é sempre igual ao total, para todos os totais e quantidades', () => {
    for (const total of [1, 2, 3, 7, 99, 100, 101, 999, 10000, 12345, 99999999]) {
      for (let n = 1; n <= 24; n++) {
        const parts = splitInstallments(total, n);
        expect(parts).toHaveLength(n);
        expect(sum(parts)).toBe(total);
        // Primeira parcela é a maior; as demais são iguais ao piso
        expect(parts[0]).toBeGreaterThanOrEqual(parts[1] ?? parts[0]);
        expect(new Set(parts.slice(1)).size).toBeLessThanOrEqual(1);
      }
    }
  });

  it('uma parcela é compra à vista', () => {
    expect(splitInstallments(12345, 1)).toEqual([12345]);
  });

  it('recusa total inválido e quantidade fora de 1 a 24', () => {
    expect(() => splitInstallments(0, 3)).toThrow(/maior que zero/);
    expect(() => splitInstallments(-5, 3)).toThrow(/maior que zero/);
    expect(() => splitInstallments(100.5, 3)).toThrow(/maior que zero/);
    expect(() => splitInstallments(10000, 0)).toThrow(/de 1 a 24/);
    expect(() => splitInstallments(10000, 25)).toThrow(/de 1 a 24/);
    expect(() => splitInstallments(10000, 2.5)).toThrow(/de 1 a 24/);
    expect(isValidInstallmentCount(24)).toBe(true);
    expect(isValidInstallmentCount(25)).toBe(false);
  });
});

describe('Datas das parcelas', () => {
  it('soma meses mantendo o dia', () => {
    expect(addMonthsClamped('2026-10-15', 0)).toBe('2026-10-15');
    expect(addMonthsClamped('2026-10-15', 1)).toBe('2026-11-15');
    expect(addMonthsClamped('2026-10-15', 3)).toBe('2027-01-15');
  });

  it('dia 31: fevereiro usa o último dia e março volta para o 31 (não em cadeia)', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-01-31', 3)).toBe('2026-04-30');
    expect(addMonthsClamped('2026-01-31', 4)).toBe('2026-05-31');
  });

  it('fevereiro bissexto e não bissexto', () => {
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2028-01-30', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2028-02-29', 12)).toBe('2029-02-28');
    expect(addMonthsClamped('2028-02-29', 48)).toBe('2032-02-29');
  });

  it('virada de dezembro para janeiro e vários anos', () => {
    expect(addMonthsClamped('2026-12-31', 1)).toBe('2027-01-31');
    expect(addMonthsClamped('2026-12-15', 2)).toBe('2027-02-15');
    expect(addMonthsClamped('2026-11-30', 14)).toBe('2028-01-30');
  });

  it('rejeita datas inválidas', () => {
    expect(() => addMonthsClamped('2026-02-30', 1)).toThrow(/inválida/);
    expect(() => addMonthsClamped('26-02-10', 1)).toThrow(/inválida/);
    expect(() => addMonthsClamped('2026-13-01', 1)).toThrow(/inválida/);
  });

  it('24 parcelas: 24 datas distintas, uma por mês, até dois anos depois', () => {
    const plan = buildInstallmentPlan({ closing_day: 10 }, '2026-01-31', 240000, 24);
    expect(plan).toHaveLength(24);
    expect(plan[0].date).toBe('2026-01-31');
    expect(plan[1].date).toBe('2026-02-28');
    expect(plan[2].date).toBe('2026-03-31');
    expect(plan[23].date).toBe('2027-12-31');
    expect(new Set(plan.map((p) => p.date.slice(0, 7))).size).toBe(24);
    expect(sum(plan.map((p) => p.amount_cents))).toBe(240000);
  });
});

describe('Plano do parcelamento e fatura de cada parcela', () => {
  it('cada parcela cai na fatura pela regra de fechamento aplicada à data da parcela', () => {
    // Fecha dia 25: compra em 20/10 entra em out; em 25/10 ou depois, em nov
    const before = buildInstallmentPlan({ closing_day: 25 }, '2026-10-20', 30000, 3);
    expect(before.map((p) => p.invoice_month)).toEqual(['2026-10', '2026-11', '2026-12']);

    const after = buildInstallmentPlan({ closing_day: 25 }, '2026-10-26', 30000, 3);
    expect(after.map((p) => p.invoice_month)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(after.map((p) => p.date)).toEqual(['2026-10-26', '2026-11-26', '2026-12-26']);
  });

  it('fechamento 31 com compra no dia 31 respeita o último dia de cada mês', () => {
    const plan = buildInstallmentPlan({ closing_day: 31 }, '2026-01-31', 40000, 4);
    // 31/01 (fecha 31): fatura de fev; 28/02 (fecha 28): fatura de mar; 31/03: abr; 30/04 (fecha 30): mai
    expect(plan.map((p) => p.date)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    expect(plan.map((p) => p.invoice_month)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
    ]);
  });

  it('numera as parcelas de 1 a N', () => {
    const plan = buildInstallmentPlan({ closing_day: 10 }, '2026-05-05', 100, 4);
    expect(plan.map((p) => p.installment_no)).toEqual([1, 2, 3, 4]);
  });
});

describe('Prévia do formulário', () => {
  const card = { closing_day: 25 };

  it('mostra o valor das parcelas e a diferença da primeira', () => {
    const preview = getInstallmentPreview(card, '2026-10-10', 10000, 3);
    expect(preview?.summary).toMatch(/^3x de R\$\s33,33 \(a primeira de R\$\s33,34\)$/);
    expect(preview?.firstInvoiceLabel).toBe('out/2026');
    expect(preview?.lastInvoiceLabel).toBe('dez/2026');
    expect(preview?.invoicesText).toBe(
      'A primeira entra na fatura de out/2026 e a última na de dez/2026.'
    );
  });

  it('sem diferença, não menciona a primeira parcela', () => {
    const preview = getInstallmentPreview(card, '2026-10-10', 9000, 3);
    expect(preview?.summary).toMatch(/^3x de R\$\s30,00$/);
  });

  it('é nula para compra à vista, sem cartão ou com dados inválidos', () => {
    expect(getInstallmentPreview(card, '2026-10-10', 10000, 1)).toBeNull();
    expect(getInstallmentPreview(null, '2026-10-10', 10000, 3)).toBeNull();
    expect(getInstallmentPreview(card, '', 10000, 3)).toBeNull();
    expect(getInstallmentPreview(card, '2026-10-10', 0, 3)).toBeNull();
    expect(getInstallmentPreview(card, '2026-02-30', 10000, 3)).toBeNull();
  });

  it('conta as parcelas de cada modo e quantas ficam de fora por fatura paga', () => {
    const parcels = [
      { installment_no: 1, locked: true },
      { installment_no: 2, locked: true },
      { installment_no: 3, locked: false },
      { installment_no: 4, locked: false },
    ];
    expect(countScopeTargets(parcels, 3, 'single')).toEqual({ total: 1, deletable: 1, skipped: 0 });
    expect(countScopeTargets(parcels, 3, 'following')).toEqual({ total: 2, deletable: 2, skipped: 0 });
    expect(countScopeTargets(parcels, 3, 'all')).toEqual({ total: 4, deletable: 2, skipped: 2 });
    expect(countScopeTargets(parcels, 2, 'following')).toEqual({ total: 3, deletable: 2, skipped: 1 });
  });

  it('a marca da parcela no CSV usa "3 de 10" (o Excel converteria "3/10" em data)', () => {
    expect(formatInstallmentCsvMark(3, 10)).toBe('3 de 10');
    expect(formatInstallmentCsvMark(1, 24)).toBe('1 de 24');
    expect(formatInstallmentCsvMark(1, 1)).toBeNull();
    expect(formatInstallmentCsvMark(null, null)).toBeNull();
    // Telas e PDF continuam com a barra
    expect(formatInstallmentMark(3, 10)).toBe('3/10');
  });

  it('formata a marca da parcela', () => {
    expect(formatInstallmentMark(3, 10)).toBe('3/10');
    expect(formatInstallmentMark(1, 1)).toBeNull();
    expect(formatInstallmentMark(null, null)).toBeNull();
  });
});
