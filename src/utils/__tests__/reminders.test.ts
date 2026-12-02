import { RecurringRuleWithCategory, UpcomingCardInvoice } from '@/types';
import {
  buildReminders,
  DEFAULT_REMINDER_PREFS,
  getReminderInvoiceTarget,
  parseReminderPrefs,
  Reminder,
  REMINDER_MAX_ITEMS,
  ReminderPrefs,
  serializeReminderPrefs,
} from '../reminders';

const ON: ReminderPrefs = { ...DEFAULT_REMINDER_PREFS, enabled: true };

function rule(over: Partial<RecurringRuleWithCategory> = {}): RecurringRuleWithCategory {
  return {
    id: 'r1',
    category_id: 'c1',
    type: 'expense',
    amount_cents: 12000,
    description: 'Conta de Luz',
    frequency: 'monthly',
    day_of_month: 10,
    weekday: null,
    start_date: '2026-01-10',
    end_date: null,
    is_active: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    category_name: 'Moradia',
    category_icon: 'Home',
    category_color: '#000000',
    card_id: null,
    last_occurrence_date: null,
    ...over,
  };
}

function invoice(over: Partial<UpcomingCardInvoice> = {}): UpcomingCardInvoice {
  return {
    card_id: 'card1',
    card_name: 'PiBank',
    invoice_month: '2026-12',
    to_pay_cents: 45050,
    due_date: '2026-12-15',
    overdue: false,
    card_archived: 0,
    ...over,
  };
}

/** Data e hora locais no formato AAAA-MM-DD HH:MM. */
function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function build(input: {
  now?: Date;
  rules?: RecurringRuleWithCategory[];
  invoices?: UpcomingCardInvoice[];
  prefs?: Partial<ReminderPrefs>;
}): Reminder[] {
  return buildReminders({
    now: input.now ?? new Date(2026, 11, 2, 8, 0),
    rules: input.rules ?? [],
    invoices: input.invoices ?? [],
    prefs: { ...ON, ...input.prefs },
  });
}

describe('preferências dos lembretes', () => {
  it('vêm desligadas, 1 dia antes, às 9:00 e sem valores', () => {
    expect(parseReminderPrefs(null)).toEqual({
      enabled: false,
      leadDays: 1,
      time: '09:00',
      showAmounts: false,
    });
  });

  it('ignora conteúdo inválido e faz ida e volta', () => {
    expect(parseReminderPrefs('{x')).toEqual(DEFAULT_REMINDER_PREFS);
    expect(parseReminderPrefs('{"leadDays":2,"time":"25:00"}')).toEqual(DEFAULT_REMINDER_PREFS);
    const prefs: ReminderPrefs = { enabled: true, leadDays: 0, time: '18:45', showAmounts: true };
    expect(parseReminderPrefs(serializeReminderPrefs(prefs))).toEqual(prefs);
  });
});

describe('buildReminders', () => {
  it('desligado não agenda nada', () => {
    expect(build({ rules: [rule()], prefs: { enabled: false } })).toEqual([]);
  });

  it.each([
    [0 as const, '2026-12-10 09:00', 'Conta de Luz vence hoje'],
    [1 as const, '2026-12-09 09:00', 'Conta de Luz vence amanhã'],
    [3 as const, '2026-12-07 09:00', 'Conta de Luz vence em 3 dias'],
  ])('antecedência de %i dia(s)', (leadDays, when, title) => {
    const first = build({ rules: [rule()], prefs: { leadDays } })[0];
    expect(stamp(first.fireAt)).toBe(when);
    expect(first.title).toBe(title);
    expect(first.id).toBe('guardo-bill:rule_r1_2026-12-10');
  });

  it('usa o horário escolhido e o identificador não muda com as preferências', () => {
    const a = build({ rules: [rule()] })[0];
    const b = build({ rules: [rule()], prefs: { time: '21:30', leadDays: 3 } })[0];
    expect(stamp(b.fireAt)).toBe('2026-12-07 21:30');
    expect(b.id).toBe(a.id);
  });

  it('avisa conta, cartão e fatura, mas não receita', () => {
    const items = build({
      rules: [
        rule(),
        rule({ id: 'r2', description: 'Netflix', card_id: 'card1', card_name: 'PiBank', card_archived: 0, card_closing_day: 5 }),
        rule({ id: 'r3', description: 'Salário', type: 'income' }),
      ],
      invoices: [invoice()],
    });
    const titles = items.map((i) => i.title);
    expect(titles).toContain('Conta de Luz vence amanhã');
    expect(titles).toContain('Netflix vence amanhã');
    expect(titles).toContain('Fatura PiBank vence amanhã');
    expect(titles.join()).not.toContain('Salário');
  });

  it('regra pausada, encerrada ou de cartão arquivado e fatura de cartão arquivado não avisam', () => {
    expect(
      build({
        rules: [
          rule({ is_active: 0 }),
          rule({ id: 'r2', end_date: '2026-11-30' }),
          rule({ id: 'r3', card_id: 'card1', card_archived: 1 }),
        ],
        invoices: [invoice({ card_archived: 1 })],
      })
    ).toEqual([]);
  });

  it('não agenda horário que já passou', () => {
    const rules = [rule({ end_date: '2026-12-10' })];
    expect(build({ rules, now: new Date(2026, 11, 9, 8, 59) })).toHaveLength(1);
    expect(build({ rules, now: new Date(2026, 11, 9, 9, 0) })).toHaveLength(0);
  });

  it('fatura vencida não gera aviso atrasado', () => {
    expect(build({ invoices: [invoice({ due_date: '2026-11-20', overdue: true })] })).toEqual([]);
  });

  it('o aviso do dia continua valendo depois que a ocorrência foi lançada', () => {
    const items = build({
      now: new Date(2026, 11, 10, 7, 0),
      rules: [rule({ last_occurrence_date: '2026-12-10' })],
      prefs: { leadDays: 0 },
    });
    expect(stamp(items[0].fireAt)).toBe('2026-12-10 09:00');
  });

  it('conta que vence amanhã com horário daqui a 2 minutos', () => {
    const items = build({
      now: new Date(2026, 11, 2, 19, 0),
      rules: [rule({ day_of_month: 3, start_date: '2026-12-03', last_occurrence_date: '2026-12-03' })],
      prefs: { time: '19:02' },
    });
    expect(stamp(items[0].fireAt)).toBe('2026-12-02 19:02');
  });

  it('agenda só os próximos 60 dias, contados pelo dia do aviso', () => {
    // 02/12/2026 + 60 dias = 31/01/2027
    const items = build({
      invoices: [
        invoice({ card_id: 'dentro', due_date: '2027-02-01' }),
        invoice({ card_id: 'fora', due_date: '2027-02-02' }),
      ],
    });
    expect(items).toHaveLength(1);
    expect(stamp(items[0].fireAt)).toBe('2027-01-31 09:00');
  });

  it('no máximo 50 avisos, os mais próximos primeiro', () => {
    const rules = Array.from({ length: 10 }, (_, i) =>
      rule({ id: `w${i}`, frequency: 'weekly', day_of_month: null, weekday: i % 7, start_date: '2026-01-01' })
    );
    const items = build({ rules });
    expect(items).toHaveLength(REMINDER_MAX_ITEMS);
    const times = items.map((i) => i.fireAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(items.map((i) => i.id)).size).toBe(REMINDER_MAX_ITEMS);
    expect(stamp(items[0].fireAt)).toBe('2026-12-02 09:00');
  });

  it('vira o mês e o ano', () => {
    const items = build({
      now: new Date(2026, 11, 28, 8, 0),
      rules: [rule({ day_of_month: 1, start_date: '2026-01-01' })],
      prefs: { leadDays: 3 },
    });
    // 28/12 + 60 dias = 26/02: o aviso de 1º de março ainda entra na janela
    expect(items.map((i) => stamp(i.fireAt))).toEqual([
      '2026-12-29 09:00',
      '2027-01-29 09:00',
      '2027-02-26 09:00',
    ]);
    expect(items[0].id).toBe('guardo-bill:rule_r1_2027-01-01');
  });

  it('dia 31 usa o último dia do mês curto', () => {
    const items = build({
      now: new Date(2027, 1, 1, 8, 0),
      rules: [rule({ day_of_month: 31, start_date: '2026-01-31', end_date: '2027-02-28' })],
    });
    expect(stamp(items[0].fireAt)).toBe('2027-02-27 09:00');
  });

  it('sem "Mostrar valores", nenhum texto tem o valor', () => {
    const items = build({
      rules: [rule(), rule({ id: 'r2', card_id: 'card1', card_name: 'PiBank', card_archived: 0 })],
      invoices: [invoice()],
    });
    for (const i of items) {
      expect(`${i.title} ${i.body}`).not.toMatch(/R\$|120|450/);
    }
    expect(items.find((i) => i.data.invoice)!.body).toBe('Toque para ver a fatura de dez/2026.');
  });

  it('com "Mostrar valores", o texto traz o valor em reais', () => {
    const items = build({
      rules: [rule(), rule({ id: 'r2', card_id: 'card1', card_name: 'PiBank', card_archived: 0 })],
      invoices: [invoice()],
      prefs: { showAmounts: true },
    });
    const bodies = items.map((i) => i.body.replace(/ /g, ' '));
    expect(bodies).toContain('Valor: R$ 120,00.');
    expect(bodies).toContain('Valor: R$ 120,00 no cartão PiBank.');
    expect(bodies).toContain('Valor a pagar: R$ 450,50.');
  });
});

describe('toque no aviso', () => {
  it('só aviso de fatura leva à tela da fatura', () => {
    const items = build({ rules: [rule()], invoices: [invoice()] });
    const bill = items.find((i) => i.data.invoice)!;
    expect(getReminderInvoiceTarget(bill.data)).toEqual({ cardId: 'card1', invoiceMonth: '2026-12' });
    expect(getReminderInvoiceTarget(items.find((i) => !i.data.invoice)!.data)).toBeNull();
    expect(getReminderInvoiceTarget({ invoice: { cardId: 'x', invoiceMonth: '2026-12' } })).toBeNull();
    expect(getReminderInvoiceTarget(undefined)).toBeNull();
  });
});
