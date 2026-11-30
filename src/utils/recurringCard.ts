/**
 * Regras puras da tela de regras recorrentes com cartão (etapa 8.3).
 * Ficam fora do componente para serem testadas sem tela.
 */
import { CreditCard, TransactionType } from '@/types';
import { checkCardLimit, LimitCheck } from './cardInvoice';

export const RULE_CARD_NOTE =
  'As compras desta regra entram na fatura do cartão e só saem da conta quando a fatura for paga.';

export const RULE_CARD_CHANGE_NOTE =
  'Vale para as próximas ocorrências. As já geradas não mudam.';

export const RULE_PAUSED_CARD_LABEL = 'Pausada: cartão arquivado';

export const RULE_PAUSED_CARD_NOTE =
  'A regra volta a gerar compras quando o cartão for desarquivado.';

export interface RuleCardsInput {
  active: CreditCard[];
  archived: CreditCard[];
}

/**
 * Cartões oferecidos em "Pagar com": todos os ativos e, ao editar uma regra cujo
 * cartão foi arquivado, esse cartão (único arquivado possível).
 */
export function getRuleCardOptions(
  cards: RuleCardsInput | undefined,
  currentCardId: string | null | undefined
): CreditCard[] {
  const active = cards?.active ?? [];
  const current = currentCardId
    ? cards?.archived.find((c) => c.id === currentCardId)
    : undefined;
  return current ? [...active, current] : active;
}

/** "Pagar com" só aparece para despesa e quando há algum cartão a oferecer. */
export function shouldShowRuleCardPicker(
  type: TransactionType,
  options: CreditCard[]
): boolean {
  return type === 'expense' && options.length > 0;
}

/** Receita é sempre na conta. */
export function normalizeRuleCardId(
  type: TransactionType,
  cardId: string | null | undefined
): string | null {
  return type === 'income' ? null : cardId ?? null;
}

/** Aviso "Vale para as próximas ocorrências" ao mudar o cartão de uma regra já salva. */
export function shouldShowCardChangeNote(
  isEditing: boolean,
  originalCardId: string | null | undefined,
  selectedCardId: string | null | undefined
): boolean {
  return isEditing && (originalCardId ?? null) !== (selectedCardId ?? null);
}

export interface RuleLimitInput {
  limitCents: number;
  /** Valor em aberto no cartão (já inclui as ocorrências geradas desta regra). */
  openCents: number;
  /** Valor da regra no formulário. */
  amountCents: number;
  /** Quando a regra já existe e continua no mesmo cartão: o valor salvo dela. */
  currentRuleAmountCents?: number | null;
}

/**
 * Verifica, sem bloquear, se o valor da regra passa do limite disponível do cartão.
 * Regra que já existe no mesmo cartão não conta em dobro: só o aumento do valor
 * (valor novo menos o valor salvo) entra na conta.
 */
export function checkRuleLimit(input: RuleLimitInput): LimitCheck {
  const counted =
    input.currentRuleAmountCents === null || input.currentRuleAmountCents === undefined
      ? input.amountCents
      : Math.max(0, input.amountCents - input.currentRuleAmountCents);
  return checkCardLimit(input.limitCents, input.openCents, counted);
}

/** Texto do campo da próxima data na lista de recorrentes. */
export function getRuleNextDateText(
  nextDate: string | null,
  pausedByArchivedCard: boolean,
  formatDate: (date: string) => string
): string {
  if (nextDate) return `Próxima: ${formatDate(nextDate)}`;
  return pausedByArchivedCard ? 'Pausada' : 'Sem ocorrência futura';
}

export const DELETE_TRANSACTION_MESSAGE = 'Deseja realmente excluir esta transação?';

export const DELETE_OCCURRENCE_NOTE =
  'Para parar esta assinatura, pause ou exclua a regra em Recorrentes. Se você apagar só esta compra, ela pode voltar.';

/** Mensagem da confirmação de exclusão; ocorrência de regra ganha a frase sobre a regra. */
export function getDeleteConfirmMessage(
  tx: { recurring_rule_id?: string | null } | null | undefined
): string {
  return tx?.recurring_rule_id
    ? `${DELETE_TRANSACTION_MESSAGE}\n\n${DELETE_OCCURRENCE_NOTE}`
    : DELETE_TRANSACTION_MESSAGE;
}

export interface RuleCardLike {
  card_id?: string | null;
  card_name?: string | null;
  card_archived?: number | null;
}

export interface RuleCardState {
  hasCard: boolean;
  cardName: string | null;
  /** Cartão arquivado: a regra não gera nada até ele ser desarquivado. */
  pausedByArchivedCard: boolean;
}

export function getRuleCardState(rule: RuleCardLike): RuleCardState {
  const hasCard = Boolean(rule.card_id);
  return {
    hasCard,
    cardName: hasCard ? rule.card_name ?? null : null,
    pausedByArchivedCard: hasCard && rule.card_archived === 1,
  };
}
