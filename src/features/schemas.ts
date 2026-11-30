import { z } from 'zod';
import { isDuplicateCardName } from '@/utils/cards';

export const transactionFormSchema = z.object({
  type: z.enum(['income', 'expense'], {
    required_error: 'Selecione o tipo de transação.',
  }),
  amount_cents: z
    .number({
      required_error: 'Informe o valor.',
    })
    .int('O valor deve ser inteiro.')
    .positive('O valor deve ser maior que R$ 0,00.'),
  category_id: z
    .string({
      required_error: 'Escolha uma categoria.',
    })
    .min(1, 'Escolha uma categoria.'),
  date: z
    .string({
      required_error: 'Informe a data.',
    })
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD (ex.: 2026-10-26).'),
  description: z
    .string()
    .max(80, 'A descrição pode ter no máximo 80 caracteres.')
    .optional(),
  /** Cartão da compra; vazio (null) significa que a despesa sai direto da conta. */
  card_id: z.string().nullable().optional(),
});

export type TransactionFormData = z.infer<typeof transactionFormSchema>;

export const categoryFormSchema = z.object({
  name: z
    .string({
      required_error: 'Informe o nome da categoria.',
    })
    .trim()
    .min(2, 'O nome deve ter pelo menos 2 caracteres.')
    .max(30, 'O nome pode ter no máximo 30 caracteres.'),
  type: z.enum(['income', 'expense'], {
    required_error: 'Escolha o tipo da categoria.',
  }),
  icon: z.string().min(1, 'Escolha um ícone.'),
  color: z.string().min(4, 'Escolha uma cor.'),
});

export type CategoryFormData = z.infer<typeof categoryFormSchema>;

export const budgetFormSchema = z.object({
  category_id: z.string().min(1, 'Selecione uma categoria de despesa.'),
  limit_cents: z
    .number()
    .int()
    .positive('Informe um limite maior que R$ 0,00.'),
});

export type BudgetFormData = z.infer<typeof budgetFormSchema>;

export const goalFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe um nome com pelo menos 2 caracteres.')
    .max(40, 'O nome pode ter no máximo 40 caracteres.'),
  icon: z.string().min(1, 'Escolha um ícone.'),
  target_cents: z
    .number()
    .int()
    .positive('A meta deve ter valor maior que R$ 0,00.'),
  deadline: z
    .string()
    .optional()
    .refine(
      (val) => !val || val.trim() === '' || /^\d{4}-\d{2}-\d{2}$/.test(val.trim()),
      'Data limite inválida. Use AAAA-MM-DD.'
    ),
});

export type GoalFormData = z.infer<typeof goalFormSchema>;

export const contributionFormSchema = z.object({
  mode: z.enum(['deposit', 'withdraw']),
  amount_cents: z
    .number()
    .int()
    .positive('Informe um valor maior que R$ 0,00.'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD.'),
});

export type ContributionFormData = z.infer<typeof contributionFormSchema>;

export const recurringRuleFormSchema = z.object({
  type: z.enum(['income', 'expense']),
  amount_cents: z
    .number({ required_error: 'Informe o valor.' })
    .int('O valor deve ser inteiro.')
    .positive('Informe um valor maior que R$ 0,00.'),
  category_id: z.string().min(1, 'Escolha uma categoria.'),
  description: z
    .string()
    .max(80, 'A descrição pode ter no máximo 80 caracteres.')
    .optional(),
  frequency: z.enum(['weekly', 'monthly', 'yearly']),
  day_of_month: z.number().int().min(1).max(31).nullable().optional(),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  start_date: z
    .string({ required_error: 'Informe a data de início.' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD.'),
  end_date: z
    .string()
    .optional()
    .refine(
      (val) => !val || val.trim() === '' || /^\d{4}-\d{2}-\d{2}$/.test(val.trim()),
      'Data de término inválida. Use AAAA-MM-DD.'
    ),
  is_active: z.number().int().min(0).max(1).default(1),
  /** Cartão da regra (só despesa); nulo é a conta. */
  card_id: z.string().nullable().optional(),
});

export type RecurringRuleFormData = z.infer<typeof recurringRuleFormSchema>;

const cardDaySchema = (requiredMessage: string, label: string) =>
  z
    .number({
      required_error: requiredMessage,
      invalid_type_error: requiredMessage,
    })
    .int(`${label} deve ser um número inteiro.`)
    .min(1, `${label} deve estar entre 1 e 31.`)
    .max(31, `${label} deve estar entre 1 e 31.`);

/**
 * Esquema do formulário de cartão. `takenNames` são os nomes dos outros cartões
 * ativos, usados para impedir nomes repetidos (sem diferenciar acentos e maiúsculas).
 */
export function createCardFormSchema(takenNames: string[] = []) {
  return z.object({
    name: z
      .string({ required_error: 'Informe o nome do cartão.' })
      .trim()
      .min(1, 'Informe o nome do cartão.')
      .max(30, 'O nome pode ter no máximo 30 caracteres.')
      .refine((value) => !isDuplicateCardName(value, takenNames), {
        message: 'Você já tem um cartão ativo com esse nome.',
      }),
    limit_cents: z
      .number({
        required_error: 'Informe o limite do cartão.',
        invalid_type_error: 'Informe o limite do cartão.',
      })
      .int('O limite deve ter no máximo 2 casas decimais.')
      .positive('O limite deve ser maior que R$ 0,00.'),
    closing_day: cardDaySchema(
      'Informe o dia de fechamento.',
      'O dia de fechamento'
    ),
    due_day: cardDaySchema('Informe o dia de vencimento.', 'O dia de vencimento'),
  });
}

/** Formulário de pagamento de fatura; o valor não pode passar do saldo a pagar. */
export function createCardPaymentFormSchema(toPayCents: number) {
  return z.object({
    amount_cents: z
      .number({
        required_error: 'Informe o valor do pagamento.',
        invalid_type_error: 'Informe o valor do pagamento.',
      })
      .int('O valor deve ter no máximo 2 casas decimais.')
      .positive('O valor deve ser maior que R$ 0,00.')
      .refine((value) => value <= toPayCents, {
        message: 'O valor é maior que o saldo a pagar da fatura.',
      }),
    paid_date: z
      .string({ required_error: 'Informe a data do pagamento.' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD.'),
  });
}

export type CardPaymentFormData = z.infer<
  ReturnType<typeof createCardPaymentFormSchema>
>;

export const cardFormSchema = createCardFormSchema();

export type CardFormData = z.infer<typeof cardFormSchema>;
