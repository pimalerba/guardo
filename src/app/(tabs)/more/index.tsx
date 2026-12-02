import React, { useRef, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { router, useScrollToTop } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  CreditCard as CreditCardIcon,
  FolderKanban,
  Lock,
  PiggyBank,
  Repeat,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useAvailableAccountBalance,
  useCards,
  useGoals,
  useRecurringRules,
  useWindowClass,
} from '@/hooks';
import { ClayCard, ClayChip } from '@/components/ui';
import { BillRemindersCard } from '@/components/BillRemindersCard';
import { useAppLock } from '@/hooks/useAppLock';
import { LOCK_DELAY_OPTIONS } from '@/utils/appLock';
import { formatCentsToBRL } from '@/utils/currency';
import { GUIDE_MENU_ITEMS } from '@/utils/onboardingFlow';

export default function MoreScreen() {
  const theme = useAppTheme();
  const { maxContentWidth } = useWindowClass();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef as any);

  const { data: goals = [] } = useGoals();
  const { data: recurringRules = [] } = useRecurringRules();
  const { data: availableAccountCents = 0 } = useAvailableAccountBalance();
  const { data: cardsList } = useCards();
  const activeCardsCount = cardsList?.active.length ?? 0;

  const {
    settings: lockSettings,
    setEnabled: setLockEnabled,
    setDelay: setLockDelay,
  } = useAppLock();
  const [lockBusy, setLockBusy] = useState(false);

  const handleToggleLock = async (value: boolean) => {
    if (lockBusy) return;
    setLockBusy(true);
    try {
      const result = await setLockEnabled(value);
      if (result.message) {
        Alert.alert('Bloqueio do app', result.message);
      }
    } finally {
      setLockBusy(false);
    }
  };

  const activeRulesCount = recurringRules.filter((r) => r.is_active === 1).length;

  const totalSavedInGoals = goals.reduce(
    (acc, g) => acc + Math.max(0, g.current_cents),
    0
  );

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? ['top', 'left', 'right'] : ['top']}
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.scrollContent,
          maxContentWidth
            ? {
                maxWidth: maxContentWidth,
                width: '100%',
                alignSelf: 'center',
              }
            : null,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Text
            style={[theme.typography.h1, { color: theme.colors.textPrimary }]}
          >
            Mais Opções
          </Text>
          <Text
            style={[
              theme.typography.bodySmall,
              { color: theme.colors.textSecondary, marginTop: 2 },
            ]}
          >
            Acesse seus cofrinhos, relatórios detalhados e ajustes do Guardô
          </Text>
        </View>

        <ClayCard
          radius="xl"
          onPress={() => router.push('/(tabs)/more/goals')}
          style={styles.menuCard}
        >
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <PiggyBank size={24} color={theme.colors.primary} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Metas & Cofrinhos
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {goals.length} cofrinho(s) • Guardado:{' '}
                {formatCentsToBRL(totalSavedInGoals)}
              </Text>
              <Text
                style={[
                  theme.typography.caption,
                  { color: theme.colors.primary, marginTop: 2 },
                ]}
              >
                Disponível em conta para guardar:{' '}
                {formatCentsToBRL(Math.max(0, availableAccountCents))}
              </Text>
            </View>
            <ChevronRight size={20} color={theme.colors.textMuted} />
          </View>
        </ClayCard>

        <ClayCard
          radius="xl"
          onPress={() => router.push('/(tabs)/more/recurring' as any)}
          style={styles.menuCard}
        >
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <Repeat size={24} color={theme.colors.primary} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Transações Recorrentes
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {activeRulesCount} regra(s) ativa(s) • Contas fixas e salários
              </Text>
            </View>
            <ChevronRight size={20} color={theme.colors.textMuted} />
          </View>
        </ClayCard>

        <ClayCard
          radius="xl"
          onPress={() => router.push('/(tabs)/more/cards' as any)}
          style={styles.menuCard}
        >
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.secondaryLight },
              ]}
            >
              <CreditCardIcon size={24} color={theme.colors.secondary} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Cartões
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {activeCardsCount === 0
                  ? 'Cadastre seus cartões de crédito'
                  : `${activeCardsCount} cartão(ões) ativo(s) • Limite e datas da fatura`}
              </Text>
            </View>
            <ChevronRight size={20} color={theme.colors.textMuted} />
          </View>
        </ClayCard>

        <ClayCard
          radius="xl"
          onPress={() => router.push('/(tabs)/more/reports')}
          style={styles.menuCard}
        >
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.secondaryLight },
              ]}
            >
              <BarChart3 size={24} color={theme.colors.secondary} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Relatórios & Gráficos
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Despesas por categoria, fluxo de 6 meses e resumo mensal
              </Text>
            </View>
            <ChevronRight size={20} color={theme.colors.textMuted} />
          </View>
        </ClayCard>

        <ClayCard
          radius="xl"
          onPress={() => router.push('/(tabs)/more/settings')}
          style={styles.menuCard}
        >
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.incomeLight },
              ]}
            >
              <Settings size={24} color={theme.colors.incomeDark} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Ajustes, Categorias & Backup
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Gerenciar categorias, exportar/importar JSON e limpar dados
              </Text>
            </View>
            <ChevronRight size={20} color={theme.colors.textMuted} />
          </View>
        </ClayCard>

        <ClayCard
          radius="xl"
          onPress={() => router.push('/category-form')}
          style={styles.menuCard}
        >
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.warningLight },
              ]}
            >
              <FolderKanban size={24} color={theme.colors.warningDark} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Criar Nova Categoria
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Personalize ícones e cores para suas receitas e despesas
              </Text>
            </View>
            <ChevronRight size={20} color={theme.colors.textMuted} />
          </View>
        </ClayCard>

        <ClayCard radius="xl" style={styles.menuCard}>
          <View style={styles.menuRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <Lock size={24} color={theme.colors.primary} />
            </View>
            <View style={styles.textCol}>
              <Text
                style={[
                  theme.typography.h3,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Bloqueio do app
              </Text>
              <Text
                style={[
                  theme.typography.bodySmall,
                  { color: theme.colors.textSecondary },
                ]}
              >
                Usa Face ID ou a senha do aparelho. Os dados continuam só no
                aparelho.
              </Text>
            </View>
            <Switch
              value={lockSettings.enabled}
              onValueChange={handleToggleLock}
              disabled={lockBusy}
              accessibilityLabel="Bloqueio do app"
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
            />
          </View>
          {lockSettings.enabled ? (
            <View style={styles.lockDelayBox}>
              <Text
                style={[
                  theme.typography.bodySmall,
                  {
                    color: theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.bold,
                    marginBottom: 8,
                  },
                ]}
              >
                Bloquear depois de
              </Text>
              <View style={styles.lockDelayRow}>
                {LOCK_DELAY_OPTIONS.map((opt) => (
                  <ClayChip
                    key={opt.value}
                    label={opt.label}
                    selected={lockSettings.delay === opt.value}
                    onPress={() => setLockDelay(opt.value)}
                    style={styles.lockDelayChip}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </ClayCard>

        <BillRemindersCard />

        {/* Como usar o Guardô e, logo abaixo, Rever introdução */}
        {GUIDE_MENU_ITEMS.map((item) => {
          const GuideIcon = item.id === 'how-to' ? BookOpen : Sparkles;
          return (
            <ClayCard
              key={item.id}
              radius="xl"
              onPress={() =>
                router.push(
                  (item.params
                    ? { pathname: item.pathname, params: item.params }
                    : item.pathname) as any
                )
              }
              style={styles.menuCard}
            >
              <View style={styles.menuRow}>
                <View
                  style={[
                    styles.iconBox,
                    { backgroundColor: theme.colors.secondaryLight },
                  ]}
                >
                  <GuideIcon size={24} color={theme.colors.secondary} />
                </View>
                <View style={styles.textCol}>
                  <Text
                    style={[
                      theme.typography.h3,
                      { color: theme.colors.textPrimary },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {item.description}
                  </Text>
                </View>
                <ChevronRight size={20} color={theme.colors.textMuted} />
              </View>
            </ClayCard>
          );
        })}

        <ClayCard variant="subtle" radius="xl" style={styles.infoCard}>
          <View style={styles.menuRow}>
            <ShieldCheck size={20} color={theme.colors.primary} />
            <Text
              style={[
                theme.typography.caption,
                {
                  color: theme.colors.textSecondary,
                  marginLeft: 10,
                  flex: 1,
                },
              ]}
            >
              Seus dados permanecem salvos 100% offline no banco SQLite deste
              aparelho.
            </Text>
          </View>
        </ClayCard>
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
  headerRow: {
    marginTop: 8,
    marginBottom: 18,
  },
  menuCard: {
    marginBottom: 14,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBox: {
    width: 52,
    height: 52,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  textCol: {
    flex: 1,
    paddingRight: 8,
  },
  infoCard: {
    marginTop: 6,
  },
  lockDelayBox: {
    marginTop: 14,
  },
  lockDelayRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  lockDelayChip: {
    flexGrow: 1,
  },
});
