import React, { useRef, useState } from 'react';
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
import { router, useScrollToTop } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CreditCard as CreditCardIcon,
  Plus,
  RotateCcw,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { useCards, useUnarchiveCard, useWindowClass } from '@/hooks';
import {
  ClayButton,
  ClayCard,
  ClayEmptyState,
} from '@/components/ui';
import { CreditCard } from '@/types';
import { formatCentsToBRL } from '@/utils/currency';

export default function CardsScreen() {
  const theme = useAppTheme();
  const { maxContentWidth } = useWindowClass();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef as any);

  const [showArchived, setShowArchived] = useState(false);
  const { data, isLoading, isError, error, refetch } = useCards();
  const unarchiveMutation = useUnarchiveCard();

  const active = data?.active ?? [];
  const archived = data?.archived ?? [];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/more');
    }
  };

  const openForm = (id?: string) => {
    if (id) {
      router.push({ pathname: '/card-form', params: { id } } as any);
    } else {
      router.push('/card-form' as any);
    }
  };

  const handleUnarchive = async (card: CreditCard) => {
    if (unarchiveMutation.isPending) return;
    try {
      await unarchiveMutation.mutateAsync(card.id);
    } catch (err: any) {
      Alert.alert(
        'Erro ao desarquivar',
        err?.message ?? 'Não foi possível desarquivar o cartão.'
      );
    }
  };

  const renderCard = (card: CreditCard, isArchived: boolean) => (
    <ClayCard
      key={card.id}
      radius="xl"
      onPress={() => openForm(card.id)}
      accessibilityLabel={`Cartão ${card.name}. Toque para editar.`}
      style={styles.cardItem}
    >
      <View style={styles.cardRow}>
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: isArchived
                ? theme.colors.surface
                : theme.colors.primaryLight,
            },
          ]}
        >
          <CreditCardIcon
            size={24}
            color={isArchived ? theme.colors.textMuted : theme.colors.primary}
          />
        </View>
        <View style={styles.textCol}>
          <Text
            style={[theme.typography.h3, { color: theme.colors.textPrimary }]}
          >
            {card.name}
          </Text>
          <Text
            style={[
              theme.typography.bodySmall,
              { color: theme.colors.textSecondary },
            ]}
          >
            Limite {formatCentsToBRL(card.limit_cents)}
          </Text>
          <Text
            style={[
              theme.typography.caption,
              { color: theme.colors.textSecondary, marginTop: 2 },
            ]}
          >
            Fecha dia {card.closing_day} • Vence dia {card.due_day}
          </Text>
        </View>
        <ChevronRight size={20} color={theme.colors.textMuted} />
      </View>

      {isArchived ? (
        <ClayButton
          title="Desarquivar"
          size="sm"
          variant="secondary"
          icon={<ArchiveRestore size={16} color={theme.colors.textPrimary} />}
          onPress={() => handleUnarchive(card)}
          disabled={unarchiveMutation.isPending}
          style={styles.unarchiveBtn}
        />
      ) : null}
    </ClayCard>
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
              style={[theme.typography.h1, { color: theme.colors.textPrimary }]}
            >
              Cartões
            </Text>
            <Text
              style={[
                theme.typography.caption,
                { color: theme.colors.textSecondary },
              ]}
            >
              Seus cartões de crédito
            </Text>
          </View>

          {active.length > 0 ? (
            <ClayButton
              title="Novo"
              size="sm"
              icon={<Plus size={16} color="#FFFFFF" />}
              onPress={() => openForm()}
            />
          ) : null}
        </View>

        {isLoading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text
              style={[
                theme.typography.bodySmall,
                { color: theme.colors.textSecondary, marginTop: 12 },
              ]}
            >
              Carregando cartões...
            </Text>
          </View>
        ) : isError ? (
          <ClayCard radius="xl" style={styles.errorCard}>
            <AlertTriangle size={32} color={theme.colors.expense} />
            <Text
              style={[
                theme.typography.h3,
                { color: theme.colors.textPrimary, marginTop: 8 },
              ]}
            >
              Erro ao carregar cartões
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
              {(error as any)?.message ||
                'Não foi possível buscar os cartões cadastrados.'}
            </Text>
            <ClayButton
              title="Tentar novamente"
              size="sm"
              variant="secondary"
              icon={<RotateCcw size={16} color={theme.colors.textPrimary} />}
              onPress={() => refetch()}
              style={{ marginTop: 12 }}
            />
          </ClayCard>
        ) : (
          <>
            {active.length === 0 ? (
              <ClayEmptyState
                icon={<CreditCardIcon size={26} color={theme.colors.primary} />}
                title="Nenhum cartão cadastrado"
                description="Cadastre seus cartões de crédito com limite e datas de fechamento e vencimento."
                actionLabel="Adicionar cartão"
                onAction={() => openForm()}
              />
            ) : (
              active.map((card) => renderCard(card, false))
            )}

            {archived.length > 0 ? (
              <View style={styles.archivedSection}>
                <Pressable
                  onPress={() => setShowArchived((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showArchived }}
                  style={styles.archivedToggle}
                >
                  <Text
                    style={[
                      theme.typography.bodySmall,
                      styles.archivedToggleText,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {showArchived
                      ? 'Ocultar arquivados'
                      : `Mostrar arquivados (${archived.length})`}
                  </Text>
                  {showArchived ? (
                    <ChevronUp size={18} color={theme.colors.textSecondary} />
                  ) : (
                    <ChevronDown size={18} color={theme.colors.textSecondary} />
                  )}
                </Pressable>

                {showArchived
                  ? archived.map((card) => renderCard(card, true))
                  : null}
              </View>
            ) : null}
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
    marginBottom: 16,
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
  cardItem: {
    marginBottom: 14,
  },
  cardRow: {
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
  unarchiveBtn: {
    marginTop: 12,
  },
  archivedSection: {
    marginTop: 6,
  },
  archivedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  archivedToggleText: {
    flex: 1,
    fontWeight: '600',
  },
});
