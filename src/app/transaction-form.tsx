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
  Minus,
  Plus,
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
  useCreateInstallments,
  useDeleteInstallments,
  useInstallmentGroup,
  usePurchaseLock,
  useUpdateInstallmentGroup,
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
import {
  countScopeTargets,
  formatInstallmentMark,
  getInstallmentPreview,
  InstallmentScopeKind,
  MAX_INSTALLMENTS,
  MIN_INSTALLMENTS,
} from '@/utils/installments';
import { getWeekdayYMD, parseYMD } from '@/utils/recurring';
import { getDeleteConfirmMessage } from '@/utils/recurringCard';
import {
  applyCardChange,
  applyInstallmentChange,
  applyRepeatChange,
  applyTypeChange,
  CreateChoices,
  getOccurrenceCardInfo,
  getRepeatInstallmentUi,
  getRepeatPreview,
  NOTE_RECURRING_CARD_FIXED,
  RepeatFrequency,
  resolveCreateKind,
} from '@/utils/transactionFormRules';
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
  const createInstallmentsMutation = useCreateInstallments();
  const updateInstallmentMutation = useUpdateInstallmentGroup();
  const deleteInstallmentsMutation = useDeleteInstallments();

  const [repeatFrequency, setRepeatFrequency] = useState<RepeatFrequency>('never');
  const [repeatEndDate, setRepeatEndDate] = useState<string>('');
  // Parcelamento: número de parcelas ao lançar e modo ao editar ou excluir uma parcela.
  const [installmentCount, setInstallmentCount] = useState<number>(MIN_INSTALLMENTS);
  const [installmentScope, setInstallmentScope] =
    useState<InstallmentScopeKind>('single');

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

  // Parcela de um parcelamento: o grupo diz quais parcelas estão em fatura paga.
  const groupId = existingTx?.installment_group_id ?? undefined;
  const isInstallmentTx = Boolean(groupId);
  const { data: group } = useInstallmentGroup(groupId);
  // Valor total, data e cartão só mudam no modo "todas" e sem nenhuma parcela paga.
  const canEditInstallmentMoney =
    isInstallmentTx &&
    installmentScope === 'all' &&
    Boolean(group) &&
    group!.complete &&
    !group!.any_locked;

  const isRecurringTx = Boolean(existingTx?.recurring_rule_id);
  const showCardPicker =
    selectedType === 'expense' &&
    cardOptions.length > 0 &&
    !isRecurringTx &&
    !isLockedPurchase &&
    (!isInstallmentTx || canEditInstallmentMoney);
  const selectedCard = cardOptions.find((c) => c.id === selectedCardId) ?? null;

  // Ocorrência de regra no cartão: o cartão aparece só como informação (muda pela regra).
  const occurrenceCardInfo = getOccurrenceCardInfo(existingTx, cardsList);

  // Cartão, parcelas e repetição se combinam por regras puras (testadas à parte):
  // cada toque calcula o conjunto novo e grava tudo de uma vez, sem efeitos em cascata.
  const currentChoices: CreateChoices = {
    type: selectedType,
    cardId: selectedCardId,
    installmentCount,
    repeat: repeatFrequency,
  };
  const applyChoices = (next: CreateChoices) => {
    setValue('type', next.type);
    setValue('card_id', next.cardId);
    setInstallmentCount(next.installmentCount);
    setRepeatFrequency(next.repeat);
  };
  const repeatUi = getRepeatInstallmentUi(repeatFrequency, installmentCount);
  const repeatPreview = getRepeatPreview(repeatFrequency, selectedDate);

  // Aviso (sem bloquear) quando a compra passa do limite disponível do cartão.
  // Compara o TOTAL da compra com o limite disponível.
  const amountCents = watch('amount_cents') ?? 0;
  const { data: cardOpenCents } = useCardOpenCents(
    isInstallmentTx ? undefined : selectedCard?.id,
    existingTx?.id
  );
  const limitCheck =
    selectedCard && cardOpenCents !== undefined && !isInstallmentTx
      ? checkCardLimit(selectedCard.limit_cents, cardOpenCents, amountCents)
      : null;

  // Recalculado a cada render a partir da data atual do formulário: a conta é
  // barata e assim a prévia nunca fica presa a um valor antigo.
  const invoicePreview = getInvoicePreview(selectedCard, selectedDate);

  // Prévia do parcelamento: ao lançar (N escolhido) ou ao regerar o grupo (N do grupo).
  const previewCount = isInstallmentTx
    ? group?.installments_total ?? 0
    : installmentCount;
  const installmentPreview =
    selectedCard && (!isInstallmentTx || canEditInstallmentMoney)
      ? getInstallmentPreview(selectedCard, selectedDate, amountCents, previewCount)
      : null;
  const txMonth = (selectedDate || getTodayISO()).slice(0, 7);
  const { data: monthBudgets = [] } = useBudgets(txMonth);

  const isMutationPending =
    isSubmitting ||
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    createRecurringWithFirstOccurrence.isPending ||
    updateRecurringRuleMutation.isPending ||
    createInstallmentsMutation.isPending ||
    updateInstallmentMutation.isPending ||
    deleteInstallmentsMutation.isPending;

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

  // Ao editar uma parcela, os campos mostram o valor, a data e o cartão do modo escolhido:
  // "todas" mostra o total da compra e a data original; os demais, a própria parcela.
  useEffect(() => {
    if (!existingTx || !existingTx.installment_group_id || !group) return;
    if (installmentScope === 'all' && group.complete && !group.any_locked) {
      setValue('amount_cents', group.total_cents);
      setValue('date', group.first_date ?? existingTx.date);
      setValue('card_id', group.card_id);
    } else {
      setValue('amount_cents', existingTx.amount_cents);
      setValue('date', existingTx.date);
      setValue('card_id', existingTx.card_id ?? null);
    }
  }, [existingTx, group, installmentScope, setValue]);

  // Receita é sempre na conta; compra no cartão não pode se repetir.
  useEffect(() => {
    if (selectedType === 'income' && selectedCardId) {
      setValue('card_id', null);
    }
  }, [selectedType, selectedCardId, setValue]);

  // Parcelamento só existe com cartão: sem cartão (ou com receita), volta para à vista.
  useEffect(() => {
    if ((!selectedCardId || selectedType === 'income') && installmentCount !== MIN_INSTALLMENTS) {
      setInstallmentCount(MIN_INSTALLMENTS);
    }
  }, [selectedCardId, selectedType, installmentCount]);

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

    if (isEditing && params.id && existingTx?.installment_group_id) {
      // Parcela: descrição e categoria mudam em qualquer modo; valor total, data e
      // cartão só no modo "todas" e sem parcela em fatura paga (o grupo é regerado).
      await updateInstallmentMutation.mutateAsync({
        transaction_id: params.id,
        scope: installmentScope,
        category_id: values.category_id,
        description: values.description?.trim() || null,
        money:
          canEditInstallmentMoney && values.card_id
            ? {
                total_cents: values.amount_cents,
                date: values.date,
                card_id: values.card_id,
              }
            : undefined,
      });
    } else if (isEditing && params.id) {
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
      if (values.card_id && installmentCount > MIN_INSTALLMENTS) {
        // Compra parcelada: o valor digitado é o total; grava todas as parcelas ou nenhuma.
        await createInstallmentsMutation.mutateAsync({
          card_id: values.card_id,
          category_id: values.category_id,
          description: values.description?.trim() || null,
          total_cents: values.amount_cents,
          installments: installmentCount,
          date: values.date,
        });
      } else if (
        resolveCreateKind({
          cardId: values.card_id ?? null,
          installmentCount,
          repeat: repeatFrequency,
        }) === 'single'
      ) {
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
            // Aqui a repetição nunca é "never" (resolveCreateKind já tratou esse caso)
            frequency: repeatFrequency as Exclude<RepeatFrequency, 'never'>,
            day_of_month: dayOfMonth,
            weekday,
            start_date: values.date,
            end_date: repeatEndDate.trim() || null,
            is_active: 1,
            // Despesa no cartão com repetição: a regra e a primeira ocorrência vão para o cartão
            card_id: values.type === 'expense' ? values.card_id ?? null : null,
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

  const scopeLabels: Record<InstallmentScopeKind, string> = {
    single: 'Só esta parcela',
    following: 'Esta e as seguintes',
    all: 'Todas as parcelas',
  };

  const runDeleteInstallments = async () => {
    if (!params.id) return;
    try {
      const result = await deleteInstallmentsMutation.mutateAsync({
        transaction_id: params.id,
        scope: installmentScope,
      });
      if (result.skipped > 0) {
        Alert.alert(
          'Parcelas excluídas',
          `${result.deleted} parcela(s) excluída(s). ${result.skipped} ficou(aram) de fora por estar(em) em fatura já paga.`
        );
      }
      router.back();
    } catch (err: any) {
      Alert.alert(
        'Não foi possível excluir',
        err?.message ?? 'Não foi possível excluir as parcelas.'
      );
    }
  };

  const handleDeleteInstallments = () => {
    if (!params.id || !existingTx || !group) return;
    const counts = countScopeTargets(
      group.parcels,
      existingTx.installment_no ?? 0,
      installmentScope
    );
    const parts: string[] = [];
    if (installmentScope === 'single') {
      parts.push(
        'Só esta parcela será excluída e o total do parcelamento ficará diferente.'
      );
    } else {
      parts.push(`${counts.deletable} parcela(s) serão excluídas.`);
      if (counts.skipped > 0) {
        parts.push(
          `${counts.skipped} ficará(ão) de fora por estar(em) em fatura já paga.`
        );
      }
    }
    Alert.alert(`Excluir: ${scopeLabels[installmentScope]}`, parts.join(' '), [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: runDeleteInstallments },
    ]);
  };

  const handleDelete = () => {
    if (!params.id) return;
    if (isInstallmentTx) {
      handleDeleteInstallments();
      return;
    }
    Alert.alert(
      'Excluir transação',
      getDeleteConfirmMessage(existingTx),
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
            onPress={() => applyChoices(applyTypeChange(currentChoices, 'expense'))}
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
            onPress={() => applyChoices(applyTypeChange(currentChoices, 'income'))}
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

          {isInstallmentTx && existingTx ? (
            <View style={styles.installmentBox}>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.bold },
                ]}
              >
                Parcela {formatInstallmentMark(existingTx.installment_no, existingTx.installment_total)}
                {group ? ` • Total da compra ${formatCentsToBRL(group.total_cents)}` : ''}
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  styles.sectionLabel,
                  { color: theme.colors.textSecondary, marginTop: 10 },
                ]}
              >
                Aplicar a
              </Text>
              <View style={styles.scopeGrid}>
                {(['single', 'following', 'all'] as const).map((scope) => (
                  <ClayChip
                    key={scope}
                    label={scopeLabels[scope]}
                    selected={installmentScope === scope}
                    accentColor={theme.colors.primary}
                    onPress={() => setInstallmentScope(scope)}
                    style={styles.scopeChip}
                  />
                ))}
              </View>
              <Text
                style={[
                  theme.typography.caption,
                  styles.cardHint,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {installmentScope !== 'all'
                  ? 'Neste modo só a descrição e a categoria mudam. Para mudar o valor total, a data da compra ou o cartão, escolha Todas as parcelas.'
                  : group?.any_locked
                    ? 'Há parcelas em fatura já paga, então valor, data e cartão não podem mudar. Você pode editar só a descrição e a categoria.'
                    : group && !group.complete
                      ? 'Este parcelamento tem parcelas excluídas, então valor, data e cartão não podem ser recalculados. Exclua o que restou e lance a compra de novo.'
                      : 'O valor total será dividido de novo e as datas e faturas de todas as parcelas serão recalculadas.'}
              </Text>
              <Text
                style={[
                  theme.typography.caption,
                  styles.cardHint,
                  { color: theme.colors.textSecondary },
                ]}
              >
                O número de parcelas não muda na edição. Para mudar, exclua as
                parcelas e lance a compra de novo.
              </Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="amount_cents"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label={
                  isInstallmentTx
                    ? canEditInstallmentMoney
                      ? 'Valor total da compra (R$)'
                      : 'Valor da parcela (R$)'
                    : installmentCount > MIN_INSTALLMENTS
                      ? 'Valor total da compra (R$)'
                      : 'Valor (R$)'
                }
                isCurrency
                valueCents={value}
                onChangeCents={onChange}
                editable={isInstallmentTx ? canEditInstallmentMoney : !isLockedPurchase}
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

          {isInstallmentTx && !canEditInstallmentMoney ? (
            <View style={styles.readOnlyDate}>
              <Text
                style={[
                  theme.typography.bodySmall,
                  styles.sectionLabel,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Data da parcela
              </Text>
              <Text
                style={[
                  theme.typography.body,
                  { color: theme.colors.textPrimary, marginLeft: 4 },
                ]}
              >
                {formatDateShortPtBR(selectedDate)}
              </Text>
            </View>
          ) : (
            <Controller
              control={control}
              name="date"
              render={({ field: { value, onChange } }) => (
                <NativeDateField
                  label={
                    isInstallmentTx || installmentCount > MIN_INSTALLMENTS
                      ? Platform.OS === 'ios'
                        ? 'Data da compra'
                        : 'Data da compra (AAAA-MM-DD)'
                      : Platform.OS === 'ios'
                        ? 'Data'
                        : 'Data (AAAA-MM-DD)'
                  }
                  value={value}
                  onChange={onChange}
                  errorMessage={errors.date?.message}
                />
              )}
            />
          )}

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
                {isInstallmentTx ? null : (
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
                    onPress={() => applyChoices(applyCardChange(currentChoices, null))}
                    style={styles.payWithChip}
                  />
                )}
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
                      onPress={() => applyChoices(applyCardChange(currentChoices, card.id))}
                      style={styles.payWithChip}
                    />
                  );
                })}
              </View>
              {!isEditing && selectedCard && selectedType === 'expense' ? (
                <>
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      styles.sectionLabel,
                      { color: theme.colors.textSecondary, marginTop: 8 },
                    ]}
                  >
                    Parcelas
                  </Text>
                  <View style={styles.stepperRow}>
                    <Pressable
                      onPress={() =>
                        applyChoices(
                          applyInstallmentChange(
                            currentChoices,
                            installmentCount - 1,
                            MIN_INSTALLMENTS,
                            MAX_INSTALLMENTS
                          )
                        )
                      }
                      disabled={
                        repeatUi.installmentsDisabled || installmentCount <= MIN_INSTALLMENTS
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Menos uma parcela"
                      style={[
                        styles.stepperBtn,
                        {
                          backgroundColor: theme.colors.surface,
                          opacity:
                            repeatUi.installmentsDisabled || installmentCount <= MIN_INSTALLMENTS
                              ? 0.4
                              : 1,
                        },
                      ]}
                    >
                      <Minus size={20} color={theme.colors.textPrimary} />
                    </Pressable>
                    <View style={styles.stepperValue}>
                      <Text
                        maxFontSizeMultiplier={1.8}
                        accessibilityLiveRegion="polite"
                        style={[
                          theme.typography.h3,
                          {
                            color: theme.colors.textPrimary,
                            fontFamily: theme.fontFamilies.extraBold,
                          },
                        ]}
                      >
                        {installmentCount === MIN_INSTALLMENTS
                          ? 'À vista'
                          : `${installmentCount}x`}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() =>
                        applyChoices(
                          applyInstallmentChange(
                            currentChoices,
                            installmentCount + 1,
                            MIN_INSTALLMENTS,
                            MAX_INSTALLMENTS
                          )
                        )
                      }
                      disabled={
                        repeatUi.installmentsDisabled || installmentCount >= MAX_INSTALLMENTS
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Mais uma parcela"
                      style={[
                        styles.stepperBtn,
                        {
                          backgroundColor: theme.colors.surface,
                          opacity:
                            repeatUi.installmentsDisabled || installmentCount >= MAX_INSTALLMENTS
                              ? 0.4
                              : 1,
                        },
                      ]}
                    >
                      <Plus size={20} color={theme.colors.textPrimary} />
                    </Pressable>
                  </View>
                  {repeatUi.installmentsNote ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[
                        theme.typography.caption,
                        styles.cardHint,
                        { color: theme.colors.textSecondary },
                      ]}
                    >
                      {repeatUi.installmentsNote}
                    </Text>
                  ) : null}
                </>
              ) : null}
              {installmentPreview ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    theme.typography.caption,
                    styles.cardHint,
                    { color: theme.colors.textPrimary },
                  ]}
                >
                  {installmentPreview.summary}. {installmentPreview.invoicesText}{' '}
                  Cada parcela conta no mês da sua data e o valor só sai da conta
                  quando a fatura for paga.
                </Text>
              ) : selectedCard && invoicePreview && !isInstallmentTx ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    theme.typography.caption,
                    styles.cardHint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {repeatPreview
                    ? `${repeatPreview}. A primeira ocorrência, de ${formatDateShortPtBR(selectedDate)}, entra na fatura de ${invoicePreview.label}. O valor só sai da conta quando a fatura for paga.`
                    : `Compra de ${formatDateShortPtBR(selectedDate)} entra na fatura de ${invoicePreview.label}. O valor só sai da conta quando a fatura for paga.`}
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
                    {installmentCount > MIN_INSTALLMENTS
                      ? 'O total desta compra parcelada passa do limite disponível do cartão ('
                      : repeatPreview
                        ? 'A primeira ocorrência passa do limite disponível do cartão ('
                        : 'Esta compra passa do limite disponível do cartão ('}
                    {formatCentsToBRL(Math.max(0, limitCheck.availableCents))}{' '}
                    disponível). Você ainda pode lançá-la.
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}

          {occurrenceCardInfo ? (
            <>
              <Text
                style={[
                  theme.typography.bodySmall,
                  styles.sectionLabel,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Cartão
              </Text>
              <View
                accessible
                accessibilityLabel={`Cartão ${occurrenceCardInfo.cardName}`}
                style={[styles.cardInfoRow, { backgroundColor: theme.colors.primaryLight }]}
              >
                <CreditCardIcon size={16} color={theme.colors.primary} />
                <Text
                  style={[
                    theme.typography.bodySmall,
                    {
                      color: theme.colors.textPrimary,
                      marginLeft: 8,
                      flexShrink: 1,
                      fontFamily: theme.fontFamilies.bold,
                    },
                  ]}
                >
                  {occurrenceCardInfo.archived
                    ? `${occurrenceCardInfo.cardName} (arquivado)`
                    : occurrenceCardInfo.cardName}
                </Text>
              </View>
              <Text
                style={[
                  theme.typography.caption,
                  styles.cardHint,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {NOTE_RECURRING_CARD_FIXED}
              </Text>
            </>
          ) : null}

          {!isEditing ? (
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
                        onPress={() =>
                          applyChoices(applyRepeatChange(currentChoices, freq))
                        }
                        disabled={repeatUi.repeatDisabled}
                        style={styles.repeatChip}
                      />
                    );
                  }
                )}
              </View>
              {repeatUi.repeatNote ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    theme.typography.caption,
                    styles.cardHint,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {repeatUi.repeatNote}
                </Text>
              ) : null}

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
              title={
                isInstallmentTx
                  ? `Excluir: ${scopeLabels[installmentScope]}`
                  : 'Excluir Transação'
              }
              onPress={handleDelete}
              variant="danger"
              icon={<Trash2 size={18} color="#FFFFFF" />}
              loading={deleteMutation.isPending || deleteInstallmentsMutation.isPending}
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
  cardInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 6,
  },
  // Seletor de parcelas: botões grandes de mais e menos e o valor no meio,
  // sem chips estreitos lado a lado.
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  stepperBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  installmentBox: {
    marginBottom: 14,
  },
  scopeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  scopeChip: {
    flexGrow: 1,
    flexBasis: '100%',
  },
  readOnlyDate: {
    marginBottom: 14,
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
