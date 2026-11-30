/* eslint-disable @typescript-eslint/no-require-imports */
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { migration002Recurring } from '@/db/migrations/002_recurring';
import { migration003CreditCards } from '@/db/migrations/003_credit_cards';
import { migration004RecurringCards } from '@/db/migrations/004_recurring_cards';

const { DatabaseSync } = require('node:sqlite');

jest.mock('expo-crypto', () => ({ randomUUID: () => 'export-uuid' }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

let mockDb: SQLite.SQLiteDatabase;
jest.mock('@/db', () => ({
  getDatabase: async () => mockDb,
  runInTransaction: async (db: any, task: (txn: any) => Promise<any>) =>
    db.withTransactionAsync(() => task(db)),
}));

const { ExportRepository } = require('../ExportRepository');
const { ReportRepository } = require('../ReportRepository');
const { buildTransactionsCsv, buildMonthlyReportCsv } = require('@/utils/exportCsv');
const { generateReportHtml } = require('@/utils/exportPdf');
const {
  CASHFLOW_CHART_CARD_NOTE,
  CASHFLOW_CHART_PAYMENT_NOTE,
} = require('@/utils/reportTexts');

function createSqliteAdapter(): SQLite.SQLiteDatabase {
  const syncDb = new DatabaseSync(':memory:');
  syncDb.exec('PRAGMA foreign_keys = ON;');
  syncDb.exec(migration001Initial.upSql);
  syncDb.exec(migration002Recurring.upSql);
  syncDb.exec(migration003CreditCards.upSql);
  syncDb.exec(migration004RecurringCards.upSql);

  const adapter = {
    async execAsync(sql: string): Promise<void> {
      syncDb.exec(sql);
    },
    async runAsync(sql: string, params: any[] = []): Promise<any> {
      const result = syncDb.prepare(sql).run(...params);
      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    async getFirstAsync<T>(sql: string, params: any[] = []): Promise<T | null> {
      return (syncDb.prepare(sql).get(...params) as T) ?? null;
    },
    async getAllAsync<T>(sql: string, params: any[] = []): Promise<T[]> {
      return syncDb.prepare(sql).all(...params) as T[];
    },
    async withTransactionAsync<T>(task: () => Promise<T>): Promise<T> {
      syncDb.exec('BEGIN IMMEDIATE;');
      try {
        const res = await task();
        syncDb.exec('COMMIT;');
        return res;
      } catch (err) {
        syncDb.exec('ROLLBACK;');
        throw err;
      }
    },
  };
  return adapter as unknown as SQLite.SQLiteDatabase;
}

const TODAY = '2026-10-21';
const CORRUPTED = /Ã|Â|�/;

/**
 * Mês de outubro com todos os tipos de lançamento: receita, despesa da conta,
 * compra à vista no cartão, parcela 1/3 e (opcionalmente) um pagamento de fatura.
 * A fatura de outubro (fecha dia 25) soma 300,00 + 200,00 = 500,00.
 */
async function seedAllKinds(options: { withPayment: boolean }) {
  await mockDb.execAsync(`
    INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
      ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
      ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z');

    INSERT INTO credit_cards (id, name, limit_cents, closing_day, due_day, archived, created_at)
    VALUES ('card-1', 'PiBank', 100000, 25, 5, 0, '2026-01-01T00:00:00Z');

    INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at)
    VALUES
      ('t-in', 'cat-in', 'income', 500000, 'Salário de outubro', '2026-10-01', '2026-10-01T09:00:00Z'),
      ('t-conta', 'cat-food', 'expense', 20000, 'Mercado, "grande"; semana', '2026-10-05', '2026-10-05T09:00:00Z');

    INSERT INTO transactions (
      id, category_id, type, amount_cents, description, date, created_at, card_id
    ) VALUES (
      't-cartao', 'cat-food', 'expense', 30000, 'Notebook à vista', '2026-10-10', '2026-10-10T09:00:00Z', 'card-1'
    );

    INSERT INTO transactions (
      id, category_id, type, amount_cents, description, date, created_at,
      card_id, installment_group_id, installment_no, installment_total
    ) VALUES
      ('t-p1', 'cat-food', 'expense', 20000, 'Geladeira', '2026-10-20', '2026-10-20T09:00:00Z', 'card-1', 'g1', 1, 3),
      ('t-p2', 'cat-food', 'expense', 20000, 'Geladeira', '2026-11-20', '2026-10-20T09:00:00Z', 'card-1', 'g1', 2, 3),
      ('t-p3', 'cat-food', 'expense', 20000, 'Geladeira', '2026-12-20', '2026-10-20T09:00:00Z', 'card-1', 'g1', 3, 3);
  `);

  if (options.withPayment) {
    await mockDb.execAsync(`
      INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
      VALUES ('pay-1', 'card-1', '2026-10', 15000, '2026-10-15', '2026-10-15T12:00:00Z');
    `);
  }
}

describe('Exportação com cartão, parcelas e pagamentos de fatura', () => {
  beforeEach(() => {
    mockDb = createSqliteAdapter();
  });

  describe('CSV de transações', () => {
    const rowsFor = () =>
      ExportRepository.getTransactionsForExport(
        { periodType: 'specific_month', specificMonth: '2026-10' },
        mockDb
      );

    it('mantém as colunas antigas na mesma ordem e põe Cartão e Parcela no fim', async () => {
      await seedAllKinds({ withPayment: true });
      const csv = buildTransactionsCsv(await rowsFor());
      const [header] = csv.replace('﻿', '').split('\r\n');
      expect(header).toBe('"Data";"Tipo";"Categoria";"Descrição";"Valor (R$)";"Cartão";"Parcela"');
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      expect(csv.endsWith('\r\n')).toBe(true);
    });

    it('gera cada tipo de linha com os valores, o cartão e a parcela certos', async () => {
      await seedAllKinds({ withPayment: true });
      const csv = buildTransactionsCsv(await rowsFor());
      const lines = csv.replace('﻿', '').trim().split('\r\n');

      // Ordem da lista do app: data decrescente (parcela 20/10, pagamento 15/10, cartão 10/10, ...)
      expect(lines.slice(1)).toEqual([
        '"20/10/2026";"Despesa";"Alimentação";"Geladeira";"200,00";"PiBank";"1 de 3"',
        '"15/10/2026";"Pagamento de fatura";"";"Fatura de out/2026";"150,00";"PiBank";""',
        '"10/10/2026";"Despesa";"Alimentação";"Notebook à vista";"300,00";"PiBank";""',
        '"05/10/2026";"Despesa";"Alimentação";"Mercado, ""grande""; semana";"200,00";"";""',
        '"01/10/2026";"Receita";"Salário";"Salário de outubro";"5000,00";"";""',
      ]);
    });

    it('o pagamento usa a data do pagamento, não tem categoria e não é despesa', async () => {
      await seedAllKinds({ withPayment: true });
      const rows = await rowsFor();
      const payment = rows.find((r: any) => r.kind === 'card_payment');
      expect(payment).toMatchObject({
        date: '2026-10-15',
        category_name: '',
        description: 'Fatura de out/2026',
        card_name: 'PiBank',
        amount_cents: 15000,
      });
      const csv = buildTransactionsCsv(rows);
      // Só existem linhas de despesa para as compras; o pagamento tem tipo próprio
      expect(csv.match(/"Pagamento de fatura"/g)).toHaveLength(1);
      // Três despesas (conta, cartão à vista e parcela); o pagamento não é uma delas
      expect(csv.match(/;"Despesa";/g)).toHaveLength(3);
      expect(csv).not.toMatch(/Total/i);
    });

    it('com includeSign, a saída (despesa e pagamento) leva sinal negativo', async () => {
      await seedAllKinds({ withPayment: true });
      const csv = buildTransactionsCsv(await rowsFor(), { includeSign: true });
      expect(csv).toContain('"Fatura de out/2026";"-150,00";"PiBank"');
      expect(csv).toContain('"Geladeira";"-200,00";"PiBank";"1 de 3"');
      // O Excel em português converteria "1/3" em data: a planilha nunca usa a barra
      expect(csv).not.toMatch(/;"\d+\/\d+"/);
      expect(csv).toContain('"Salário de outubro";"5000,00"');
    });

    it('os pagamentos só entram com o tipo Todos e sem categoria', async () => {
      await seedAllKinds({ withPayment: true });
      const hasPayment = (rows: any[]) => rows.some((r) => r.kind === 'card_payment');
      const base = { periodType: 'specific_month', specificMonth: '2026-10' };

      expect(hasPayment(await ExportRepository.getTransactionsForExport(base, mockDb))).toBe(true);
      expect(
        hasPayment(
          await ExportRepository.getTransactionsForExport({ ...base, type: 'all' }, mockDb)
        )
      ).toBe(true);
      expect(
        hasPayment(
          await ExportRepository.getTransactionsForExport({ ...base, type: 'expense' }, mockDb)
        )
      ).toBe(false);
      expect(
        hasPayment(
          await ExportRepository.getTransactionsForExport({ ...base, type: 'income' }, mockDb)
        )
      ).toBe(false);
      expect(
        hasPayment(
          await ExportRepository.getTransactionsForExport(
            { ...base, categoryId: 'cat-food' },
            mockDb
          )
        )
      ).toBe(false);
    });

    it('o período filtra o pagamento pela data do pagamento', async () => {
      await seedAllKinds({ withPayment: true });
      const inRange = await ExportRepository.getTransactionsForExport(
        { periodType: 'custom_range', startDate: '2026-10-15', endDate: '2026-10-15' },
        mockDb
      );
      expect(inRange.map((r: any) => r.kind)).toEqual(['card_payment']);

      const november = await ExportRepository.getTransactionsForExport(
        { periodType: 'specific_month', specificMonth: '2026-11' },
        mockDb
      );
      expect(november.some((r: any) => r.kind === 'card_payment')).toBe(false);
      // A parcela 2/3 é de novembro, pela data dela
      expect(november.map((r: any) => r.installment_no)).toEqual([2]);
    });

    it('sem cartão, só as colunas novas vazias aparecem e o resto é igual', async () => {
      await mockDb.execAsync(`
        INSERT INTO categories (id, name, icon, color, type, is_default, created_at)
        VALUES ('c', 'Mercado', 'Tag', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z');
        INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at)
        VALUES ('x', 'c', 'expense', 1250, 'Padaria', '2026-10-02', '2026-10-02T08:00:00Z');
      `);
      const rows = await ExportRepository.getTransactionsForExport({ periodType: 'all' }, mockDb);
      const csv = buildTransactionsCsv(rows);
      expect(csv).toContain('"02/10/2026";"Despesa";"Mercado";"Padaria";"12,50";"";""');
      expect(csv).not.toMatch(CORRUPTED);
    });

    it('os acentos saem corretos no arquivo', async () => {
      await seedAllKinds({ withPayment: true });
      const csv = buildTransactionsCsv(await rowsFor());
      expect(csv).not.toMatch(CORRUPTED);
      for (const word of ['Alimentação', 'Descrição', 'Cartão', 'Salário', 'à vista']) {
        expect(csv).toContain(word);
      }
    });
  });

  describe('totais do relatório mensal batem com o saldo do app', () => {
    it('receitas, despesas, faturas pagas e saldo líquido iguais ao resumo do app', async () => {
      await seedAllKinds({ withPayment: true });
      const app = await ReportRepository.getMonthlySummary('2026-10');
      const { summary } = await ExportRepository.getMonthlyReportData('2026-10', mockDb, TODAY);

      expect(summary.totalIncomeCents).toBe(app.total_income_cents);
      expect(summary.totalExpenseCents).toBe(app.total_expense_cents);
      expect(summary.cardExpenseCents).toBe(app.card_expense_cents);
      expect(summary.cardPaymentsCents).toBe(app.card_payments_cents);
      expect(summary.netBalanceCents).toBe(app.balance_cents);

      // Valores à mão: 700,00 de despesas (200 conta + 300 cartão + 200 parcela 1/3)
      expect(summary.totalIncomeCents).toBe(500000);
      expect(summary.totalExpenseCents).toBe(70000);
      expect(summary.cardExpenseCents).toBe(50000);
      expect(summary.cardPaymentsCents).toBe(15000);
      expect(summary.netBalanceCents).toBe(500000 - 20000 - 15000);
    });

    it('o saldo não desconta a compra no cartão antes de a fatura ser paga e desconta depois', async () => {
      await seedAllKinds({ withPayment: false });
      const before = (await ExportRepository.getMonthlyReportData('2026-10', mockDb, TODAY)).summary;
      // Só a despesa da conta sai: 5.000,00 - 200,00
      expect(before.totalExpenseCents).toBe(70000);
      expect(before.netBalanceCents).toBe(480000);
      expect(before.cardPaymentsCents).toBe(0);

      await mockDb.runAsync(
        `INSERT INTO card_payments (id, card_id, invoice_month, amount_cents, paid_date, created_at)
         VALUES ('pay-1', 'card-1', '2026-10', 15000, '2026-10-15', '2026-10-15T12:00:00Z');`
      );
      const after = (await ExportRepository.getMonthlyReportData('2026-10', mockDb, TODAY)).summary;
      expect(after.netBalanceCents).toBe(480000 - 15000);
      // As despesas do mês não mudam: o pagamento não é despesa
      expect(after.totalExpenseCents).toBe(before.totalExpenseCents);
      expect(after.categories).toEqual(before.categories);
      expect(after.budgets).toEqual(before.budgets);
    });

    it('as categorias e a lista do mês incluem a compra no cartão, pela data da compra', async () => {
      await seedAllKinds({ withPayment: true });
      const { summary, transactions } = await ExportRepository.getMonthlyReportData(
        '2026-10',
        mockDb,
        TODAY
      );
      const food = summary.categories.find((c: any) => c.name === 'Alimentação');
      expect(food.totalCents).toBe(70000);
      // A lista traz as 4 transações do mês (sem o pagamento), com cartão e parcela
      expect(transactions).toHaveLength(4);
      const parcela = transactions.find((t: any) => t.description === 'Geladeira');
      expect(parcela).toMatchObject({ card_name: 'PiBank', installment_no: 1, installment_total: 3 });
      expect(summary.cardPayments).toEqual([
        { cardName: 'PiBank', invoiceMonth: '2026-10', paidDate: '2026-10-15', amountCents: 15000 },
      ]);
    });

    it('a seção Cartões traz a fatura do mês, o limite e o comprometido em parcelas futuras', async () => {
      await seedAllKinds({ withPayment: true });
      const { summary } = await ExportRepository.getMonthlyReportData('2026-10', mockDb, TODAY);
      expect(summary.cards).toEqual([
        {
          name: 'PiBank',
          limitCents: 100000,
          invoiceTotalCents: 50000,
          invoicePaidCents: 15000,
          invoiceToPayCents: 35000,
          committedInstallmentsCents: 40000, // parcelas de 20/11 e 20/12
        },
      ]);
    });

    it('um mês de parcelas futuras mostra a parcela pela data dela', async () => {
      await seedAllKinds({ withPayment: true });
      const { summary, transactions } = await ExportRepository.getMonthlyReportData(
        '2026-12',
        mockDb,
        TODAY
      );
      expect(summary.totalIncomeCents).toBe(0);
      expect(summary.totalExpenseCents).toBe(20000);
      expect(summary.cardExpenseCents).toBe(20000);
      expect(summary.netBalanceCents).toBe(0); // nada saiu da conta
      expect(transactions.map((t: any) => t.installment_no)).toEqual([3]);
      expect(summary.cards[0]).toMatchObject({
        invoiceTotalCents: 20000,
        invoicePaidCents: 0,
        invoiceToPayCents: 20000,
        committedInstallmentsCents: 40000,
      });

      const html = generateReportHtml({
        title: 'Relatório Financeiro',
        periodLabel: summary.monthLabel,
        generatedAtFormatted: '21/10/2026 10:00',
        summary,
        transactions,
      });
      expect(html).toContain('PiBank • 3/3');
      expect(html).not.toMatch(CORRUPTED);
    });

    it('mês sem cartão: o relatório sai como antes', async () => {
      await mockDb.execAsync(`
        INSERT INTO categories (id, name, icon, color, type, is_default, created_at) VALUES
          ('cat-in', 'Salário', 'Briefcase', '#22C55E', 'income', 1, '2026-01-01T00:00:00Z'),
          ('cat-food', 'Alimentação', 'Utensils', '#EF4444', 'expense', 1, '2026-01-01T00:00:00Z');
        INSERT INTO transactions (id, category_id, type, amount_cents, description, date, created_at) VALUES
          ('a', 'cat-in', 'income', 300000, 'Salário', '2026-10-01', '2026-10-01T09:00:00Z'),
          ('b', 'cat-food', 'expense', 50000, 'Mercado', '2026-10-05', '2026-10-05T09:00:00Z');
      `);
      const { summary, transactions } = await ExportRepository.getMonthlyReportData(
        '2026-10',
        mockDb,
        TODAY
      );
      expect(summary.netBalanceCents).toBe(250000);
      expect(summary.cards).toEqual([]);

      const html = generateReportHtml({
        title: 'Relatório Financeiro',
        periodLabel: summary.monthLabel,
        generatedAtFormatted: '21/10/2026 10:00',
        summary,
        transactions,
      });
      for (const text of [
        'Faturas pagas no mês',
        'Cartões',
        'Pagamentos de fatura',
        'só saem da conta quando a fatura é paga',
      ]) {
        expect(html).not.toContain(text);
      }
      expect(html).not.toContain('<th style="width: 110px;">Cartão</th>');

      const csv = buildMonthlyReportCsv(summary);
      expect(csv).toContain('"Receitas (R$)";"Despesas (R$)";"Saldo Líquido (R$)"');
      expect(csv).not.toContain('Faturas pagas');
      expect(csv).not.toContain('CARTÕES');
    });
  });

  describe('PDF e CSV do relatório com cartão', () => {
    it('o PDF mostra faturas pagas, explicação, cartões, pagamentos e a marca de parcela', async () => {
      await seedAllKinds({ withPayment: true });
      const { summary, transactions } = await ExportRepository.getMonthlyReportData(
        '2026-10',
        mockDb,
        TODAY
      );
      const html = generateReportHtml({
        title: 'Relatório Financeiro',
        periodLabel: summary.monthLabel,
        generatedAtFormatted: '21/10/2026 10:00',
        summary,
        transactions,
      });

      expect(html).toContain('Total de Receitas');
      expect(html).toContain('Total de Despesas');
      expect(html).toContain('Faturas pagas no mês');
      expect(html).toContain('Saldo do Período');
      expect(html).toContain('só saem da conta quando a fatura é paga');
      expect(html).toContain('<span>Cartões</span>');
      expect(html).toContain('Pagamentos de fatura (1)');
      expect(html).toContain('PiBank • 1/3');
      expect(html).toContain('4.650,00'); // saldo líquido
      expect(html).toContain('150,00'); // fatura paga
      expect(html).not.toMatch(CORRUPTED);
      // O pagamento não é uma linha de transação
      expect(html).toContain('Transações do Período (4)');
    });

    it('o CSV do relatório traz a coluna de faturas pagas e as seções de cartão', async () => {
      await seedAllKinds({ withPayment: true });
      const { summary } = await ExportRepository.getMonthlyReportData('2026-10', mockDb, TODAY);
      const csv = buildMonthlyReportCsv(summary);

      expect(csv).toContain(
        '"Receitas (R$)";"Despesas (R$)";"Faturas pagas no mês (R$)";"Saldo Líquido (R$)"'
      );
      expect(csv).toContain('"5000,00";"700,00";"150,00";"4650,00"');
      expect(csv).toContain('PAGAMENTOS DE FATURA');
      expect(csv).toContain('"15/10/2026";"PiBank";"out/2026";"150,00"');
      expect(csv).toContain('CARTÕES');
      expect(csv).toContain('"PiBank";"500,00";"150,00";"350,00";"1000,00";"400,00"');
      expect(csv).not.toMatch(CORRUPTED);
    });
  });

  describe('gráfico de 6 meses', () => {
    it('os textos novos explicam o que entra e o que não entra no gráfico', () => {
      expect(CASHFLOW_CHART_PAYMENT_NOTE).toBe(
        'Pagamento de fatura não é gasto e não entra neste gráfico.'
      );
      expect(CASHFLOW_CHART_CARD_NOTE).toContain('compras no cartão');
      expect(CASHFLOW_CHART_CARD_NOTE).toContain('parcelas');
      expect(`${CASHFLOW_CHART_CARD_NOTE}${CASHFLOW_CHART_PAYMENT_NOTE}`).not.toMatch(CORRUPTED);
    });

    it('as despesas do gráfico seguem a data da compra (parcelas no mês de cada uma) e sem pagamentos', async () => {
      await seedAllKinds({ withPayment: true });
      const cashflow = await ReportRepository.getLastSixMonthsCashflow('2026-12');
      const byMonth = Object.fromEntries(cashflow.map((p: any) => [p.month, p.expense_cents]));
      expect(byMonth['2026-10']).toBe(70000); // sem os 150,00 pagos
      expect(byMonth['2026-11']).toBe(20000); // parcela 2/3
      expect(byMonth['2026-12']).toBe(20000); // parcela 3/3
    });
  });
});
