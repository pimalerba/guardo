import React, { useEffect, useMemo, useState } from 'react';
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
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CreditCard as CreditCardIcon,
  FileText,
  Lock,
  Repeat,
  Trash2,
  Wallet,
  X,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useBudgets,
  useCardOpenCents,
  useCards,
  useCategories,
  usePurchaseLock,
  useCreateRecurringWithFirstOccurrence,
  useCreateTransaction,
  useDeleteTransaction,
  useLiquidGlass,
  useRecurringRuleDetail,
  useTransactionDetail,
  useUpdateRecurringRule,
  useUpdateTransaction,
  useWindowClass,
} from '@/hooks';
import {
  ClayButton,
  ClayCard,
  ClayChip,
  ClayInput,
  GlassContainer,
  GlassSurface,
  NativeDateField,
} from '@/components/ui';
import {
  TransactionFormData,
  transactionFormSchema,
} from '@/features/schemas';
import { formatDateShortPtBR, getTodayISO } from '@/utils/date';
import { checkCardLimit } from '@/utils/cardInvoice';
import { formatCentsToBRL } from '@/utils/currency';
import { getInvoicePreview } from '@/utils/invoice';
import { getWeekdayYMD, parseYMD } from '@/utils/recurring';
import {
  hapticBudgetExceeded,
  hapticTransactionSaved,
} from '@/utils/haptics';
import { DynamicIcon } from '@/utils/icons';

export default function TransactionFormScreen() {
  const theme = useAppTheme();
  const isLiquidGlass = useLiquidGlass();
  const { maxFormWidth } = useWindowClass();
  const params = useLocalSearchParams<{ id?: string; initialType?: string }>();
  const isEditing = Boolean(params.id);

  const { data: existingTx } = useTransactionDetail(params.id);
  const { data: existingRule } = useRecurringRuleDetail(
    existingTx?.recurring_rule_id ?? undefined
  );
  const { data: allCategories = [] } = useCategories();
  const { data: cardsList } = useCards();
  const createMutation = useCreateTransaction();
  const updateMutation = useUpdateTransaction();
  const deleteMutation = useDeleteTransaction();
  const createRecurringWithFirstOccurrence =
    useCreateRecurringWithFirstOccurrence();
  const updateRecurringRuleMutation = useUpdateRecurringRule();

  const [repeatFrequency, setRepeatFrequency] = useState<
    'never' | 'weekly' | 'monthly' | 'yearly'
  >('never');
  const [repeatEndDate, setRepeatEndDate] = useState<string>('');

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TransactionFormData>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: {
      type: params.initialType === 'income' ? 'income' : 'expense',
      amount_cents: 0,
      category_id: '',
      date: getTodayISO(),
      description: '',
      card_id: null,
    },
  });

  const selectedType = watch('type');
  const selectedCategoryId = watch('category_id');
  const selectedDate = watch('date');
  const selectedCardId = watch('card_id') ?? null;

  // Só cartões ativos; se a compra já está num cartão arquivado, ele continua
  // aparecendo para não perder o vínculo ao editar.
  const cardOptions = useMemo(() => {
    const active = cardsList?.active ?? [];
    const current = existingTx?.card_id
      ? cardsList?.archived.find((c) => c.id === existingTx.card_id)
      : undefined;
    return current ? [...active, current] : active;
  }, [cardsList, existingTx?.card_id]);

  // Compra em fatura já totalmente paga: valor, data e cartão ficam travados.
  const { data: purchaseLock } = usePurchaseLock(params.id);
  const isLockedPurchase = purchaseLock?.locked === true;

  const isRecurringTx = Boolean(existingTx?.recurring_rule_id);
  const showCardPicker =
    selectedType === 'expense' &&
    cardOptions.length > 0 &&
    !isRecurringTx &&
    !isLockedPurchase;
  const selectedCard = cardOptions.find((c) => c.id === selectedCardId) ?? null;

  // Aviso (sem bloquear) quando a compra passa do limite disponível do cartão.
  const amountCents = watch('amount_cents') ?? 0;
  const { data: cardOpenCents } = useCardOpenCents(
    selectedCard?.id,
    existingTx?.id
  );
  const limitCheck =
    selectedCard && cardOpenCents !== undefined
      ? checkCardLimit(selectedCard.limit_cents, cardOpenCents, amountCents)
      : null;

  // Recalculado a cada render a partir da data atual do formulário: a conta é
  // barata e assim a prévia nunca fica presa a um valor antigo.
  const invoicePreview = getInvoicePreview(selectedCard, selectedDate);
  const txMonth = (selectedDate || getTodayISO()).slice(0, 7);
  const { data: monthBudgets = [] } = useBudgets(txMonth);

  const isMutationPending =
    isSubmitting ||
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    createRecurringWithFirstOccurrence.isPending ||
    updateRecurringRuleMutation.isPending;

  const filteredCategories = useMemo(
    () => allCategories.filter((c) => c.type === selectedType),
    [allCategories, selectedType]
  );

  useEffect(() => {
    if (existingTx) {
      reset({
        type: existingTx.type,
        amount_cents: existingTx.amount_cents,
        category_id: existingTx.category_id,
        date: existingTx.date,
        description: existingTx.description ?? '',
        card_id: existingTx.card_id ?? null,
      });
    }
  }, [existingTx, reset]);

  // Receita é sempre na conta; compra no cartão não pode se repetir.
  useEffect(() => {
    if (selectedType === 'income' && selectedCardId) {
      setValue('card_id', null);
    }
  }, [selectedType, selectedCardId, setValue]);

  useEffect(() => {
    if (selectedCardId && repeatFrequency !== 'never') {
      setRepeatFrequency('never');
    }
  }, [selectedCardId, repeatFrequency]);

  useEffect(() => {
    if (!selectedCategoryId && filteredCategories.length > 0) {
      setValue('category_id', filteredCategories[0].id);
    } else if (
      selectedCategoryId &&
      filteredCategories.length > 0 &&
      !filteredCategories.some((c) => c.id === selectedCategoryId)
    ) {
      setValue('category_id', filteredCategories[0].id);
    }
  }, [filteredCategories, selectedCategoryId, setValue]);

  const executeSave = async (
    values: TransactionFormData,
    scope: 'single' | 'future' = 'single'
  ) => {
    const matchingBudget =
      values.type === 'expense'
        ? monthBudgets.find((b) => b.category_id === values.category_id)
        : undefined;
    const previousExpenseInSameBudget =
      isEditing &&
      existingTx &&
      existingTx.type === 'expense' &&
      existingTx.category_id === values.category_id &&
      existingTx.date.slice(0, 7) === values.date.slice(0, 7)
        ? existingTx.amount_cents
        : 0;
    const willExceedBudget =
      matchingBudget != null &&
      matchingBudget.limit_cents > 0 &&
      matchingBudget.spent_cents -
        previousExpenseInSameBudget +
        values.amount_cents >=
        matchingBudget.limit_cents;

    if (isEditing && params.id) {
      await updateMutation.mutateAsync({
        id: params.id,
        ...values,
      });

      if (scope === 'future' && existingTx?.recurring_rule_id && existingRule) {
        await updateRecurringRuleMutation.mutateAsync({
          id: existingRule.id,
          category_id: values.category_id,
          type: values.type,
          amount_cents: values.amount_cents,
          description: values.description?.trim() || null,
          frequency: existingRule.frequency,
          day_of_month: existingRule.day_of_month,
          weekday: existingRule.weekday,
          start_date: existingRule.start_date,
          end_date: existingRule.end_date,
          is_active: existingRule.is_active,
        });
      }
    } else {
      if (repeatFrequency === 'never' || values.card_id) {
        await createMutation.mutateAsync(values);
      } else {
        const parsedDate = parseYMD(values.date);
        const dayOfMonth =
          repeatFrequency === 'weekly' ? null : parsedDate.day;
        const weekday =
          repeatFrequency === 'weekly' ? getWeekdayYMD(values.date) : null;

        await createRecurringWithFirstOccurrence.mutateAsync({
          input: {
            category_id: values.category_id,
            type: values.type,
            amount_cents: values.amount_cents,
            description: values.description?.trim() || null,
            frequency: repeatFrequency,
            day_of_month: dayOfMonth,
            weekday,
            start_date: values.date,
            end_date: repeatEndDate.trim() || null,
            is_active: 1,
          },
          firstOccurrenceDate: values.date,
        });
      }
    }

    if (willExceedBudget) {
      hapticBudgetExceeded();
    } else {
      hapticTransactionSaved();
    }

    router.back();
  };

  const onSubmit = async (values: TransactionFormData) => {
    try {
      if (isEditing && existingTx?.recurring_rule_id) {
        Alert.alert(
          'Transação Recorrente',
          'Esta transação faz parte de uma recorrência. Deseja aplicar as alterações a:',
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Só esta',
              onPress: () => executeSave(values, 'single'),
            },
            {
              text: 'Esta e as futuras',
              onPress: () => executeSave(values, 'future'),
            },
          ]
        );
        return;
      }

      await executeSave(values, 'single');
    } catch (err: any) {
      Alert.alert(
        'Erro ao salvar',
        err?.message ?? 'Não foi possível salvar a transação.'
      );
    }
  };

  const handleDelete = () => {
    if (!params.id) return;
    Alert.alert(
      'Excluir transação',
      'Deseja realmente excluir esta transação?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            await deleteMutation.mutateAsync(params.id!);
            router.back();
          },
        },
      ]
    );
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
        <Text
          style={[
            theme.typography.h1,
            { color: theme.colors.textPrimary },
          ]}
        >
          {isEditing ? 'Editar Transação' : 'Nova Transação'}
        </Text>
        {isLiquidGlass ? (
          <GlassContainer spacing={8}>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Fechar"
            >
              <GlassSurface
                interactive
                tintColor={theme.isDark ? "rgba(157, 133, 242, 0.20)" : "rgba(122, 90, 248, 0.16)"}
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
            style={[
              styles.iconBtn,
              { backgroundColor: theme.colors.surface },
            ]}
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
        <View style={styles.typeToggleRow}>
          <ClayChip
            label="Despesa"
            selected={selectedType === 'expense'}
            accentColor={theme.colors.expense}
            icon={
              <ArrowDownCircle
                size={18}
                color={
                  selectedType === 'expense'
                    ? '#FFFFFF'
                    : theme.colors.expense
                }
              />
            }
            onPress={() => setValue('type', 'expense')}
            style={styles.typeChip}
          />
          <ClayChip
            label="Receita"
            selected={selectedType === 'income'}
            accentColor={theme.colors.income}
            icon={
              <ArrowUpCircle
                size={18}
                color={
                  selectedType === 'income'
                    ? '#FFFFFF'
                    : theme.colors.income
                }
              />
            }
            onPress={() => setValue('type', 'income')}
            style={styles.typeChip}
          />
        </View>

        <ClayCard radius="xl" style={styles.formCard}>
          {isLockedPurchase ? (
            <View
              style={[
                styles.lockBanner,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <Lock size={16} color={theme.colors.primary} />
              <Text
                style={[
                  theme.typography.caption,
                  styles.lockBannerText,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Esta compra está em uma fatura já paga: valor, data e cartão não
                podem ser alterados e a compra não pode ser excluída. Para
                mudar, desfaça o pagamento da fatura.
              </Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="amount_cents"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Valor (R$)"
                isCurrency
                valueCents={value}
                onChangeCents={onChange}
                editable={!isLockedPurchase}
                errorMessage={errors.amount_cents?.message}
              />
            )}
          />

          <Text
            style={[
              theme.typography.bodySmall,
              styles.sectionLabel,
              { color: theme.colors.textSecondary },
            ]}
          >
            Categoria
          </Text>
          <View style={styles.categoriesGrid}>
            {filteredCategories.map((cat) => {
              const isSelected = selectedCategoryId === cat.id;
              return (
                <ClayChip
                  key={cat.id}
                  label={cat.name}
                  selected={isSelected}
                  accentColor={cat.color}
                  icon={
                    <DynamicIcon
                      name={cat.icon}
                      size={16}
                      color={isSelected ? '#FFFFFF' : cat.color}
                    />
                  }
                  onPress={() =>
                    setValue('category_id', cat.id, { shouldValidate: true })
                  }
                  style={styles.categoryChip}
                />
              );
            })}
          </View>
          {errors.category_id ? (
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.expense, marginBottom: 10 },
              ]}
            >
              {errors.category_id.message}
            </Text>
          ) : null}

          <Controller
            control={control}
            name="date"
            render={({ field: { value, onChange } }) => (
              <NativeDateField
                label={Platform.OS === 'ios' ? 'Data' : 'Data (AAAA-MM-DD)'}
                value={value}
                onChange={onChange}
                errorMessage={errors.date?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="description"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Descrição (opcional)"
                placeholder="Ex.: Almoço, Supermercado..."
                value={value ?? ''}
                onChangeText={onChange}
                leftIcon={
                  <FileText size={18} color={theme.colors.textSecondary} />
                }
                errorMessage={errors.description?.message}
              />
            )}
          />

          {showCardPicker ? (
            <>
              <Text
                style={[
                  theme.typography.bodySmall,
                  styles.sectionLabel,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Pagar com
              </Text>
              <View style={styles.payWithGrid}>
                <ClayChip
                  label="Conta"
                  selected={selectedCardId === null}
                  accentColor={theme.colors.primary}
                  icon={
                    <Wallet
                      size={16}
                      color={
                        selectedCardId === null
                          ? '#FFFFFF'
                          : theme.colors.primary
                      }
                    />
                  }
                  onPress={() => setValue('card_id', null)}
                  style={styles.payWithChip}
                />
                {cardOptions.map((card) => {
                  const isSelected = selectedCardId === card.id;
                  return (
                    <ClayChip
                      key={card.id}
                      label={card.archived === 1 ? `${card.name} (arquivado)` : card.name}
                      selected={isSelected}
                      accentColor={theme.colors.primary}
                      icon={
                        <CreditCardIcon
                          size={16}
                          color={isSelected ? '#FFFFFF' : theme.colors.primary}
                        />
                      }
                      onPress={() => setValue('card_id', card.id)}
                      style={styles.payWithChip}
                    />
                  );
                })}
              </View>
              {selectedCard && invoicePreview ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    theme.typography.caption,
                    styles.cardHint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Compra de {formatDateShortPtBR(selectedDate)} entra na fatura
                  de {invoicePreview.label}. O valor só sai da conta quando a
                  fatura for paga.
                </Text>
              ) : null}
              {limitCheck?.exceeds ? (
                <View style={styles.limitWarning}>
                  <AlertTriangle size={16} color={theme.colors.expenseDark} />
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[
                      theme.typography.caption,
                      styles.limitWarningText,
                      { color: theme.colors.expenseDark },
                    ]}
                  >
                    Esta compra passa do limite disponível do cartão (
                    {formatCentsToBRL(Math.max(0, limitCheck.availableCents))}{' '}
                    disponível). Você ainda pode lançá-la.
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}

          {isRecurringTx && selectedType === 'expense' && cardOptions.length > 0 ? (
            <Text
              style={[
                theme.typography.caption,
                styles.cardHint,
                { color: theme.colors.textSecondary },
              ]}
            >
              Transações recorrentes ficam sempre na conta.
            </Text>
          ) : null}

          {!isEditing && selectedCardId ? (
            <Text
              style={[
                theme.typography.caption,
                styles.cardHint,
                { color: theme.colors.textSecondary, marginTop: 12 },
              ]}
            >
              Compras no cartão não podem se repetir. Para uma despesa
              recorrente, escolha Conta.
            </Text>
          ) : null}

          {!isEditing && !selectedCardId ? (
            <>
              <Text
                style={[
                  theme.typography.bodySmall,
                  styles.sectionLabel,
                  { color: theme.colors.textSecondary, marginTop: 12 },
                ]}
              >
                Repetir
              </Text>
              <View style={styles.repeatToggleRow}>
                {(['never', 'weekly', 'monthly', 'yearly'] as const).map(
                  (freq) => {
                    const label =
                      freq === 'never'
                        ? 'Nunca'
                        : freq === 'weekly'
                        ? 'Semanal'
                        : freq === 'monthly'
                        ? 'Mensal'
                        : 'Anual';
                    const isSelected = repeatFrequency === freq;
                    return (
                      <ClayChip
                        key={freq}
                        label={label}
                        selected={isSelected}
                        accentColor={theme.colors.primary}
                        icon={
                          freq !== 'never' ? (
                            <Repeat
                              size={14}
                              color={
                                isSelected ? '#FFFFFF' : theme.colors.primary
                              }
                            />
                          ) : undefined
                        }
                        onPress={() => setRepeatFrequency(freq)}
                        style={styles.repeatChip}
                      />
                    );
                  }
                )}
              </View>

              {repeatFrequency !== 'never' ? (
                <View style={{ marginTop: 10 }}>
                  <NativeDateField
                    label="Repetir até (opcional)"
                    value={repeatEndDate}
                    onChange={setRepeatEndDate}
                  />
                </View>
              ) : null}
            </>
          ) : null}
        </ClayCard>

        <View style={styles.actionsBlock}>
          <ClayButton
            title={isEditing ? 'Salvar Alterações' : 'Adicionar Transação'}
            onPress={handleSubmit(onSubmit)}
            loading={
              isSubmitting ||
              createMutation.isPending ||
              updateMutation.isPending
            }
            disabled={isMutationPending}
            variant={selectedType === 'income' ? 'income' : 'primary'}
            size="lg"
          />

          {isEditing && !isLockedPurchase ? (
            <ClayButton
              title="Excluir Transação"
              onPress={handleDelete}
              variant="danger"
              icon={<Trash2 size={18} color="#FFFFFF" />}
              loading={deleteMutation.isPending}
              disabled={isMutationPending}
              style={{ marginTop: 12 }}
            />
          ) : null}
        </View>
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
  typeToggleRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  typeChip: {
    flex: 1,
  },
  formCard: {
    marginBottom: 20,
  },
  sectionLabel: {
    marginBottom: 8,
    marginLeft: 4,
    fontWeight: '600',
  },
  categoriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  categoryChip: {
    marginBottom: 4,
  },
  // Grade 2x2: cada chip ocupa ~metade da linha e quebra para a próxima,
  // então o rótulo nunca fica espremido, em qualquer largura ou escala de fonte.
  repeatToggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  repeatChip: {
    flexGrow: 1,
    flexBasis: '45%',
  },
  // Grade com quebra de linha: o nome do cartão nunca fica espremido.
  payWithGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  payWithChip: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 140,
  },
  cardHint: {
    marginLeft: 4,
    marginBottom: 6,
  },
  limitWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginLeft: 4,
    marginBottom: 6,
  },
  limitWarningText: {
    flex: 1,
    marginLeft: 6,
  },
  lockBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 14,
    marginBottom: 14,
  },
  lockBannerText: {
    flex: 1,
    marginLeft: 8,
  },
  actionsBlock: {
    marginTop: 4,
  },
});
