import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CreditCard as CreditCardIcon,
  Undo2,
  Wallet,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useCardDetail,
  useCardInvoice,
  useDeleteTransaction,
  useUndoCardPayment,
  useWindowClass,
} from '@/hooks';
import { ClayButton, ClayCard, ClayEmptyState } from '@/components/ui';
import { TransactionRow } from '@/components/TransactionRow';
import { CardInvoiceStatus } from '@/types';
import { getInvoiceStatusLabel } from '@/utils/cardInvoice';
import { formatCentsToBRL } from '@/utils/currency';
import {
  formatDateShortPtBR,
  formatMonthYearPtBR,
  getTodayISO,
} from '@/utils/date';
import { addMonthsToYearMonth, getInvoiceMonth } from '@/utils/invoice';

export default function CardInvoiceScreen() {
  const theme = useAppTheme();
  const { maxContentWidth } = useWindowClass();
  const params = useLocalSearchParams<{ id?: string; month?: string }>();
  const cardId = params.id;

  const { data: card } = useCardDetail(cardId);
  const [chosenMonth, setChosenMonth] = useState<string | undefined>(
    params.month
  );
  const month =
    chosenMonth ?? (card ? getInvoiceMonth(card, getTodayISO()) : undefined);

  const { data: invoice, isLoading, isError, error } = useCardInvoice(
    cardId,
    month
  );
  const undoMutation = useUndoCardPayment();
  const deleteTransactionMutation = useDeleteTransaction();

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/more/cards' as any);
    }
  };

  const openPaymentForm = () => {
    if (!cardId || !month) return;
    router.push({
      pathname: '/card-payment-form',
      params: { cardId, month },
    } as any);
  };

  const openPurchase = (id: string) => {
    router.push({ pathname: '/transaction-form', params: { id } });
  };

  const handleUndo = (paymentId: string, amountCents: number) => {
    if (undoMutation.isPending) return;
    Alert.alert(
      'Desfazer pagamento',
      `Deseja desfazer o pagamento de ${formatCentsToBRL(
        amountCents
      )}? O valor volta para o saldo a pagar da fatura e sai do saldo da conta de volta para ele.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desfazer',
          style: 'destructive',
          onPress: async () => {
            try {
              await undoMutation.mutateAsync(paymentId);
            } catch (err: any) {
              Alert.alert(
                'Erro ao desfazer',
                err?.message ?? 'Não foi possível desfazer o pagamento.'
              );
            }
          },
        },
      ]
    );
  };

  const handleDeletePurchase = async (id: string) => {
    try {
      await deleteTransactionMutation.mutateAsync(id);
    } catch (err: any) {
      Alert.alert(
        'Não foi possível excluir',
        err?.message ?? 'Não foi possível excluir a compra.'
      );
    }
  };

  const statusColor = (status: CardInvoiceStatus): string => {
    switch (status) {
      case 'paid':
        return theme.colors.incomeDark;
      case 'closed':
        return theme.colors.expenseDark;
      case 'open':
        return theme.colors.primary;
      default:
        return theme.colors.textMuted;
    }
  };

  const summaryRow = (label: string, value: string, emphasized = false) => (
    <View style={styles.summaryRow}>
      <Text
        style={[
          theme.typography.bodySmall,
          styles.summaryLabel,
          { color: theme.colors.textSecondary },
        ]}
      >
        {label}
      </Text>
      <Text
        maxFontSizeMultiplier={1.8}
        style={[
          emphasized ? theme.typography.h3 : theme.typography.body,
          styles.summaryValue,
          {
            color: theme.colors.textPrimary,
            fontFamily: emphasized
              ? theme.fontFamilies.extraBold
              : theme.fontFamilies.bold,
          },
        ]}
      >
        {value}
      </Text>
    </View>
  );

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? ['top', 'left', 'right'] : ['top']}
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          maxContentWidth
            ? { maxWidth: maxContentWidth, width: '100%', alignSelf: 'center' }
            : null,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topHeader}>
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            hitSlop={10}
            style={styles.backButton}
          >
            <ArrowLeft size={22} color={theme.colors.textPrimary} />
          </Pressable>
          <View style={styles.headerText}>
            <Text
              accessibilityRole="header"
              style={[theme.typography.h1, { color: theme.colors.textPrimary }]}
            >
              {card?.name ?? 'Fatura'}
            </Text>
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.textSecondary },
              ]}
            >
              Fatura do cartão de crédito
            </Text>
          </View>
        </View>

        {month ? (
          <View style={styles.monthNav}>
            <Pressable
              onPress={() => setChosenMonth(addMonthsToYearMonth(month, -1))}
              accessibilityRole="button"
              accessibilityLabel="Fatura do mês anterior"
              hitSlop={8}
              style={[styles.monthBtn, { backgroundColor: theme.colors.surface }]}
            >
              <ChevronLeft size={20} color={theme.colors.textPrimary} />
            </Pressable>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={1.8}
              style={[
                theme.typography.h3,
                styles.monthLabel,
                { color: theme.colors.textPrimary },
              ]}
            >
              {formatMonthYearPtBR(month)}
            </Text>
            <Pressable
              onPress={() => setChosenMonth(addMonthsToYearMonth(month, 1))}
              accessibilityRole="button"
              accessibilityLabel="Fatura do próximo mês"
              hitSlop={8}
              style={[styles.monthBtn, { backgroundColor: theme.colors.surface }]}
            >
              <ChevronRight size={20} color={theme.colors.textPrimary} />
            </Pressable>
          </View>
        ) : null}

        {isLoading || !month ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
          </View>
        ) : isError || !invoice ? (
          <ClayCard radius="xl" style={styles.errorCard}>
            <AlertTriangle size={32} color={theme.colors.expense} />
            <Text
              style={[
                theme.typography.h3,
                { color: theme.colors.textPrimary, marginTop: 8 },
              ]}
            >
              Erro ao carregar a fatura
            </Text>
            <Text
              style={[
                theme.typography.caption,
                {
                  color: theme.colors.textSecondary,
                  textAlign: 'center',
                  marginTop: 4,
                },
              ]}
            >
              {(error as any)?.message ?? 'Não foi possível calcular a fatura.'}
            </Text>
          </ClayCard>
        ) : (
          <>
            <ClayCard radius="xl" style={styles.block}>
              <View style={styles.statusRow}>
                <CreditCardIcon size={18} color={theme.colors.primary} />
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: `${statusColor(invoice.status)}22` },
                  ]}
                >
                  <Text
                    style={[
                      theme.typography.caption,
                      {
                        color: statusColor(invoice.status),
                        fontFamily: theme.fontFamilies.bold,
                      },
                    ]}
                  >
                    {getInvoiceStatusLabel(invoice.status)}
                  </Text>
                </View>
              </View>

              {summaryRow('Total da fatura', formatCentsToBRL(invoice.total_cents))}
              {summaryRow('Já pago', formatCentsToBRL(invoice.paid_cents))}
              {summaryRow('A pagar', formatCentsToBRL(invoice.to_pay_cents), true)}
              <View
                style={[
                  styles.divider,
                  { backgroundColor: theme.colors.border },
                ]}
              />
              {summaryRow('Fecha em', formatDateShortPtBR(invoice.closing_date))}
              {summaryRow('Vence em', formatDateShortPtBR(invoice.due_date))}

              <ClayButton
                title="Pagar fatura"
                size="lg"
                icon={<Wallet size={18} color="#FFFFFF" />}
                onPress={openPaymentForm}
                disabled={invoice.to_pay_cents === 0}
                style={styles.payButton}
              />
              {invoice.status === 'empty' ? (
                <Text
                  style={[
                    theme.typography.caption,
                    styles.payHint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Esta fatura não tem compras para pagar.
                </Text>
              ) : invoice.status === 'open' ? (
                <Text
                  style={[
                    theme.typography.caption,
                    styles.payHint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Fatura aberta: você pode pagar antes do fechamento. Novas
                  compras feitas até o fechamento entram nesta fatura e
                  aumentam o saldo a pagar.
                </Text>
              ) : invoice.status === 'paid' ? (
                <Text
                  style={[
                    theme.typography.caption,
                    styles.payHint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Fatura paga. As compras desta fatura não podem mais ser
                  alteradas, a menos que você desfaça um pagamento.
                </Text>
              ) : null}
            </ClayCard>

            <Text
              accessibilityRole="header"
              style={[
                theme.typography.h3,
                styles.sectionTitle,
                { color: theme.colors.textPrimary },
              ]}
            >
              Compras da fatura
            </Text>
            {invoice.purchases.length === 0 ? (
              <ClayEmptyState
                icon={<CreditCardIcon size={26} color={theme.colors.primary} />}
                title="Sem compras nesta fatura"
                description="As compras feitas no cartão entram na fatura pela data da compra e pelo dia de fechamento."
              />
            ) : (
              invoice.purchases.map((purchase) => (
                <TransactionRow
                  key={purchase.id}
                  transaction={purchase}
                  onPress={() => openPurchase(purchase.id)}
                  onEdit={() => openPurchase(purchase.id)}
                  onDelete={() =>
                    purchase.installment_group_id
                      ? openPurchase(purchase.id)
                      : handleDeletePurchase(purchase.id)
                  }
                />
              ))
            )}

            <Text
              accessibilityRole="header"
              style={[
                theme.typography.h3,
                styles.sectionTitle,
                { color: theme.colors.textPrimary },
              ]}
            >
              Pagamentos
            </Text>
            {invoice.payments.length === 0 ? (
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Nenhum pagamento registrado nesta fatura.
              </Text>
            ) : (
              <ClayCard radius="xl" style={styles.block}>
                {invoice.payments.map((payment, index) => (
                  <View
                    key={payment.id}
                    style={[
                      styles.paymentRow,
                      index > 0
                        ? {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: theme.colors.border,
                            paddingTop: 12,
                            marginTop: 12,
                          }
                        : null,
                    ]}
                  >
                    <View style={styles.paymentInfo}>
                      <Text
                        style={[
                          theme.typography.body,
                          {
                            color: theme.colors.textPrimary,
                            fontFamily: theme.fontFamilies.bold,
                          },
                        ]}
                      >
                        {formatCentsToBRL(payment.amount_cents)}
                      </Text>
                      <Text
                        style={[
                          theme.typography.caption,
                          { color: theme.colors.textSecondary },
                        ]}
                      >
                        Pago em {formatDateShortPtBR(payment.paid_date)}
                      </Text>
                    </View>
                    <ClayButton
                      title="Desfazer"
                      size="sm"
                      variant="secondary"
                      icon={<Undo2 size={14} color={theme.colors.textPrimary} />}
                      onPress={() => handleUndo(payment.id, payment.amount_cents)}
                      disabled={undoMutation.isPending}
                    />
                  </View>
                ))}
              </ClayCard>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 110,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    paddingHorizontal: 12,
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  monthBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  centerContainer: {
    paddingVertical: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCard: {
    padding: 24,
    alignItems: 'center',
    marginTop: 20,
  },
  block: {
    marginBottom: 16,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    marginLeft: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  summaryLabel: {
    flexShrink: 1,
    paddingRight: 12,
  },
  summaryValue: {
    textAlign: 'right',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  payButton: {
    marginTop: 14,
  },
  payHint: {
    marginTop: 8,
    textAlign: 'center',
  },
  sectionTitle: {
    marginTop: 4,
    marginBottom: 10,
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  paymentInfo: {
    flex: 1,
    paddingRight: 10,
  },
});
