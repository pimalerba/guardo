import { escapeHtml, generateReportHtml, PdfReportInput } from '../exportPdf';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createHash } = require('crypto');
const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

describe('Geração de Relatório PDF/HTML (exportPdf)', () => {
  describe('escapeHtml', () => {
    it('escapa caracteres especiais de HTML corretamente', () => {
      expect(escapeHtml('A & B')).toBe('A &amp; B');
      expect(escapeHtml('<script>alert("xss")</script>')).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
      );
      expect(escapeHtml("João's")).toBe('João&#039;s');
    });

    it('trata valores nulos ou vazios', () => {
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml(undefined)).toBe('');
      expect(escapeHtml('')).toBe('');
    });
  });

  describe('generateReportHtml', () => {
    it('gera documento HTML completo para impressão com valores formatados e escape', () => {
      const input: PdfReportInput = {
        title: 'Relatório Mensal',
        periodLabel: 'Outubro de 2026',
        generatedAtFormatted: '27/10/2026 17:30',
        summary: {
          month: '2026-10',
          monthLabel: 'Outubro de 2026',
          totalIncomeCents: 500000,
          totalExpenseCents: 300000,
          netBalanceCents: 200000,
          categories: [
            {
              name: '<Mercado & Padaria>',
              type: 'expense',
              totalCents: 120000,
              percentage: 40,
            },
          ],
          budgets: [
            {
              categoryName: 'Alimentação',
              limitCents: 150000,
              spentCents: 120000,
              percentage: 80,
              status: 'warning',
            },
          ],
          goals: [
            {
              name: 'Reserva "Emergência"',
              targetCents: 1000000,
              currentCents: 500000,
              percentage: 50,
            },
          ],
        },
        transactions: [
          {
            date: '2026-10-15',
            type: 'expense',
            category_name: 'Alimentação',
            description: 'Compras no Carrefour "Online"',
            amount_cents: 120000,
          },
        ],
      };

      const html = generateReportHtml(input);

      // Metadados e título
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('Guardô');
      expect(html).toContain('Relatório Mensal — Outubro de 2026');
      expect(html).toContain('27/10/2026 17:30');

      // Escaping aplicado nos nomes das categorias e metas
      expect(html).toContain('&lt;Mercado &amp; Padaria&gt;');
      expect(html).toContain('Reserva &quot;Emergência&quot;');
      expect(html).toContain('Compras no Carrefour &quot;Online&quot;');

      // Não contém tags de script não escapadas
      expect(html).not.toContain('<Mercado');

      // Contém valores monetários
      expect(html).toContain('5.000,00');
      expect(html).toContain('3.000,00');
      expect(html).toContain('2.000,00');

      // Estilo para impressão (fundo branco, -webkit-print-color-adjust)
      expect(html).toContain('background-color: #FFFFFF');
      expect(html).toContain('-webkit-print-color-adjust: exact');
    });

    it('sem cartão, o documento é idêntico byte a byte ao gerado antes da etapa 6', () => {
      const input: PdfReportInput = {
        title: 'Relatório Financeiro',
        periodLabel: 'Outubro de 2026',
        generatedAtFormatted: '27/10/2026 17:30',
        summary: {
          month: '2026-10',
          monthLabel: 'Outubro de 2026',
          totalIncomeCents: 500000,
          totalExpenseCents: 300000,
          netBalanceCents: 200000,
          categories: [{ name: 'Mercado', type: 'expense', totalCents: 120000, percentage: 40 }],
          budgets: [
            {
              categoryName: 'Alimentação',
              limitCents: 150000,
              spentCents: 120000,
              percentage: 80,
              status: 'warning',
            },
          ],
          goals: [{ name: 'Reserva', targetCents: 1000000, currentCents: 500000, percentage: 50 }],
        },
        transactions: [
          {
            date: '2026-10-15',
            type: 'expense',
            category_name: 'Alimentação',
            description: 'Almoço',
            amount_cents: 12000,
          },
          {
            date: '2026-10-16',
            type: 'income',
            category_name: 'Salário',
            description: null,
            amount_cents: 500000,
          },
        ],
      };

      // Os resumos foram calculados com o código anterior à etapa 6 (sha256 da saída)
      expect(sha256(generateReportHtml(input))).toBe(
        '1d27df24941b81dce6bf793f62987eb2c95ede6752d9a1bbbcd30aa85d0778bc'
      );
      expect(sha256(generateReportHtml({ ...input, transactions: [] }))).toBe(
        '109b7407a6fc93cf2a8f387387735e3a3e3958e64f9e59e9685ed624bd1c0c7f'
      );
    });

    it('com campos de cartão zerados, a saída continua igual à de sem cartão', () => {
      const base: PdfReportInput = {
        title: 'Relatório Financeiro',
        periodLabel: 'Outubro de 2026',
        generatedAtFormatted: '27/10/2026 17:30',
        summary: {
          month: '2026-10',
          monthLabel: 'Outubro de 2026',
          totalIncomeCents: 1000,
          totalExpenseCents: 500,
          netBalanceCents: 500,
          categories: [],
          budgets: [],
          goals: [],
        },
        transactions: [],
      };
      const withZeros: PdfReportInput = {
        ...base,
        summary: { ...base.summary, cardExpenseCents: 0, cardPaymentsCents: 0, cardPayments: [], cards: [] },
      };
      expect(generateReportHtml(withZeros)).toBe(generateReportHtml(base));
    });
  });
});
