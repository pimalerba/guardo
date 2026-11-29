import React, { useEffect, useMemo, useRef } from 'react';
import {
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
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Wallet, X } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useAvailableAccountBalance,
  useCardInvoice,
  useLiquidGlass,
  usePayInvoice,
  useWindowClass,
} from '@/hooks';
import {
  ClayButton,
  ClayCard,
  ClayInput,
  GlassContainer,
  GlassSurface,
  NativeDateField,
} from '@/components/ui';
import {
  CardPaymentFormData,
  createCardPaymentFormSchema,
} from '@/features/schemas';
import { formatCentsToBRL } from '@/utils/currency';
import { formatMonthYearPtBR, getTodayISO } from '@/utils/date';

export default function CardPaymentFormScreen() {
  const theme = useAppTheme();
  const isLiquidGlass = useLiquidGlass();
  const { maxFormWidth } = useWindowClass();
  const params = useLocalSearchParams<{ cardId?: string; month?: string }>();

  const { data: invoice } = useCardInvoice(params.cardId, params.month);
  const { data: accountBalance = 0 } = useAvailableAccountBalance();
  const payMutation = usePayInvoice();

  const toPayCents = invoice?.to_pay_cents ?? 0;
  const schema = useMemo(
    () => createCardPaymentFormSchema(toPayCents),
    [toPayCents]
  );

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CardPaymentFormData>({
    resolver: zodResolver(schema),
    defaultValues: { amount_cents: 0, paid_date: getTodayISO() },
  });

  // Preenche o valor com o saldo a pagar uma única vez, quando a fatura carrega.
  const prefilled = useRef(false);
  useEffect(() => {
    if (invoice && !prefilled.current) {
      prefilled.current = true;
      setValue('amount_cents', invoice.to_pay_cents);
    }
  }, [invoice, setValue]);

  const amountCents = watch('amount_cents') ?? 0;
  const balanceAfter = accountBalance - amountCents;
  const goesNegative = amountCents > 0 && balanceAfter < 0;
  const isBusy = isSubmitting || payMutation.isPending;

  const onSubmit = async (values: CardPaymentFormData) => {
    if (!params.cardId || !params.month) return;
    try {
      await payMutation.mutateAsync({
        card_id: params.cardId,
        invoice_month: params.month,
        amount_cents: values.amount_cents,
        paid_date: values.paid_date,
      });
      router.back();
    } catch (err: any) {
      Alert.alert(
        'Erro ao pagar a fatura',
        err?.message ?? 'Não foi possível registrar o pagamento.'
      );
    }
  };

  return (
    <SafeAreaView
      edges={
        Platform.OS === 'ios'
          ? ['bottom', 'left', 'right']
          : ['top', 'bottom', 'left', 'right']
      }
      style={[
        styles.safe,
        {
          backgroundColor: isLiquidGlass
            ? 'transparent'
            : theme.colors.background,
        },
      ]}
    >
      <View
        style={[
          styles.header,
          maxFormWidth
            ? { maxWidth: maxFormWidth, width: '100%', alignSelf: 'center' }
            : null,
          Platform.OS === 'ios' ? { paddingTop: 18 } : null,
        ]}
      >
        <View style={styles.headerTextCol}>
          <Text style={[theme.typography.h1, { color: theme.colors.textPrimary }]}>
            Pagar Fatura
          </Text>
          {invoice ? (
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.textSecondary },
              ]}
            >
              {invoice.card_name} • {formatMonthYearPtBR(invoice.invoice_month)}
            </Text>
          ) : null}
        </View>
        {isLiquidGlass ? (
          <GlassContainer spacing={8}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Fechar"
            >
              <GlassSurface
                interactive
                tintColor={
                  theme.isDark
                    ? 'rgba(157, 133, 242, 0.20)'
                    : 'rgba(122, 90, 248, 0.16)'
                }
                borderRadius={22}
                style={styles.iconBtn}
              >
                <X size={22} color={theme.colors.textPrimary} strokeWidth={2.4} />
              </GlassSurface>
            </Pressable>
          </GlassContainer>
        ) : (
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Fechar"
            style={[styles.iconBtn, { backgroundColor: theme.colors.surface }]}
          >
            <X size={22} color={theme.colors.textPrimary} />
          </Pressable>
        )}
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          maxFormWidth
            ? { maxWidth: maxFormWidth, width: '100%', alignSelf: 'center' }
            : null,
        ]}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ClayCard radius="xl" style={styles.formCard}>
          <View style={styles.infoRow}>
            <Text
              style={[
                theme.typography.bodySmall,
                styles.infoLabel,
                { color: theme.colors.textSecondary },
              ]}
            >
              Saldo a pagar da fatura
            </Text>
            <Text
              style={[
                theme.typography.body,
                styles.infoValue,
                {
                  color: theme.colors.textPrimary,
                  fontFamily: theme.fontFamilies.extraBold,
                },
              ]}
            >
              {formatCentsToBRL(toPayCents)}
            </Text>
          </View>

          <Controller
            control={control}
            name="amount_cents"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Valor do pagamento (R$)"
                isCurrency
                valueCents={value}
                onChangeCents={onChange}
                errorMessage={errors.amount_cents?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="paid_date"
            render={({ field: { value, onChange } }) => (
              <NativeDateField
                label={
                  Platform.OS === 'ios'
                    ? 'Data do pagamento'
                    : 'Data do pagamento (AAAA-MM-DD)'
                }
                value={value}
                onChange={onChange}
                errorMessage={errors.paid_date?.message}
              />
            )}
          />

          <View
            style={[
              styles.balanceBox,
              { backgroundColor: theme.colors.primaryLight },
            ]}
          >
            <View style={styles.infoRow}>
              <View style={styles.balanceLabelRow}>
                <Wallet size={16} color={theme.colors.primary} />
                <Text
                  style={[
                    theme.typography.bodySmall,
                    styles.balanceLabel,
                    { color: theme.colors.textPrimary },
                  ]}
                >
                  Saldo da conta hoje
                </Text>
              </View>
              <Text
                style={[
                  theme.typography.body,
                  styles.infoValue,
                  {
                    color: theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.bold,
                  },
                ]}
              >
                {formatCentsToBRL(accountBalance)}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Text
                style={[
                  theme.typography.bodySmall,
                  styles.infoLabel,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Saldo depois do pagamento
              </Text>
              <Text
                style={[
                  theme.typography.body,
                  styles.infoValue,
                  {
                    color: goesNegative
                      ? theme.colors.expenseDark
                      : theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.extraBold,
                  },
                ]}
              >
                {formatCentsToBRL(balanceAfter)}
              </Text>
            </View>
          </View>

          {goesNegative ? (
            <View style={styles.warningRow}>
              <AlertTriangle size={18} color={theme.colors.expenseDark} />
              <Text
                accessibilityLiveRegion="polite"
                style={[
                  theme.typography.caption,
                  styles.warningText,
                  { color: theme.colors.expenseDark },
                ]}
              >
                O saldo da conta ficará negativo em{' '}
                {formatCentsToBRL(Math.abs(balanceAfter))}. Você ainda pode
                registrar o pagamento.
              </Text>
            </View>
          ) : null}

          <Text
            style={[
              theme.typography.caption,
              styles.helper,
              { color: theme.colors.textSecondary },
            ]}
          >
            O pagamento desconta do saldo da conta e não conta como uma nova
            despesa: o gasto já foi contado pela data da compra.
          </Text>
        </ClayCard>

        <ClayButton
          title="Registrar pagamento"
          onPress={handleSubmit(onSubmit)}
          loading={isBusy}
          disabled={isBusy || toPayCents === 0}
          size="lg"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  headerTextCol: {
    flex: 1,
    paddingRight: 12,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  formCard: {
    marginBottom: 20,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    marginBottom: 6,
  },
  infoLabel: {
    flexShrink: 1,
    paddingRight: 12,
  },
  infoValue: {
    textAlign: 'right',
  },
  balanceBox: {
    padding: 12,
    borderRadius: 14,
    marginTop: 2,
  },
  balanceLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    paddingRight: 12,
  },
  balanceLabel: {
    marginLeft: 8,
    flexShrink: 1,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 12,
  },
  warningText: {
    flex: 1,
    marginLeft: 8,
  },
  helper: {
    marginTop: 12,
    marginLeft: 4,
  },
});
