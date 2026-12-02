export type TransactionType = 'income' | 'expense';
export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly';

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: TransactionType;
  is_default: number; // 0 ou 1
  created_at: string;
}

export interface Transaction {
  id: string;
  category_id: string;
  type: TransactionType;
  amount_cents: number;
  description: string | null;
  date: string; // ISO yyyy-MM-dd
  created_at: string;
  recurring_rule_id?: string | null;
  occurrence_date?: string | null;
  /** Cartão de crédito da compra; nulo para lançamentos na conta. */
  card_id?: string | null;
  /** Identificador comum a todas as parcelas de uma mesma compra. */
  installment_group_id?: string | null;
  installment_no?: number | null;
  installment_total?: number | null;
}

export interface CreditCard {
  id: string;
  name: string;
  limit_cents: number;
  closing_day: number; // 1-31
  due_day: number; // 1-31
  archived: number; // 0 ou 1
  created_at: string;
}

export interface CardPayment {
  id: string;
  card_id: string;
  invoice_month: string; // yyyy-MM (mês de referência da fatura)
  amount_cents: number;
  paid_date: string; // yyyy-MM-dd
  created_at: string;
}

/** Pagamento de fatura com o nome do cartão, para a lista de Transações. */
export interface CardPaymentWithCard extends CardPayment {
  card_name: string;
}

export type CardInvoiceStatus = 'empty' | 'open' | 'closed' | 'paid';

/** Fatura calculada de um cartão para um mês de referência (mês em que ela fecha). */
export interface CardInvoice {
  card_id: string;
  card_name: string;
  invoice_month: string; // yyyy-MM
  purchases: TransactionWithCategory[];
  total_cents: number;
  paid_cents: number;
  to_pay_cents: number;
  closing_date: string; // yyyy-MM-dd
  due_date: string; // yyyy-MM-dd
  status: CardInvoiceStatus;
  payments: CardPayment[];
}

/** Resumo do cartão para a lista: limite, em aberto e a fatura em destaque. */
export interface CardOverview {
  card: CreditCard;
  open_cents: number;
  available_cents: number;
  usage_percent: number;
  /** Parcelas com data futura em faturas ainda não pagas por completo. */
  committed_installments_cents: number;
  focus_month: string; // yyyy-MM
  focus_total_cents: number;
  focus_to_pay_cents: number;
  focus_due_date: string;
  focus_status: CardInvoiceStatus;
}

export interface UpcomingCardInvoice {
  card_id: string;
  card_name: string;
  invoice_month: string;
  to_pay_cents: number;
  due_date: string;
  /** Fatura que já venceu e ainda tem valor a pagar. */
  overdue: boolean;
  /** 1 quando o cartão está arquivado (a fatura não gera lembrete). */
  card_archived?: number;
}

export interface TransactionWithCategory extends Transaction {
  /** Nome do cartão quando a compra foi feita no cartão; nulo para lançamentos na conta. */
  card_name?: string | null;
  category_name: string;
  category_icon: string;
  category_color: string;
}

export interface RecurringRule {
  id: string;
  category_id: string;
  type: TransactionType;
  amount_cents: number;
  description: string | null;
  frequency: RecurringFrequency;
  day_of_month: number | null; // 1-31 (mensal/anual)
  weekday: number | null; // 0-6 (semanal: 0=domingo, 6=sábado)
  start_date: string; // yyyy-MM-dd
  end_date: string | null; // yyyy-MM-dd
  is_active: number; // 0 ou 1
  created_at: string;
  /** Cartão em que as ocorrências são lançadas; nulo para regras da conta. Só despesa. */
  card_id?: string | null;
}

export interface RecurringRuleWithCategory extends RecurringRule {
  category_name: string;
  category_icon: string;
  category_color: string;
  /** Nome do cartão da regra (nulo na conta). */
  card_name?: string | null;
  /** 1 quando o cartão da regra está arquivado (a regra fica pausada). */
  card_archived?: number | null;
  /** Dia de fechamento do cartão da regra (para saber em que fatura a ocorrência entra). */
  card_closing_day?: number | null;
  /** Data da última ocorrência já gerada (nulo se ainda não gerou nenhuma). */
  last_occurrence_date?: string | null;
}

export interface Budget {
  id: string;
  category_id: string;
  month: string; // yyyy-MM
  limit_cents: number;
}

export interface BudgetWithUsage extends Budget {
  category_name: string;
  category_icon: string;
  category_color: string;
  spent_cents: number;
}

export interface Goal {
  id: string;
  name: string;
  icon: string;
  target_cents: number;
  deadline: string | null; // yyyy-MM-dd ou null
  created_at: string;
}

export interface GoalWithProgress extends Goal {
  current_cents: number;
  contributions_count: number;
}

export interface GoalContribution {
  id: string;
  goal_id: string;
  amount_cents: number; // positivo = aporte, negativo = retirada
  date: string; // yyyy-MM-dd
  created_at: string;
}

export interface MonthlySummaryReport {
  month: string;
  total_income_cents: number;
  /** Todas as despesas do mês pela data da compra, inclusive as feitas no cartão. */
  total_expense_cents: number;
  /** Parte das despesas do mês que foi no cartão (ainda não saiu da conta). */
  card_expense_cents: number;
  /** Faturas de cartão pagas no mês (já descontadas do saldo, não são despesa). */
  card_payments_cents: number;
  net_goal_contributions_cents: number;
  /** Receitas - despesas da conta (sem compras no cartão) - faturas pagas - cofrinhos do mês. */
  balance_cents: number;
  available_account_cents: number;
  total_saved_in_goals_cents: number;
  top_expense_category: {
    category_id: string;
    category_name: string;
    category_icon: string;
    category_color: string;
    total_cents: number;
  } | null;
}

export interface CategoryExpenseSlice {
  category_id: string;
  category_name: string;
  category_icon: string;
  category_color: string;
  total_cents: number;
  percentage: number;
}

export interface MonthlyCashflowPoint {
  month: string; // yyyy-MM
  label: string; // ex.: Out
  income_cents: number;
  expense_cents: number;
}

export interface GuardoBackupPayload {
  app: 'Guardô';
  version: number;
  exported_at: string;
  data: {
    categories: Category[];
    transactions: Transaction[];
    budgets: Budget[];
    goals: Goal[];
    goal_contributions: GoalContribution[];
    recurring_rules?: RecurringRule[];
    /** Versão 3 em diante; nas versões 1 e 2 a importação trata como lista vazia. */
    credit_cards?: CreditCard[];
    card_payments?: CardPayment[];
  };
}
