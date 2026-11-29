import React from 'react';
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
import {
  ArrowLeft,
  BarChart3,
  Compass,
  CreditCard,
  DownloadCloud,
  FolderKanban,
  PieChart,
  PiggyBank,
  Receipt,
  Repeat,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { useWindowClass } from '@/hooks';
import { ClayCard } from '@/components/ui';
import { HOW_TO_SECTIONS, HowToIconKey } from '@/utils/howToContent';

const ICONS: Record<HowToIconKey, React.ComponentType<any>> = {
  receipt: Receipt,
  categories: FolderKanban,
  budget: PieChart,
  goals: PiggyBank,
  recurring: Repeat,
  cards: CreditCard,
  installments: CreditCard,
  reports: BarChart3,
  backup: DownloadCloud,
  navigation: Compass,
};

export default function HowToScreen() {
  const theme = useAppTheme();
  const { maxContentWidth } = useWindowClass();

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/more');
    }
  };

  return (
    <SafeAreaView
      edges={Platform.OS === 'ios' ? ['top', 'left', 'right'] : ['top']}
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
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
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            hitSlop={10}
            style={styles.backBtn}
          >
            <ArrowLeft size={22} color={theme.colors.textPrimary} />
          </Pressable>
          <View style={styles.headerText}>
            <Text
              style={[theme.typography.h1, { color: theme.colors.textPrimary }]}
            >
              Como usar o Guardô
            </Text>
            <Text
              style={[
                theme.typography.bodySmall,
                { color: theme.colors.textSecondary, marginTop: 2 },
              ]}
            >
              Um guia rápido com tudo o que o app faz
            </Text>
          </View>
        </View>

        {HOW_TO_SECTIONS.map((section) => {
          const Icon = ICONS[section.icon];
          return (
            <ClayCard
              key={section.id}
              radius="xl"
              style={styles.sectionCard}
            >
              <View style={styles.sectionHeader}>
                <View
                  style={[
                    styles.iconBox,
                    { backgroundColor: theme.colors.primaryLight },
                  ]}
                >
                  <Icon size={22} color={theme.colors.primary} />
                </View>
                <Text
                  accessibilityRole="header"
                  style={[
                    theme.typography.h3,
                    { color: theme.colors.textPrimary, flex: 1 },
                  ]}
                >
                  {section.title}
                </Text>
              </View>
              <Text
                style={[
                  theme.typography.body,
                  { color: theme.colors.textSecondary, marginBottom: 8 },
                ]}
              >
                {section.summary}
              </Text>
              {section.steps.map((step, idx) => (
                <View key={idx} style={styles.stepRow}>
                  <View
                    style={[
                      styles.bullet,
                      { backgroundColor: theme.colors.primary },
                    ]}
                  />
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      { color: theme.colors.textPrimary, flex: 1 },
                    ]}
                  >
                    {step}
                  </Text>
                </View>
              ))}
            </ClayCard>
          );
        })}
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
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 18,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  headerText: {
    flex: 1,
  },
  sectionCard: {
    marginBottom: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 6,
  },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 8,
    marginRight: 10,
  },
});
