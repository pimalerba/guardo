import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { CardInvoiceRepository, PayInvoiceInput } from '@/repositories';
import { queryKeys } from './queryKeys';

/**
 * Faturas, limites e avisos são calculados a partir das compras e dos pagamentos,
 * então qualquer mudança nelas recarrega essas consultas derivadas. A lista de
 * cartões em si (nome, limite, dias) continua sendo atualizada direto no cache.
 */
export function invalidateCardDerived(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: queryKeys.cards.overviews });
  queryClient.invalidateQueries({ queryKey: ['cards', 'invoice'] });
  queryClient.invalidateQueries({ queryKey: queryKeys.cards.upcoming });
  queryClient.invalidateQueries({ queryKey: ['cards', 'purchaseLock'] });
  queryClient.invalidateQueries({ queryKey: ['cards', 'openCents'] });
  queryClient.invalidateQueries({ queryKey: ['cards', 'installmentGroup'] });
  queryClient.invalidateQueries({ queryKey: ['cards', 'payments'] });
}

export function useCardOverviews() {
  return useQuery({
    queryKey: queryKeys.cards.overviews,
    queryFn: () => CardInvoiceRepository.getOverviews(),
  });
}

export function useCardInvoice(cardId?: string, invoiceMonth?: string) {
  return useQuery({
    queryKey: queryKeys.cards.invoice(cardId ?? '', invoiceMonth ?? ''),
    queryFn: () => CardInvoiceRepository.getInvoice(cardId!, invoiceMonth!),
    enabled: Boolean(cardId && invoiceMonth),
  });
}

/** Pagamentos de fatura do mês, para a lista de Transações (`enabled` falso não consulta). */
export function useCardPaymentsInMonth(month: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cards.payments(month),
    queryFn: () => CardInvoiceRepository.listPaymentsByMonth(month),
    enabled,
  });
}

/** Pagamentos de fatura num período (AAAA-MM-DD), para a busca com datas na lista de Transações. */
export function useCardPaymentsInRange(
  startDate: string,
  endDate: string,
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.cards.paymentsRange(startDate, endDate),
    queryFn: () => CardInvoiceRepository.listPaymentsInRange(startDate, endDate),
    enabled,
  });
}

export function useUpcomingCardInvoices() {
  return useQuery({
    queryKey: queryKeys.cards.upcoming,
    queryFn: () => CardInvoiceRepository.listUpcoming(),
  });
}

export function usePurchaseLock(transactionId?: string) {
  return useQuery({
    queryKey: queryKeys.cards.purchaseLock(transactionId ?? ''),
    queryFn: () => CardInvoiceRepository.getPurchaseLock(transactionId!),
    enabled: Boolean(transactionId),
  });
}

/** Valor em aberto do cartão (para o aviso de limite), sem contar a compra em edição. */
export function useCardOpenCents(cardId?: string | null, ignoreTransactionId?: string) {
  return useQuery({
    queryKey: [...queryKeys.cards.openCents(cardId ?? ''), ignoreTransactionId ?? ''],
    queryFn: () => CardInvoiceRepository.getOpenCents(cardId!, ignoreTransactionId),
    enabled: Boolean(cardId),
  });
}

function invalidateAfterPaymentChange(queryClient: QueryClient) {
  invalidateCardDerived(queryClient);
  // O pagamento desconta do saldo da conta (e dos cofrinhos que o usam).
  queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
}

export function usePayInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PayInvoiceInput) => CardInvoiceRepository.payInvoice(input),
    onSuccess: () => invalidateAfterPaymentChange(queryClient),
  });
}

export function useUndoCardPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paymentId: string) => CardInvoiceRepository.undoPayment(paymentId),
    onSuccess: () => invalidateAfterPaymentChange(queryClient),
  });
}
