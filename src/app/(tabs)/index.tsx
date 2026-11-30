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
import { router, useScrollToTop } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowDownCircle,
  ArrowRight,
  ArrowUpCircle,
  CreditCard as CreditCardIcon,
  PiggyBank,
  Plus,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useBudgets,
  useDeleteTransaction,
  useGoals,
  useMonthlySummary,
  useOnboardingStatus,
  useRecurringRules,
  useTransactions,
  useUpcomingCardInvoices,
  useWindowClass,
} from '@/hooks';
import { useUIStore } from '@/store/useUIStore';
import {
  ClayButton,
  ClayCard,
  ClayEmptyState,
  ClayProgressBar,
} from '@/components/ui';
import { MonthSelector } from '@/components/MonthSelector';
import { TransactionRow } from '@/components/TransactionRow';
import { formatCentsToBRL } from '@/utils/currency';
import {
  calculateBudgetProgress,
  calculateGoalProgress,
} from '@/utils/progress';
import { DynamicIcon } from '@/utils/icons';
import { formatDateShortPtBR, getTodayISO } from '@/utils/date';
import { buildUpcomingBills } from '@/utils/upcomingBills';

export default function HomeScreen() {
  const theme = useAppTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef as any);
  const { selectedMonth, setSelectedMonth } = useUIStore();
  const { isRegular, maxContentWidth, columnGap } = useWindowClass();

  const { data: onboardingDone, isLoading: checkingOnboarding } =
    useOnboardingStatus();

  useEffect(() => {
    if (!checkingOnboarding && onboardingDone === false) {
      router.replace('/onboarding');
    }
  }, [checkingOnboarding, onboardingDone]);

  const { data: summary } = useMonthlySummary(selectedMonth);
  const { data: budgets = [] } = useBudgets(selectedMonth);
  const { data: recentTransactions = [] } = useTransactions({
    month: selectedMonth,
    limit: 5,
    // Parcelas futuras não são "últimas" transações: ainda vão acontecer.
    hideFutureInstallmentsAfter: getTodayISO(),
  });
  const { data: goals = [] } = useGoals();
  const { data: recurringRules = [] } = useRecurringRules();
  const { data: upcomingInvoices = [] } = useUpcomingCardInvoices();
  const deleteTransactionMutation = useDeleteTransaction();

  // Faturas (a vencer e vencidas não pagas) e ocorrências ainda não geradas,
  // sem repetir nada que já virou transação. A montagem fica em buildUpcomingBills.
  const upcomingBills = useMemo(
    () =>
      buildUpcomingBills({
        today: getTodayISO(),
        invoices: upcomingInvoices,
        rules: recurringRules,
      }),
    [recurringRules, upcomingInvoices]
  );

  const totalBudgetLimit = budgets.reduce((acc, b) => acc + b.limit_cents, 0);
  const totalBudgetSpent = budgets.reduce((acc, b) => acc + b.spent_cents, 0);
  const budgetProgress = calculateBudgetProgress(
    totalBudgetSpent,
    totalBudgetLimit
  );

  const heroSection = (
    <ClayCard variant="primary" radius="xxl" style={styles.heroCard}>
      <View style={styles.heroTopRow}>
        <View style={styles.walletLabelRow}>
          <Wallet size={18} color="#E6DEFF" />
          <Text
            style={[
              theme.typography.bodySmall,
              { color: '#E6DEFF', marginLeft: 8 },
            ]}
          >
            Saldo Disponível em Conta
          </Text>
        </View>
        {(summary?.total_saved_in_goals_cents ?? 0) > 0 ? (
          <View style={styles.savedMiniTag}>
            <PiggyBank size={13} color="#FFFFFF" />
            <Text
              style={[
                theme.typography.caption,
                { color: '#FFFFFF', marginLeft: 4 },
              ]}
            >
              Guardado:{' '}
              {formatCentsToBRL(summary?.total_saved_in_goals_cents ?? 0)}
            </Text>
          </View>
        ) : null}
      </View>

      <Text
        maxFontSizeMultiplier={2.0}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        numberOfLines={1}
        accessibilityLabel={`Saldo disponível em conta: ${formatCentsToBRL(
          summary?.available_account_cents ?? 0
        )}`}
        style={[theme.typography.hero, { color: '#FFFFFF', marginTop: 4 }]}
      >
        {formatCentsToBRL(summary?.available_account_cents ?? 0)}
      </Text>

      <View style={styles.quickActionRow}>
        <Pressable
          onPress={() =>
            router.push({
              pathname: '/transaction-form',
              params: { initialType: 'income' },
            })
          }
          accessibilityRole="button"
          accessibilityLabel="Adicionar receita"
          style={styles.quickPill}
        >
          <ArrowUpCircle size={18} color="#B8F7D8" />
          <View style={{ marginLeft: 8, flexShrink: 1 }}>
            <Text style={[theme.typography.caption, { color: '#E6DEFF' }]}>
              Receitas
            </Text>
            <Text
              maxFontSizeMultiplier={2.0}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              numberOfLines={1}
              accessibilityLabel={`Receitas do mês: ${formatCentsToBRL(
                summary?.total_income_cents ?? 0
              )}`}
              style={[
                theme.typography.bodySmall,
                {
                  color: '#FFFFFF',
                  fontFamily: theme.fontFamilies.extraBold,
                },
              ]}
            >
              {formatCentsToBRL(summary?.total_income_cents ?? 0)}
            </Text>
          </View>
        </Pressable>

        <Pressable
          onPress={() =>
            router.push({
              pathname: '/transaction-form',
              params: { initialType: 'expense' },
            })
          }
          accessibilityRole="button"
          accessibilityLabel="Adicionar despesa"
          style={styles.quickPill}
        >
          <ArrowDownCircle size={18} color="#FFD1D1" />
          <View style={{ marginLeft: 8, flexShrink: 1 }}>
            <Text style={[theme.typography.caption, { color: '#E6DEFF' }]}>
              Despesas
            </Text>
            <Text
              maxFontSizeMultiplier={2.0}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              numberOfLines={1}
              accessibilityLabel={`Despesas do mês: ${formatCentsToBRL(
                summary?.total_expense_cents ?? 0
              )}`}
              style={[
                theme.typography.bodySmall,
                {
                  color: '#FFFFFF',
                  fontFamily: theme.fontFamilies.extraBold,
                },
              ]}
            >
              {formatCentsToBRL(summary?.total_expense_cents ?? 0)}
            </Text>
          </View>
        </Pressable>
      </View>

      {(summary?.card_expense_cents ?? 0) > 0 ? (
        <Text
          style={[
            theme.typography.caption,
            { color: '#E6DEFF', marginTop: 10 },
          ]}
        >
          As despesas do mês incluem{' '}
          {formatCentsToBRL(summary?.card_expense_cents ?? 0)} no cartão, que
          só saem da conta quando a fatura for paga. O saldo em conta só
          desconta as faturas já pagas.
        </Text>
      ) : null}
      {(summary?.card_payments_cents ?? 0) > 0 ? (
        <Text
          style={[
            theme.typography.caption,
            { color: '#E6DEFF', marginTop: 6 },
          ]}
        >
          Faturas pagas no mês: {formatCentsToBRL(summary?.card_payments_cents ?? 0)}
          , já descontadas do saldo em conta.
        </Text>
      ) : null}
    </ClayCard>
  );

  const upcomingSection = (
    <View style={{ marginBottom: 18 }}>
      <View style={styles.sectionHeader}>
        <Text
          accessibilityRole="header"
          style={[theme.typography.h3, { color: theme.colors.textPrimary }]}
        >
          Próximas Contas
        </Text>
        <Pressable
          onPress={() => router.push('/(tabs)/more/recurring' as any)}
          accessibilityRole="button"
          accessibilityLabel="Ver todas as regras recorrentes"
          style={styles.seeAllBtn}
        >
          <Text
            style={[theme.typography.caption, { color: theme.colors.primary }]}
          >
            Ver regras
          </Text>
          <ArrowRight
            size={14}
            color={theme.colors.primary}
            style={{ marginLeft: 4 }}
          />
        </Pressable>
      </View>

      {upcomingBills.length === 0 ? (
        <ClayCard
          variant="subtle"
          radius="xl"
          onPress={() => router.push('/(tabs)/more/recurring' as any)}
        >
          <Text
            style={[
              theme.typography.body,
              {
                color: theme.colors.textPrimary,
                fontFamily: theme.fontFamilies.bold,
              },
            ]}
          >
            Nenhuma conta nos próximos 30 dias
          </Text>
          <Text
            style={[
              theme.typography.bodySmall,
              { color: theme.colors.textSecondary, marginTop: 2 },
            ]}
          >
            Cadastre despesas e receitas fixas para acompanhar previsões.
          </Text>
        </ClayCard>
      ) : (
        <ClayCard radius="xl" style={{ padding: 12 }}>
          {upcomingBills.map((bill, index) => {
            const isIncome = bill.type === 'income';
            const invoiceTarget = bill.invoice;
            return (
              <Pressable
                key={bill.key}
                // Fatura abre a tela dela; ocorrência de regra abre a regra
                onPress={() =>
                  invoiceTarget
                    ? router.push({
                        pathname: '/(tabs)/more/cards/[id]/invoice',
                        params: {
                          id: invoiceTarget.cardId,
                          month: invoiceTarget.invoiceMonth,
                        },
                      } as any)
                    : router.push({
                        pathname: '/(tabs)/more/recurring',
                        params: { ruleId: bill.ruleId },
                      } as any)
                }
                accessibilityRole="button"
                accessibilityLabel={
                  invoiceTarget
                    ? `${bill.title}, ${bill.overdue ? 'vencida, venceu' : 'vence'} em ${formatDateShortPtBR(
                        bill.date
                      )}, ${formatCentsToBRL(bill.amount_cents)}. Toque para abrir a fatura.`
                    : `${bill.title}, ${formatDateShortPtBR(bill.date)}, ${formatCentsToBRL(
                        bill.amount_cents
                      )}${bill.note ? `, ${bill.note}` : ''}. Toque para abrir a regra.`
                }
                style={[
                  styles.upcomingRow,
                  index > 0
                    ? {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: 'rgba(0,0,0,0.06)',
                        paddingTop: 10,
                        marginTop: 10,
                      }
                    : null,
                ]}
              >
                <View
                  style={[
                    styles.goalMiniIcon,
                    { backgroundColor: `${bill.color}24` },
                  ]}
                >
                  {bill.isCard ? (
                    <CreditCardIcon size={18} color={bill.color} />
                  ) : (
                    <DynamicIcon name={bill.icon} size={18} color={bill.color} />
                  )}
                </View>

                {/* Os textos quebram em até duas linhas: nada de reticências no meio da palavra */}
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text
                    numberOfLines={2}
                    style={[
                      theme.typography.body,
                      {
                        color: theme.colors.textPrimary,
                        fontFamily: theme.fontFamilies.bold,
                      },
                    ]}
                  >
                    {bill.title}
                  </Text>
                  {bill.overdue ? (
                    <View
                      style={[
                        styles.overduePill,
                        { backgroundColor: `${theme.colors.expense}22` },
                      ]}
                    >
                      <Text
                        style={[
                          theme.typography.caption,
                          {
                            color: theme.colors.expenseDark,
                            fontFamily: theme.fontFamilies.bold,
                          },
                        ]}
                      >
                        Vencida
                      </Text>
                    </View>
                  ) : null}
                  <Text
                    numberOfLines={2}
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {bill.subtitle}
                  </Text>
                  {bill.note ? (
                    <Text
                      numberOfLines={2}
                      style={[
                        theme.typography.caption,
                        { color: theme.colors.textSecondary },
                      ]}
                    >
                      {bill.note}
                    </Text>
                  ) : null}
                </View>

                <Text
                  style={[
                    theme.typography.body,
                    {
                      flexShrink: 0,
                      color: isIncome
                        ? theme.colors.incomeDark
                        : theme.colors.expenseDark,
                      fontFamily: theme.fontFamilies.extraBold,
                    },
                  ]}
                >
                  {isIncome ? '+ ' : '- '}
                  {formatCentsToBRL(bill.amount_cents)}
                </Text>
              </Pressable>
            );
          })}
        </ClayCard>
      )}
    </View>
  );

  const budgetSection = (
    <View>
      <View style={styles.sectionHeader}>
        <Text
          accessibilityRole="header"
          style={[theme.typography.h3, { color: theme.colors.textPrimary }]}
        >
          Orçamento em Andamento
        </Text>
        <Pressable
          onPress={() => router.navigate('/(tabs)/budgets')}
          accessibilityRole="button"
          accessibilityLabel="Ver todos os orçamentos"
          style={styles.seeAllBtn}
        >
          <Text
            style={[theme.typography.caption, { color: theme.colors.primary }]}
          >
            Ver todos
          </Text>
          <ArrowRight
            size={14}
            color={theme.colors.primary}
            style={{ marginLeft: 4 }}
          />
        </Pressable>
      </View>

      {budgets.length === 0 ? (
        <ClayCard
          variant="subtle"
          radius="xl"
          onPress={() => router.navigate('/(tabs)/budgets')}
          style={{ marginBottom: 18 }}
        >
          <Text
            style={[
              theme.typography.body,
              {
                color: theme.colors.textPrimary,
                fontFamily: theme.fontFamilies.bold,
              },
            ]}
          >
            Nenhum limite definido neste mês
          </Text>
          <Text
            style={[
              theme.typography.bodySmall,
              { color: theme.colors.textSecondary, marginTop: 2 },
            ]}
          >
            Toque aqui para planejar seus gastos por categoria.
          </Text>
        </ClayCard>
      ) : (
        <ClayCard
          radius="xl"
          onPress={() => router.navigate('/(tabs)/budgets')}
          style={{ marginBottom: 18 }}
        >
          <View style={styles.budgetRowTop}>
            <Text
              style={[
                theme.typography.body,
                {
                  color: theme.colors.textPrimary,
                  fontFamily: theme.fontFamilies.bold,
                },
              ]}
            >
              {formatCentsToBRL(totalBudgetSpent)} gastos
            </Text>
            <Text
              style={[
                theme.typography.bodySmall,
                { color: theme.colors.textSecondary },
              ]}
            >
              de {formatCentsToBRL(totalBudgetLimit)} ({budgetProgress.percentage}
              %)
            </Text>
          </View>
          <ClayProgressBar
            percentage={budgetProgress.percentage}
            alertLevel={budgetProgress.alertLevel}
            style={{ marginTop: 10 }}
          />
        </ClayCard>
      )}
    </View>
  );

  const goalsSection = (
    <View>
      <View style={styles.sectionHeader}>
        <Text
          accessibilityRole="header"
          style={[theme.typography.h3, { color: theme.colors.textPrimary }]}
        >
          Meus Cofrinhos
        </Text>
        <Pressable
          onPress={() => router.navigate('/(tabs)/more/goals')}
          accessibilityRole="button"
          accessibilityLabel="Gerenciar metas e cofrinhos"
          style={styles.seeAllBtn}
        >
          <Text
            style={[theme.typography.caption, { color: theme.colors.primary }]}
          >
            Gerenciar
          </Text>
          <ArrowRight
            size={14}
            color={theme.colors.primary}
            style={{ marginLeft: 4 }}
          />
        </Pressable>
      </View>

      {goals.length === 0 ? (
        <ClayCard
          variant="subtle"
          radius="xl"
          onPress={() => router.push('/goal-form')}
          style={{ marginBottom: 18 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View
              style={[
                styles.goalMiniIcon,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <PiggyBank size={20} color={theme.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  theme.typography.body,
                  {
                    color: theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.bold,
                  },
                ]}
              >
                Criar primeiro cofrinho
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Guarde dinheiro para seus objetivos
              </Text>
            </View>
          </View>
        </ClayCard>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.goalsHorizontal}
        >
          {goals.slice(0, 4).map((goal) => {
            const prog = calculateGoalProgress(
              goal.current_cents,
              goal.target_cents
            );
            return (
              <ClayCard
                key={goal.id}
                radius="xl"
                onPress={() =>
                  router.push({
                    pathname: '/goal-detail',
                    params: { id: goal.id },
                  })
                }
                style={styles.goalShortcutCard}
              >
                <View style={styles.goalShortcutHeader}>
                  <View
                    style={[
                      styles.goalMiniIcon,
                      { backgroundColor: theme.colors.primaryLight },
                    ]}
                  >
                    <DynamicIcon
                      name={goal.icon}
                      size={18}
                      color={theme.colors.primary}
                    />
                  </View>
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.primaryDark },
                    ]}
                  >
                    {prog.percentage}%
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    theme.typography.h3,
                    { color: theme.colors.textPrimary, marginTop: 6 },
                  ]}
                >
                  {goal.name}
                </Text>
                <Text
                  style={[
                    theme.typography.bodySmall,
                    {
                      color: theme.colors.textSecondary,
                      marginBottom: 8,
                    },
                  ]}
                >
                  {formatCentsToBRL(prog.currentCents)}
                </Text>
                <ClayProgressBar percentage={prog.percentage} height={10} />
              </ClayCard>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const recentTransactionsSection = (
    <View>
      <View style={styles.sectionHeader}>
        <Text
          accessibilityRole="header"
          style={[theme.typography.h3, { color: theme.colors.textPrimary }]}
        >
          Últimas Transações
        </Text>
        <Pressable
          onPress={() => router.navigate('/(tabs)/transactions')}
          accessibilityRole="button"
          accessibilityLabel="Ver histórico completo de transações"
          style={styles.seeAllBtn}
        >
          <Text
            style={[theme.typography.caption, { color: theme.colors.primary }]}
          >
            Ver histórico
          </Text>
          <ArrowRight
            size={14}
            color={theme.colors.primary}
            style={{ marginLeft: 4 }}
          />
        </Pressable>
      </View>

      {recentTransactions.length === 0 ? (
        <>
          <ClayEmptyState
            title="Sem movimentações neste mês"
            description="Registre suas receitas e despesas para acompanhar seu saldo em tempo real."
            actionLabel="Registrar Transação"
            onAction={() => router.push('/transaction-form')}
          />
          <Pressable
            onPress={() => router.push('/(tabs)/more/how-to' as any)}
            accessibilityRole="link"
            accessibilityLabel="Abrir o guia Como usar o Guardô"
            style={styles.howToLink}
          >
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.primary },
              ]}
            >
              Primeira vez por aqui? Veja como usar o Guardô
            </Text>
          </Pressable>
        </>
      ) : (
        recentTransactions.map((tx) => (
          <TransactionRow
            key={tx.id}
            transaction={tx}
            onPress={() =>
              router.push({
                pathname: '/transaction-form',
                params: { id: tx.id },
              })
            }
            onEdit={() =>
              router.push({
                pathname: '/transaction-form',
                params: { id: tx.id },
              })
            }
            onDelete={() =>
              tx.installment_group_id
                ? // Parcela: a tela de edição pergunta se é só esta, esta e as seguintes ou todas
                  router.push({
                    pathname: '/transaction-form',
                    params: { id: tx.id },
                  })
                : deleteTransactionMutation.mutate(tx.id, {
                onError: (err: any) =>
                  Alert.alert(
                    'Não foi possível excluir',
                    err?.message ?? 'Não foi possível excluir a transação.'
                  ),
              })
            }
          />
        ))
      )}
    </View>
  );

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? ['top', 'left', 'right'] : ['top']}
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.contentWrapper,
            maxContentWidth
              ? { maxWidth: maxContentWidth, alignSelf: 'center' }
              : null,
          ]}
        >
          <View style={styles.topHeader}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <View style={styles.brandBadge}>
                <Sparkles size={14} color={theme.colors.primary} />
                <Text
                  style={[
                    theme.typography.caption,
                    { color: theme.colors.primary, marginLeft: 4 },
                  ]}
                >
                  Guardô • 100% Local
                </Text>
              </View>
              <Text
                accessibilityRole="header"
                style={[
                  theme.typography.h1,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Visão Geral
              </Text>
            </View>

            <ClayButton
              title="Nova"
              size="sm"
              icon={<Plus size={16} color="#FFFFFF" />}
              onPress={() => router.push('/transaction-form')}
            />
          </View>

          <MonthSelector
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
          />

          {isRegular ? (
            <View style={[styles.regularColumnsRow, { gap: columnGap }]}>
              <View style={styles.regularColumn}>
                {heroSection}
                {upcomingSection}
                {budgetSection}
              </View>
              <View style={styles.regularColumn}>
                {goalsSection}
                {recentTransactionsSection}
              </View>
            </View>
          ) : (
            <>
              {heroSection}
              {upcomingSection}
              {budgetSection}
              {goalsSection}
              {recentTransactionsSection}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    minWidth: 130,
    minHeight: 48,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 110,
  },
  contentWrapper: {
    width: '100%',
  },
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  overduePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 8,
    marginVertical: 2,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 14,
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  regularColumnsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  regularColumn: {
    flex: 1,
    minWidth: 130,
    minHeight: 48,
  },
  heroCard: {
    marginBottom: 20,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  walletLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  savedMiniTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
    flexWrap: 'wrap',
  },
  quickPill: {
    flex: 1,
    minWidth: 130,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 18,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  howToLink: {
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
  },
  budgetRowTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  goalsHorizontal: {
    gap: 12,
    paddingBottom: 18,
  },
  goalShortcutCard: {
    width: 195,
  },
  goalShortcutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  goalMiniIcon: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
});
