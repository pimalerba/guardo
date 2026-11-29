import React, { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BarChart, PieChart } from 'react-native-gifted-charts';
import {
  ArrowDownCircle,
  ArrowLeft,
  Download,
  ArrowUpCircle,
  BarChart3,
  Flame,
  PiggyBank,
  Wallet,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useAccessibilityPreferences,
  useExpensesByCategory,
  useLastSixMonthsCashflow,
  useLiquidGlass,
  useMonthlySummary,
  useWindowClass,
} from '@/hooks';
import { useUIStore } from '@/store/useUIStore';
import {
  ClayButton,
  ClayCard,
  ClayEmptyState,
  ClayLoadingState,
  GlassContainer,
  GlassSurface,
} from '@/components/ui';
import { MonthSelector } from '@/components/MonthSelector';
import { formatCentsToBRL } from '@/utils/currency';
import { ExportModal } from '@/components/ExportModal';
import { DynamicIcon } from '@/utils/icons';
import {
  CASHFLOW_CHART_CARD_NOTE,
  CASHFLOW_CHART_PAYMENT_NOTE,
} from '@/utils/reportTexts';

export default function ReportsScreen() {
  const theme = useAppTheme();
  const isLiquidGlass = useLiquidGlass();
  const { reduceMotion } = useAccessibilityPreferences();
  const { isRegular, maxContentWidth, columnGap } = useWindowClass();
  const { selectedMonth, setSelectedMonth } = useUIStore();
  const [exportModalVisible, setExportModalVisible] = useState(false);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/more');
    }
  };

  const { data: summary, isLoading: loadingSummary } =
    useMonthlySummary(selectedMonth);
  const { data: categorySlices = [], isLoading: loadingSlices } =
    useExpensesByCategory(selectedMonth);
  const { data: cashflow = [], isLoading: loadingCashflow } =
    useLastSixMonthsCashflow(selectedMonth);

  const pieData = useMemo(
    () =>
      categorySlices.map((slice) => ({
        value: slice.total_cents / 100,
        color: slice.category_color,
        text: `${Math.round(slice.percentage)}%`,
      })),
    [categorySlices]
  );

  const barData = useMemo(() => {
    const items: any[] = [];
    for (const point of cashflow) {
      items.push({
        value: Math.round(point.income_cents / 100),
        label: point.label,
        spacing: 4,
        labelWidth: 36,
        labelTextStyle: {
          color: theme.colors.chartLabel,
          fontSize: 11,
          fontFamily: theme.fontFamilies.bold,
        },
        frontColor: theme.colors.income,
      });
      items.push({
        value: Math.round(point.expense_cents / 100),
        frontColor: theme.colors.expense,
      });
    }
    return items;
  }, [cashflow, theme]);

  const summaryColumnContent =
    loadingSummary || !summary ? (
      <ClayLoadingState message="Calculando resumo mensal..." />
    ) : (
      <>
        <ClayCard variant="primary" radius="xl" style={styles.balanceCard}>
          <View style={styles.balanceHeader}>
            <Wallet size={20} color="#E6DEFF" />
            <Text
              style={[
                theme.typography.bodySmall,
                { color: '#E6DEFF', marginLeft: 8 },
              ]}
            >
              Saldo Disponível em Conta
            </Text>
          </View>
          <Text
            maxFontSizeMultiplier={2.0}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            numberOfLines={1}
            style={[
              theme.typography.hero,
              { color: '#FFFFFF', marginTop: 4 },
            ]}
          >
            {formatCentsToBRL(summary.available_account_cents)}
          </Text>
          <View style={styles.subBalanceRow}>
            <Text style={[theme.typography.caption, { color: '#E6DEFF' }]}>
              Saldo líquido do mês: {formatCentsToBRL(summary.balance_cents)}
              {summary.card_expense_cents > 0 || summary.card_payments_cents > 0
                ? ' (sem compras no cartão, com faturas pagas)'
                : ''}
            </Text>
            <View style={styles.savedInline}>
              <PiggyBank size={13} color="#E6DEFF" />
              <Text
                style={[
                  theme.typography.caption,
                  { color: '#E6DEFF', marginLeft: 4 },
                ]}
              >
                Nos cofrinhos:{' '}
                {formatCentsToBRL(summary.total_saved_in_goals_cents)}
              </Text>
            </View>
          </View>
        </ClayCard>

        <View style={styles.gridRow}>
          <ClayCard variant="income" radius="xl" style={styles.halfCard}>
            <View style={styles.miniHeader}>
              <ArrowUpCircle size={18} color={theme.colors.incomeDark} />
              <Text
                style={[
                  theme.typography.caption,
                  { color: theme.colors.incomeDark, marginLeft: 6 },
                ]}
              >
                Receitas
              </Text>
            </View>
            <Text
              maxFontSizeMultiplier={2.0}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            numberOfLines={1}
              style={[
                theme.typography.h3,
                {
                  color: theme.colors.incomeDark,
                  fontFamily: theme.fontFamilies.extraBold,
                  marginTop: 6,
                },
              ]}
            >
              {formatCentsToBRL(summary.total_income_cents)}
            </Text>
          </ClayCard>

          <ClayCard variant="expense" radius="xl" style={styles.halfCard}>
            <View style={styles.miniHeader}>
              <ArrowDownCircle size={18} color={theme.colors.expenseDark} />
              <Text
                style={[
                  theme.typography.caption,
                  { color: theme.colors.expenseDark, marginLeft: 6 },
                ]}
              >
                Despesas
              </Text>
            </View>
            <Text
              maxFontSizeMultiplier={2.0}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            numberOfLines={1}
              style={[
                theme.typography.h3,
                {
                  color: theme.colors.expenseDark,
                  fontFamily: theme.fontFamilies.extraBold,
                  marginTop: 6,
                },
              ]}
            >
              {formatCentsToBRL(summary.total_expense_cents)}
            </Text>
          </ClayCard>
        </View>

        {summary.card_expense_cents > 0 ? (
          <Text
            style={[
              theme.typography.caption,
              styles.cardNote,
              { color: theme.colors.textSecondary },
            ]}
          >
            As despesas incluem {formatCentsToBRL(summary.card_expense_cents)} no
            cartão, contadas pela data da compra. Esse valor só sai da conta
            quando a fatura for paga.
          </Text>
        ) : null}
        {summary.card_payments_cents > 0 ? (
          <Text
            style={[
              theme.typography.caption,
              styles.cardNote,
              { color: theme.colors.textSecondary },
            ]}
          >
            Faturas pagas no mês: {formatCentsToBRL(summary.card_payments_cents)}.
            Esse valor já foi descontado do saldo da conta e não é uma nova
            despesa.
          </Text>
        ) : null}

        {summary.top_expense_category ? (
          <ClayCard radius="xl" style={styles.topCatCard}>
            <View style={styles.topCatRow}>
              <View
                style={[
                  styles.topCatIcon,
                  {
                    backgroundColor: `${summary.top_expense_category.category_color}24`,
                  },
                ]}
              >
                <Flame
                  size={22}
                  color={summary.top_expense_category.category_color}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    theme.typography.caption,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Maior Categoria de Gasto
                </Text>
                <Text
                  style={[
                    theme.typography.h3,
                    { color: theme.colors.textPrimary },
                  ]}
                >
                  {summary.top_expense_category.category_name}
                </Text>
              </View>
              <Text
                style={[
                  theme.typography.h3,
                  {
                    color: theme.colors.expenseDark,
                    fontFamily: theme.fontFamilies.extraBold,
                  },
                ]}
              >
                {formatCentsToBRL(summary.top_expense_category.total_cents)}
              </Text>
            </View>
          </ClayCard>
        ) : null}
      </>
    );

  const pieChartCardContent = (
    <ClayCard radius="xl" style={styles.chartCard}>
      <Text
        accessibilityRole="header"
        style={[
          theme.typography.h3,
          { color: theme.colors.textPrimary, marginBottom: 14 },
        ]}
      >
        Despesas por Categoria
      </Text>

      {loadingSlices ? (
        <ClayLoadingState />
      ) : categorySlices.length === 0 ? (
        <ClayEmptyState
          icon={<BarChart3 size={24} color={theme.colors.primary} />}
          title="Sem despesas no mês"
          description="Registre despesas para visualizar a distribuição por categoria."
        />
      ) : (
        <>
          <View style={styles.donutWrapper}>
            <PieChart
              donut
              radius={92}
              innerRadius={58}
              innerCircleColor={theme.colors.surface}
              data={pieData}
              centerLabelComponent={() => (
                <View style={styles.donutCenter}>
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    Total
                  </Text>
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      {
                        color: theme.colors.textPrimary,
                        fontFamily: theme.fontFamilies.extraBold,
                      },
                    ]}
                  >
                    {formatCentsToBRL(summary?.total_expense_cents ?? 0)}
                  </Text>
                </View>
              )}
            />
          </View>

          <View style={styles.legendList}>
            {categorySlices.map((slice) => (
              <View key={slice.category_id} style={styles.legendRow}>
                <View style={styles.legendLeft}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: slice.category_color },
                    ]}
                  />
                  <DynamicIcon
                    name={slice.category_icon}
                    size={16}
                    color={slice.category_color}
                  />
                  <Text
                    style={[
                      theme.typography.body,
                      {
                        color: theme.colors.textPrimary,
                        marginLeft: 8,
                        flexShrink: 1,
                      },
                    ]}
                  >
                    {slice.category_name}
                  </Text>
                </View>
                <View style={styles.legendRight}>
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      {
                        color: theme.colors.textPrimary,
                        fontFamily: theme.fontFamilies.bold,
                      },
                    ]}
                  >
                    {formatCentsToBRL(slice.total_cents)}
                  </Text>
                  <Text
                    style={[
                      theme.typography.caption,
                      {
                        color: theme.colors.chartLabel,
                        marginLeft: 8,
                        minWidth: 42,
                        textAlign: 'right',
                      },
                    ]}
                  >
                    {slice.percentage}%
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}
    </ClayCard>
  );

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? ['top', 'left', 'right'] : ['top']}
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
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
          <View style={styles.headerRow}>
            <View style={styles.headerLeft}>
              {isLiquidGlass ? (
                <GlassContainer spacing={8}>
                  <Pressable
                    onPress={handleBack}
                    accessibilityRole="button"
                    accessibilityLabel="Voltar para Mais"
                  >
                    <GlassSurface
                      interactive
                      tintColor={theme.isDark ? 'rgba(157, 133, 242, 0.20)' : 'rgba(122, 90, 248, 0.16)'}
                      borderRadius={14}
                      style={styles.backBtn}
                    >
                      <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={2.4} />
                    </GlassSurface>
                  </Pressable>
                </GlassContainer>
              ) : (
                <Pressable
                  onPress={handleBack}
                  accessibilityRole="button"
                  accessibilityLabel="Voltar para Mais"
                  style={[
                    styles.backBtn,
                    { backgroundColor: theme.colors.surface },
                  ]}
                >
                  <ArrowLeft size={20} color={theme.colors.textPrimary} />
                </Pressable>
              )}
              <Text
                accessibilityRole="header"
                style={[theme.typography.h1, { color: theme.colors.textPrimary, marginLeft: 8 }]}
              >
                Relatórios
              </Text>
            </View>

            <ClayButton
              title="Exportar"
              size="sm"
              variant="secondary"
              icon={<Download size={15} color={theme.colors.textPrimary} />}
              onPress={() => setExportModalVisible(true)}
            />
          </View>

          <MonthSelector
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
          />

          {isRegular ? (
            <View style={[styles.regularTopRow, { gap: columnGap }]}>
              <View style={styles.regularCol}>{summaryColumnContent}</View>
              <View style={styles.regularCol}>{pieChartCardContent}</View>
            </View>
          ) : (
            <>
              {summaryColumnContent}
              {pieChartCardContent}
            </>
          )}

          <ClayCard radius="xl" style={styles.chartCard}>
            <Text
              accessibilityRole="header"
              style={[
                theme.typography.h3,
                { color: theme.colors.textPrimary, marginBottom: 6 },
              ]}
            >
              Receitas vs. Despesas (6 meses)
            </Text>
            <View style={styles.barLegendRow}>
              <View style={styles.barLegendItem}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: theme.colors.income },
                  ]}
                />
                <Text
                  style={[
                    theme.typography.caption,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Receitas (R$)
                </Text>
              </View>
              <View style={styles.barLegendItem}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: theme.colors.expense },
                  ]}
                />
                <Text
                  style={[
                    theme.typography.caption,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Despesas (R$)
                </Text>
              </View>
            </View>
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.textSecondary, marginBottom: 8 },
              ]}
            >
              {CASHFLOW_CHART_CARD_NOTE}
            </Text>

            {loadingCashflow ? (
              <ClayLoadingState />
            ) : (
              <View style={styles.barChartContainer}>
                <BarChart
                  data={barData}
                  barWidth={14}
                  spacing={20}
                  roundedTop
                  roundedBottom
                  hideRules
                  xAxisThickness={0}
                  yAxisThickness={0}
                  yAxisTextStyle={{
                    color: theme.colors.chartLabel,
                    fontSize: 10,
                  }}
                  noOfSections={4}
                  height={180}
                  isAnimated={!reduceMotion}
                />
              </View>
            )}
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.textSecondary, marginTop: 8 },
              ]}
            >
              {CASHFLOW_CHART_PAYMENT_NOTE}
            </Text>
          </ClayCard>
        </View>
      </ScrollView>
      <ExportModal visible={exportModalVisible} onClose={() => setExportModalVisible(false)} defaultMonth={selectedMonth} initialType="monthly_report" />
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
  contentWrapper: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  regularTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  regularCol: {
    flex: 1,
  },
  balanceCard: {
    marginBottom: 12,
  },
  subBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    flexWrap: 'wrap',
    gap: 6,
  },
  savedInline: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  balanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  gridRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  halfCard: {
    flex: 1,
  },
  miniHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardNote: {
    marginHorizontal: 4,
    marginBottom: 12,
  },
  topCatCard: {
    marginBottom: 14,
  },
  topCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  topCatIcon: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  chartCard: {
    marginBottom: 16,
  },
  donutWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  donutCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendList: {
    marginTop: 12,
    gap: 10,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  legendRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  barLegendRow: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 14,
  },
  barLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  barChartContainer: {
    paddingTop: 8,
    overflow: 'hidden',
  },
});
