import React, { useMemo, useRef } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useScrollToTop } from 'expo-router';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Plus,
  Receipt,
  Search,
  Wallet,
  X,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useCardPaymentsInMonth,
  useCategories,
  useDeleteTransaction,
  useLiquidGlass,
  useTransactions,
  useWindowClass,
} from '@/hooks';
import { useUIStore } from '@/store/useUIStore';
import {
  ClayButton,
  ClayCard,
  ClayChip,
  ClayEmptyState,
  ClayInput,
  ClayLoadingState,
  GlassContainer,
  GlassSurface,
} from '@/components/ui';
import { MonthSelector } from '@/components/MonthSelector';
import { CardPaymentRow } from '@/components/CardPaymentRow';
import { TransactionRow } from '@/components/TransactionRow';
import { formatDaySectionHeader, formatMonthYearPtBR } from '@/utils/date';
import { formatCentsToBRL } from '@/utils/currency';
import { DynamicIcon } from '@/utils/icons';
import {
  buildDaySections,
  computeListTotals,
  filterCardPayments,
  ListDaySection,
  ListEntry,
  shouldShowCardPayments,
} from '@/utils/transactionList';

/**
 * Dia da lista. O total do dia é o movimento da conta: receitas, menos despesas
 * da conta, menos pagamentos de fatura. Compras no cartão não entram.
 */
interface DaySection extends ListDaySection {
  title: string;
}

export default function TransactionsScreen() {
  const theme = useAppTheme();
  const isLiquidGlass = useLiquidGlass();
  const { isRegular, maxContentWidth, columnGap } = useWindowClass();
  const insets = useSafeAreaInsets();
  const sectionListRef = useRef<SectionList<ListEntry, DaySection>>(null);
  useScrollToTop(sectionListRef as any);
  const {
    selectedMonth,
    setSelectedMonth,
    filterType,
    setFilterType,
    filterCategoryId,
    setFilterCategoryId,
    searchQuery,
    setSearchQuery,
  } = useUIStore();

  const { data: categories = [] } = useCategories(
    filterType === 'all' ? undefined : filterType
  );
  const deleteTransactionMutation = useDeleteTransaction();

  const {
    data: transactions = [],
    isLoading,
    isError,
  } = useTransactions({
    month: selectedMonth,
    type: filterType === 'all' ? undefined : filterType,
    categoryId: filterCategoryId,
    search: searchQuery,
  });

  // Pagamentos de fatura só aparecem em "Todos" e sem categoria escolhida.
  const showPayments = shouldShowCardPayments({
    type: filterType,
    categoryId: filterCategoryId,
  });
  const { data: monthPayments = [] } = useCardPaymentsInMonth(
    selectedMonth,
    showPayments
  );
  const payments = useMemo(
    () =>
      filterCardPayments(monthPayments, {
        type: filterType,
        categoryId: filterCategoryId,
        search: searchQuery,
      }),
    [monthPayments, filterType, filterCategoryId, searchQuery]
  );

  const sections = useMemo<DaySection[]>(
    () =>
      buildDaySections(transactions, payments).map((section) => ({
        ...section,
        title: formatDaySectionHeader(section.date),
      })),
    [transactions, payments]
  );

  const monthTotals = useMemo(
    () => computeListTotals(transactions, payments),
    [transactions, payments]
  );

  const openInvoice = (cardId: string, invoiceMonth: string) => {
    router.push({
      pathname: '/(tabs)/more/cards/[id]/invoice',
      params: { id: cardId, month: invoiceMonth },
    } as any);
  };

  const filterAndListColumn = (
    <View style={styles.listColumn}>
      <ClayInput
        placeholder="Buscar por descrição ou categoria..."
        value={searchQuery}
        onChangeText={setSearchQuery}
        leftIcon={<Search size={18} color={theme.colors.textSecondary} />}
        rightElement={
          searchQuery ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Limpar busca"
            >
              <X size={18} color={theme.colors.textSecondary} />
            </Pressable>
          ) : undefined
        }
        containerStyle={{ marginBottom: 10 }}
      />

      <View style={styles.filterBlock}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
        >
          <ClayChip
            label="Todos"
            selected={filterType === 'all'}
            onPress={() => setFilterType('all')}
            style={styles.chip}
          />
          <ClayChip
            label="Despesas"
            selected={filterType === 'expense'}
            accentColor={theme.colors.expense}
            onPress={() => setFilterType('expense')}
            style={styles.chip}
          />
          <ClayChip
            label="Receitas"
            selected={filterType === 'income'}
            accentColor={theme.colors.income}
            onPress={() => setFilterType('income')}
            style={styles.chip}
          />
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
        >
          <ClayChip
            label="Todas categorias"
            selected={filterCategoryId === null}
            onPress={() => setFilterCategoryId(null)}
            style={styles.chip}
          />
          {categories.map((cat) => {
            const selected = filterCategoryId === cat.id;
            return (
              <ClayChip
                key={cat.id}
                label={cat.name}
                selected={selected}
                accentColor={cat.color}
                icon={
                  <DynamicIcon
                    name={cat.icon}
                    size={14}
                    color={selected ? '#FFFFFF' : cat.color}
                  />
                }
                onPress={() =>
                  setFilterCategoryId(selected ? null : cat.id)
                }
                style={styles.chip}
              />
            );
          })}
        </ScrollView>
      </View>

      {isLoading ? (
        <ClayLoadingState message="Carregando transações..." />
      ) : isError ? (
        <ClayEmptyState
          title="Erro ao carregar"
          description="Não foi possível consultar suas transações locais."
        />
      ) : sections.length === 0 ? (
        <ClayEmptyState
          icon={<Receipt size={26} color={theme.colors.primary} />}
          title="Nenhuma transação encontrada"
          description="Adicione sua primeira receita ou despesa neste mês ou ajuste os filtros."
          actionLabel="Nova Transação"
          onAction={() => router.push('/transaction-form')}
        />
      ) : (
        <SectionList
          ref={sectionListRef}
          sections={sections}
          keyExtractor={(item) => `${item.kind}_${item.id}`}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[
            styles.listContent,
            isRegular
              ? { paddingBottom: Math.max(insets.bottom + 40, 60) }
              : null,
          ]}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text
                style={[
                  theme.typography.caption,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {section.title}
              </Text>
              {section.hasAccountMovement ? (
                <Text
                  style={[
                    theme.typography.caption,
                    {
                      color:
                        section.totalDayCents >= 0
                          ? theme.colors.incomeDark
                          : theme.colors.expenseDark,
                    },
                  ]}
                >
                  {section.totalDayCents >= 0 ? '+' : ''}
                  {formatCentsToBRL(section.totalDayCents)}
                </Text>
              ) : null}
            </View>
          )}
          renderItem={({ item: entry }) => {
            if (entry.kind === 'payment') {
              // Sem deslizar para excluir: desfazer o pagamento fica só na tela da fatura.
              return (
                <CardPaymentRow
                  payment={entry.payment}
                  onPress={() =>
                    openInvoice(entry.payment.card_id, entry.payment.invoice_month)
                  }
                />
              );
            }
            const item = entry.tx;
            return (
              <TransactionRow
                transaction={item}
                onPress={() =>
                  router.push({
                    pathname: '/transaction-form',
                    params: { id: item.id },
                  })
                }
                onEdit={() =>
                  router.push({
                    pathname: '/transaction-form',
                    params: { id: item.id },
                  })
                }
                onDelete={() =>
                  item.installment_group_id
                    ? // Parcela: a tela de edição pergunta se é só esta, esta e as seguintes ou todas
                      router.push({
                        pathname: '/transaction-form',
                        params: { id: item.id },
                      })
                    : deleteTransactionMutation.mutate(item.id, {
                        onError: (err: any) =>
                          Alert.alert(
                            'Não foi possível excluir',
                            err?.message ?? 'Não foi possível excluir a transação.'
                          ),
                      })
                }
              />
            );
          }}
        />
      )}
    </View>
  );

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? ['top', 'left', 'right'] : ['top']}
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
    >
      {/*
        Escolha de integração com NativeTabs no iOS (doc Expo Router v58):
        Como a SectionList fica abaixo do cabeçalho fixo (MonthSelector, busca e chips horizontais),
        optamos por `disableTransparentOnScrollEdge` no Trigger "transactions" em `_layout.ios.tsx`
        combinado com `collapsable={false}` no container, `contentInsetAdjustmentBehavior="automatic"`
        e `useScrollToTop(sectionListRef)` para manter filtros fixos no topo e scroll-to-top ao tocar na aba ativa.
      */}
      <View
        style={[
          styles.container,
          maxContentWidth
            ? { maxWidth: maxContentWidth, width: '100%', alignSelf: 'center' }
            : null,
        ]}
        collapsable={false}
      >
        <View style={styles.headerRow}>
          <Text
            accessibilityRole="header"
            style={[theme.typography.h1, { color: theme.colors.textPrimary }]}
          >
            Transações
          </Text>
        </View>

        <MonthSelector
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
        />

        {isRegular ? (
          <View style={[styles.regularSplitRow, { gap: columnGap }]}>
            {filterAndListColumn}

            <View style={styles.summarySidePanel}>
              <ClayCard variant="primary" radius="xl" style={styles.summaryHero}>
                <View style={styles.summaryTitleRow}>
                  <Wallet size={18} color="#E6DEFF" />
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      { color: '#E6DEFF', marginLeft: 8 },
                    ]}
                  >
                    Resumo • {formatMonthYearPtBR(selectedMonth)}
                  </Text>
                </View>
                <Text
                  maxFontSizeMultiplier={2.0}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  numberOfLines={1}
                  style={[
                    theme.typography.h1,
                    { color: '#FFFFFF', marginTop: 6 },
                  ]}
                >
                  {monthTotals.netCents >= 0 ? '+' : ''}
                  {formatCentsToBRL(monthTotals.netCents)}
                </Text>
                <Text
                  style={[
                    theme.typography.caption,
                    { color: '#E6DEFF', marginTop: 4 },
                  ]}
                >
                  {transactions.length + payments.length} lançamento(s) em{' '}
                  {sections.length} dia(s)
                </Text>
                {monthTotals.cardCents > 0 || monthTotals.paymentsCents > 0 ? (
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: '#E6DEFF', marginTop: 4 },
                    ]}
                  >
                    Saldo da conta: não inclui as compras no cartão e desconta
                    as faturas pagas.
                  </Text>
                ) : null}
              </ClayCard>

              <ClayCard radius="xl" style={styles.summaryBreakdownCard}>
                <View style={styles.breakdownItem}>
                  <View style={styles.breakdownLeft}>
                    <ArrowUpCircle size={18} color={theme.colors.incomeDark} />
                    <Text
                      style={[
                        theme.typography.bodySmall,
                        { color: theme.colors.textSecondary, marginLeft: 8 },
                      ]}
                    >
                      Receitas filtradas
                    </Text>
                  </View>
                  <Text
                    style={[
                      theme.typography.body,
                      {
                        color: theme.colors.incomeDark,
                        fontFamily: theme.fontFamilies.extraBold,
                      },
                    ]}
                  >
                    + {formatCentsToBRL(monthTotals.incomeCents)}
                  </Text>
                </View>

                <View style={styles.breakdownDivider} />

                <View style={styles.breakdownItem}>
                  <View style={styles.breakdownLeft}>
                    <ArrowDownCircle
                      size={18}
                      color={theme.colors.expenseDark}
                    />
                    <Text
                      style={[
                        theme.typography.bodySmall,
                        { color: theme.colors.textSecondary, marginLeft: 8 },
                      ]}
                    >
                      Despesas filtradas
                    </Text>
                  </View>
                  <Text
                    style={[
                      theme.typography.body,
                      {
                        color: theme.colors.expenseDark,
                        fontFamily: theme.fontFamilies.extraBold,
                      },
                    ]}
                  >
                    - {formatCentsToBRL(monthTotals.expenseCents)}
                  </Text>
                </View>

                {monthTotals.cardCents > 0 ? (
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.textSecondary, marginTop: 8 },
                    ]}
                  >
                    Inclui {formatCentsToBRL(monthTotals.cardCents)} no cartão,
                    que só sai da conta quando a fatura for paga.
                  </Text>
                ) : null}
                {monthTotals.paymentsCents > 0 ? (
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.textSecondary, marginTop: 8 },
                    ]}
                  >
                    Faturas pagas: {formatCentsToBRL(monthTotals.paymentsCents)}
                    . Já descontadas do saldo e não contam como despesa.
                  </Text>
                ) : null}

                <ClayButton
                  title="Nova Transação"
                  size="sm"
                  icon={<Plus size={16} color="#FFFFFF" />}
                  onPress={() => router.push('/transaction-form')}
                  style={{ marginTop: 14 }}
                />
              </ClayCard>
            </View>
          </View>
        ) : (
          filterAndListColumn
        )}

        {isLiquidGlass ? (
          <GlassContainer
            spacing={12}
            style={[
              styles.fabPosition,
              {
                right: Math.max(insets.right + 22, 22),
                bottom: isRegular
                  ? Math.max(insets.bottom + 22, 34)
                  : Math.max(insets.bottom + 64, 90),
              },
            ]}
          >
            <Pressable
              onPress={() => router.push('/transaction-form')}
              accessibilityRole="button"
              accessibilityLabel="Nova transação"
            >
              <GlassSurface
                interactive
                tintColor={theme.colors.primaryDark}
                borderRadius={theme.radii.pill}
                style={styles.fabGlass}
              >
                <Plus size={28} color="#FFFFFF" strokeWidth={2.8} />
              </GlassSurface>
            </Pressable>
          </GlassContainer>
        ) : (
          <Pressable
            onPress={() => router.push('/transaction-form')}
            accessibilityRole="button"
            accessibilityLabel="Nova transação"
            style={[
              styles.fab,
              theme.shadows.lg,
              {
                backgroundColor: theme.colors.primary,
                right:
                  Platform.OS === 'ios'
                    ? Math.max(insets.right + 22, 22)
                    : 22,
                borderRadius: theme.radii.pill,
                bottom:
                  Platform.OS === 'ios'
                    ? isRegular
                      ? Math.max(insets.bottom + 22, 34)
                      : Math.max(insets.bottom + 64, 90)
                    : 22,
              },
            ]}
          >
            <Plus size={28} color="#FFFFFF" strokeWidth={2.8} />
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
    paddingHorizontal: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 12,
  },
  regularSplitRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  listColumn: {
    flex: 1.4,
  },
  summarySidePanel: {
    flex: 0.95,
    maxWidth: 340,
  },
  summaryHero: {
    marginBottom: 12,
  },
  summaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryBreakdownCard: {
    marginBottom: 12,
  },
  breakdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    flexWrap: 'wrap',
    gap: 6,
  },
  breakdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breakdownDivider: {
    height: 1,
    backgroundColor: 'rgba(122, 90, 248, 0.12)',
    marginVertical: 10,
  },
  filterBlock: {
    marginBottom: 6,
  },
  chipsScroll: {
    gap: 8,
    paddingBottom: 8,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
  },
  listContent: {
    paddingBottom: 110,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginTop: 4,
  },
  fabPosition: {
    position: 'absolute',
    right: 22,
  },
  fabGlass: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    position: 'absolute',
    right: 22,
    bottom: 22,
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderBottomWidth: 3.5,
    borderRightWidth: 3.5,
    borderTopColor: 'rgba(255,255,255,0.45)',
    borderLeftColor: 'rgba(255,255,255,0.45)',
    borderBottomColor: 'rgba(40,20,100,0.32)',
    borderRightColor: 'rgba(40,20,100,0.32)',
  },
});
