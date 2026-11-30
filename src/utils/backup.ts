import { z } from 'zod';
import { GuardoBackupPayload } from '@/types';

export const CURRENT_BACKUP_VERSION = 3;
export const SUPPORTED_BACKUP_VERSIONS = [1, 2, 3] as const;
export const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Valida o tamanho do arquivo antes de ler seu conteúdo na memória do JavaScript,
 * prevenindo estouro de memória (OOM crash) caso o usuário selecione um arquivo gigante.
 */
export function validateBackupFileSize(bytes: number): {
  valid: boolean;
  error?: string;
} {
  if (bytes > MAX_BACKUP_FILE_BYTES) {
    const mbLimit = MAX_BACKUP_FILE_BYTES / (1024 * 1024);
    const fileMb = (bytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `O arquivo selecionado (${fileMb} MB) excede o limite máximo permitido de ${mbLimit} MB.`,
    };
  }
  return { valid: true };
}

const categorySchema = z.object({
  id: z.string().min(1, 'ID de categoria obrigatório'),
  name: z.string().min(1, 'Nome de categoria obrigatório'),
  icon: z.string().min(1, 'Ícone obrigatório'),
  color: z.string().min(1, 'Cor obrigatória'),
  type: z.enum(['income', 'expense']),
  is_default: z.number().int().min(0).max(1),
  created_at: z.string().min(1),
});

const transactionSchema = z.object({
  id: z.string().min(1, 'ID de transação obrigatório'),
  category_id: z.string().min(1, 'Categoria obrigatória'),
  type: z.enum(['income', 'expense']),
  amount_cents: z.number().int().positive('O valor deve ser positivo'),
  description: z.string().nullable().optional().transform((v) => v ?? null),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (use AAAA-MM-DD)'),
  created_at: z.string().min(1),
  recurring_rule_id: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  occurrence_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de ocorrência inválida')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  // Cartão e parcelas (versão 3). Nas versões 1 e 2 ficam nulos.
  card_id: z
    .string()
    .min(1, 'Cartão da transação inválido')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  installment_group_id: z
    .string()
    .min(1, 'Grupo de parcelas inválido')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  installment_no: z
    .number({ invalid_type_error: 'O número da parcela deve ser um inteiro positivo' })
    .int('O número da parcela deve ser um inteiro positivo')
    .positive('O número da parcela deve ser um inteiro positivo')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  installment_total: z
    .number({ invalid_type_error: 'O total de parcelas deve ser um inteiro positivo' })
    .int('O total de parcelas deve ser um inteiro positivo')
    .positive('O total de parcelas deve ser um inteiro positivo')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});

const creditCardSchema = z.object({
  id: z.string().min(1, 'ID de cartão obrigatório'),
  name: z.string().min(1, 'Nome do cartão obrigatório'),
  limit_cents: z
    .number({ invalid_type_error: 'O limite do cartão deve ser um número inteiro de centavos' })
    .int('O limite do cartão deve ser um número inteiro de centavos')
    .positive('O limite do cartão deve ser maior que zero'),
  closing_day: z
    .number({ invalid_type_error: 'O dia de fechamento deve estar entre 1 e 31' })
    .int('O dia de fechamento deve estar entre 1 e 31')
    .min(1, 'O dia de fechamento deve estar entre 1 e 31')
    .max(31, 'O dia de fechamento deve estar entre 1 e 31'),
  due_day: z
    .number({ invalid_type_error: 'O dia de vencimento deve estar entre 1 e 31' })
    .int('O dia de vencimento deve estar entre 1 e 31')
    .min(1, 'O dia de vencimento deve estar entre 1 e 31')
    .max(31, 'O dia de vencimento deve estar entre 1 e 31'),
  archived: z.number().int().min(0).max(1),
  created_at: z.string().min(1),
});

const cardPaymentSchema = z.object({
  id: z.string().min(1, 'ID de pagamento de fatura obrigatório'),
  card_id: z.string().min(1, 'Cartão do pagamento obrigatório'),
  invoice_month: z.string().regex(/^\d{4}-\d{2}$/, 'Mês da fatura inválido (use AAAA-MM)'),
  amount_cents: z
    .number({ invalid_type_error: 'O valor do pagamento deve ser um número inteiro de centavos' })
    .int('O valor do pagamento deve ser um número inteiro de centavos')
    .positive('O valor do pagamento deve ser maior que zero'),
  paid_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data do pagamento inválida (use AAAA-MM-DD)'),
  created_at: z.string().min(1),
});

const budgetSchema = z.object({
  id: z.string().min(1, 'ID de orçamento obrigatório'),
  category_id: z.string().min(1, 'Categoria do orçamento obrigatória'),
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Mês inválido (use AAAA-MM)'),
  limit_cents: z.number().int().positive('O limite deve ser positivo'),
});

const goalSchema = z.object({
  id: z.string().min(1, 'ID de meta obrigatório'),
  name: z.string().min(1, 'Nome da meta obrigatório'),
  icon: z.string().min(1, 'Ícone da meta obrigatório'),
  target_cents: z.number().int().positive('O valor alvo deve ser positivo'),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data limite inválida')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  created_at: z.string().min(1),
});

const goalContributionSchema = z.object({
  id: z.string().min(1, 'ID de movimentação obrigatório'),
  goal_id: z.string().min(1, 'Meta obrigatória'),
  amount_cents: z
    .number()
    .int()
    .refine((v) => v !== 0, 'O valor deve ser diferente de zero'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de movimentação inválida'),
  created_at: z.string().min(1),
});

const recurringRuleSchema = z.object({
  id: z.string().min(1, 'ID de regra obrigatório'),
  category_id: z.string().min(1, 'Categoria da regra obrigatória'),
  type: z.enum(['income', 'expense']),
  amount_cents: z.number().int().positive('O valor deve ser positivo'),
  description: z.string().nullable().optional().transform((v) => v ?? null),
  frequency: z.enum(['weekly', 'monthly', 'yearly']),
  day_of_month: z
    .number()
    .int()
    .min(1)
    .max(31)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  weekday: z
    .number()
    .int()
    .min(0)
    .max(6)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de início inválida'),
  end_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de término inválida')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  is_active: z.number().int().min(0).max(1),
  created_at: z.string().min(1),
  // Opcional na versão 3 (ausente vira nulo): cartão em que as ocorrências são lançadas.
  card_id: z
    .string()
    .min(1, 'Cartão da regra inválido')
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});

/** Nomes aceitos no campo `app` (comparados sem acento e sem diferenciar maiúsculas). */
const ACCEPTED_BACKUP_APP_NAMES = ['guardo', 'cofrim', 'clayfin'];

function normalizeAppName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

export const guardoBackupSchema = z.object({
  // Aceita "Guardô" e os nomes antigos ("Cofrim", "Clayfin"); normaliza para "Guardô".
  app: z
    .string({
      errorMap: () => ({
        message: 'O arquivo não pertence ao aplicativo Guardô.',
      }),
    })
    .refine((v) => ACCEPTED_BACKUP_APP_NAMES.includes(normalizeAppName(v)), {
      message: 'O arquivo não pertence ao aplicativo Guardô.',
    })
    .transform(() => 'Guardô' as const),
  version: z.number().int(),
  exported_at: z.string().min(1, 'Data de exportação obrigatória'),
  data: z.object({
    categories: z.array(categorySchema),
    transactions: z.array(transactionSchema),
    budgets: z.array(budgetSchema),
    goals: z.array(goalSchema),
    goal_contributions: z.array(goalContributionSchema),
    recurring_rules: z.array(recurringRuleSchema).optional().default([]),
    credit_cards: z.array(creditCardSchema).optional().default([]),
    card_payments: z.array(cardPaymentSchema).optional().default([]),
  }),
});

export interface BackupValidationResult {
  valid: boolean;
  payload?: GuardoBackupPayload;
  error?: string;
}

/**
 * Função pura que valida uma string ou objeto JSON do backup do Guardô,
 * conferindo versão, estrutura, duplicidade de IDs e integridade referencial.
 */
export function validateBackupPayload(rawInput: unknown): BackupValidationResult {
  let parsedJson: any;
  try {
    parsedJson =
      typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  } catch {
    return {
      valid: false,
      error: 'O arquivo selecionado não é um JSON válido.',
    };
  }

  if (typeof parsedJson !== 'object' || parsedJson === null) {
    return {
      valid: false,
      error: 'Conteúdo de backup inválido: esperado um objeto JSON.',
    };
  }

  // Validação estrita de versão do backup
  if (typeof parsedJson.version === 'number') {
    if (parsedJson.version > CURRENT_BACKUP_VERSION) {
      return {
        valid: false,
        error: `A versão deste backup (v${parsedJson.version}) é mais recente do que a versão suportada por este aplicativo (v${CURRENT_BACKUP_VERSION}). Por favor, atualize o Guardô.`,
      };
    }
    if (!SUPPORTED_BACKUP_VERSIONS.includes(parsedJson.version as any)) {
      return {
        valid: false,
        error: `Versão de backup não suportada: v${parsedJson.version}. Apenas as versões 1, 2 e 3 são aceitas.`,
      };
    }
  }

  // Na versão 3, cartões, pagamentos e os campos novos das transações são obrigatórios
  // (podem ser listas vazias ou nulos). Nas versões 1 e 2 eles não existem.
  if (parsedJson.version === 3) {
    const rawData = parsedJson.data;
    if (typeof rawData === 'object' && rawData !== null) {
      for (const key of ['credit_cards', 'card_payments'] as const) {
        if (!Array.isArray(rawData[key])) {
          return {
            valid: false,
            error: `Formato de backup inválido em "data.${key}": a versão 3 exige esta lista (pode estar vazia).`,
          };
        }
      }
      if (Array.isArray(rawData.transactions)) {
        const required = ['card_id', 'installment_group_id', 'installment_no', 'installment_total'];
        for (let i = 0; i < rawData.transactions.length; i++) {
          const rawTx = rawData.transactions[i];
          for (const key of required) {
            if (typeof rawTx !== 'object' || rawTx === null || !(key in rawTx)) {
              return {
                valid: false,
                error: `Formato de backup inválido em "data.transactions.${i}.${key}": a versão 3 exige este campo (pode ser nulo).`,
              };
            }
          }
        }
      }
    }
  }

  // Versões 1 e 2 não têm cartões: descarta qualquer campo de cartão antes de validar,
  // para que dados fora de lugar não derrubem um backup antigo.
  if (
    typeof parsedJson.version === 'number' &&
    parsedJson.version < 3 &&
    typeof parsedJson.data === 'object' &&
    parsedJson.data !== null
  ) {
    const { credit_cards: _cards, card_payments: _payments, ...restData } = parsedJson.data;
    parsedJson = {
      ...parsedJson,
      data: {
        ...restData,
        recurring_rules: Array.isArray(restData.recurring_rules)
          ? restData.recurring_rules.map((rule: any) => {
              if (typeof rule !== 'object' || rule === null) return rule;
              const { card_id: _ruleCard, ...oldRule } = rule;
              return oldRule;
            })
          : restData.recurring_rules,
        transactions: Array.isArray(restData.transactions)
          ? restData.transactions.map((tx: any) => {
              if (typeof tx !== 'object' || tx === null) return tx;
              const {
                card_id: _c,
                installment_group_id: _g,
                installment_no: _n,
                installment_total: _t,
                ...oldFields
              } = tx;
              return oldFields;
            })
          : restData.transactions,
      },
    };
  }

  const result = guardoBackupSchema.safeParse(parsedJson);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const pathStr = firstIssue?.path.join('.') || 'arquivo';
    return {
      valid: false,
      error: `Formato de backup inválido em "${pathStr}": ${firstIssue?.message || 'estrutura incompatível'}.`,
    };
  }

  // Versões 1 e 2 não têm cartões: ignora qualquer campo de cartão que venha no arquivo.
  if (result.data.version < 3) {
    result.data.data.credit_cards = [];
    result.data.data.card_payments = [];
    for (const tx of result.data.data.transactions) {
      tx.card_id = null;
      tx.installment_group_id = null;
      tx.installment_no = null;
      tx.installment_total = null;
    }
  }

  const {
    categories,
    transactions,
    budgets,
    goals,
    goal_contributions,
    recurring_rules,
    credit_cards,
    card_payments,
  } = result.data.data;

  // 1. Validação de IDs duplicados dentro de cada coleção
  const seenCatIds = new Set<string>();
  for (const cat of categories) {
    if (seenCatIds.has(cat.id)) {
      return {
        valid: false,
        error: `ID de categoria duplicado no backup: "${cat.id}".`,
      };
    }
    seenCatIds.add(cat.id);
  }

  const seenTxIds = new Set<string>();
  for (const tx of transactions) {
    if (seenTxIds.has(tx.id)) {
      return {
        valid: false,
        error: `ID de transação duplicado no backup: "${tx.id}".`,
      };
    }
    seenTxIds.add(tx.id);
  }

  const seenBudgetIds = new Set<string>();
  for (const b of budgets) {
    if (seenBudgetIds.has(b.id)) {
      return {
        valid: false,
        error: `ID de orçamento duplicado no backup: "${b.id}".`,
      };
    }
    seenBudgetIds.add(b.id);
  }

  const seenGoalIds = new Set<string>();
  for (const g of goals) {
    if (seenGoalIds.has(g.id)) {
      return {
        valid: false,
        error: `ID de meta duplicado no backup: "${g.id}".`,
      };
    }
    seenGoalIds.add(g.id);
  }

  const seenContribIds = new Set<string>();
  for (const gc of goal_contributions) {
    if (seenContribIds.has(gc.id)) {
      return {
        valid: false,
        error: `ID de movimentação de meta duplicado no backup: "${gc.id}".`,
      };
    }
    seenContribIds.add(gc.id);
  }

  const seenRuleIds = new Set<string>();
  for (const rule of recurring_rules ?? []) {
    if (seenRuleIds.has(rule.id)) {
      return {
        valid: false,
        error: `ID de regra recorrente duplicado no backup: "${rule.id}".`,
      };
    }
    seenRuleIds.add(rule.id);
  }

  // 2. Validação de integridade referencial: transações -> categorias
  for (const tx of transactions) {
    if (!seenCatIds.has(tx.category_id)) {
      return {
        valid: false,
        error: `Transação "${tx.id}" faz referência a uma categoria inexistente no backup ("${tx.category_id}").`,
      };
    }
  }

  // 3. Validação de integridade referencial: orçamentos -> categorias
  for (const b of budgets) {
    if (!seenCatIds.has(b.category_id)) {
      return {
        valid: false,
        error: `Orçamento "${b.id}" faz referência a uma categoria inexistente no backup ("${b.category_id}").`,
      };
    }
  }

  // 4. Validação de integridade referencial: aportes -> metas
  for (const gc of goal_contributions) {
    if (!seenGoalIds.has(gc.goal_id)) {
      return {
        valid: false,
        error: `Movimentação "${gc.id}" faz referência a uma meta inexistente no backup ("${gc.goal_id}").`,
      };
    }
  }

  // 5. Validação de integridade referencial: regras recorrentes -> categorias
  for (const rule of recurring_rules ?? []) {
    if (!seenCatIds.has(rule.category_id)) {
      return {
        valid: false,
        error: `Regra recorrente "${rule.id}" faz referência a uma categoria inexistente no backup ("${rule.category_id}").`,
      };
    }
  }

  // 6. Validação de integridade referencial: transações recorrentes -> regras recorrentes
  for (const tx of transactions) {
    if (tx.recurring_rule_id && !seenRuleIds.has(tx.recurring_rule_id)) {
      return {
        valid: false,
        error: `Transação "${tx.id}" faz referência a uma regra recorrente inexistente no backup ("${tx.recurring_rule_id}").`,
      };
    }
  }

  // 7. Validação de unicidade do par (category_id, month) em orçamentos
  const seenBudgetPairs = new Set<string>();
  for (const b of budgets) {
    const pairKey = `${b.category_id}_${b.month}`;
    if (seenBudgetPairs.has(pairKey)) {
      return {
        valid: false,
        error: `Existe mais de um orçamento definido para a mesma categoria ("${b.category_id}") no mês "${b.month}".`,
      };
    }
    seenBudgetPairs.add(pairKey);
  }

  // 8. Validação de unicidade do par (recurring_rule_id, occurrence_date) em transações
  const seenRecurringPairs = new Set<string>();
  for (const tx of transactions) {
    if (tx.recurring_rule_id && tx.occurrence_date) {
      const pairKey = `${tx.recurring_rule_id}_${tx.occurrence_date}`;
      if (seenRecurringPairs.has(pairKey)) {
        return {
          valid: false,
          error: `Existe mais de uma transação no backup para a mesma regra ("${tx.recurring_rule_id}") na data de ocorrência "${tx.occurrence_date}".`,
        };
      }
      seenRecurringPairs.add(pairKey);
    }
  }

  // 9. Cartões: IDs únicos
  const seenCardIds = new Set<string>();
  for (const card of credit_cards) {
    if (seenCardIds.has(card.id)) {
      return {
        valid: false,
        error: `ID de cartão duplicado no backup: "${card.id}".`,
      };
    }
    seenCardIds.add(card.id);
  }

  // 9b. Regras recorrentes no cartão: o cartão existe e só despesa tem cartão
  for (const rule of recurring_rules ?? []) {
    if (!rule.card_id) continue;
    if (!seenCardIds.has(rule.card_id)) {
      return {
        valid: false,
        error: `A regra recorrente "${rule.id}" faz referência a um cartão inexistente no backup ("${rule.card_id}").`,
      };
    }
    if (rule.type !== 'expense') {
      return {
        valid: false,
        error: `A regra recorrente "${rule.id}" é uma receita, mas tem cartão de crédito: só despesas podem ser lançadas no cartão.`,
      };
    }
  }

  // 10. Pagamentos de fatura: IDs únicos e cartão existente
  const seenPaymentIds = new Set<string>();
  for (const p of card_payments) {
    if (seenPaymentIds.has(p.id)) {
      return {
        valid: false,
        error: `ID de pagamento de fatura duplicado no backup: "${p.id}".`,
      };
    }
    seenPaymentIds.add(p.id);
    if (!seenCardIds.has(p.card_id)) {
      return {
        valid: false,
        error: `O pagamento de fatura "${p.id}" faz referência a um cartão inexistente no backup ("${p.card_id}").`,
      };
    }
  }

  // 11. Transações no cartão e parcelas
  const groupInfo = new Map<string, { cardId: string | null; numbers: Set<number> }>();
  for (const tx of transactions) {
    if (tx.card_id && !seenCardIds.has(tx.card_id)) {
      return {
        valid: false,
        error: `Transação "${tx.id}" faz referência a um cartão inexistente no backup ("${tx.card_id}").`,
      };
    }

    const hasAnyInstallmentField =
      tx.installment_group_id !== null || tx.installment_no !== null || tx.installment_total !== null;
    if (!hasAnyInstallmentField) continue;

    if (
      tx.installment_group_id === null ||
      tx.installment_no === null ||
      tx.installment_total === null
    ) {
      return {
        valid: false,
        error: `Transação "${tx.id}" tem dados de parcela incompletos: informe o grupo, o número e o total da parcela.`,
      };
    }
    if (!tx.card_id) {
      return {
        valid: false,
        error: `Transação "${tx.id}" é uma parcela, mas não tem cartão de crédito.`,
      };
    }
    if (tx.recurring_rule_id) {
      return {
        valid: false,
        error: `Transação "${tx.id}" é uma parcela e também de uma regra recorrente: compras recorrentes não podem ser parceladas.`,
      };
    }
    if (tx.installment_no > tx.installment_total) {
      return {
        valid: false,
        error: `Transação "${tx.id}" tem número de parcela (${tx.installment_no}) maior que o total de parcelas (${tx.installment_total}).`,
      };
    }

    const info = groupInfo.get(tx.installment_group_id);
    if (!info) {
      groupInfo.set(tx.installment_group_id, {
        cardId: tx.card_id,
        numbers: new Set([tx.installment_no]),
      });
    } else {
      if (info.cardId !== tx.card_id) {
        return {
          valid: false,
          error: `As parcelas do grupo "${tx.installment_group_id}" pertencem a cartões diferentes.`,
        };
      }
      if (info.numbers.has(tx.installment_no)) {
        return {
          valid: false,
          error: `O grupo de parcelas "${tx.installment_group_id}" tem duas parcelas com o número ${tx.installment_no}.`,
        };
      }
      info.numbers.add(tx.installment_no);
    }
  }

  return {
    valid: true,
    payload: result.data as GuardoBackupPayload,
  };
}
