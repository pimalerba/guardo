import React, { useEffect, useMemo } from 'react';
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
  Archive,
  ArchiveRestore,
  CreditCard as CreditCardIcon,
  Info,
  Trash2,
  X,
} from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import {
  useArchiveCard,
  useCardDetail,
  useCards,
  useCreateCard,
  useDeleteCard,
  useLiquidGlass,
  useUnarchiveCard,
  useUpdateCard,
  useWindowClass,
} from '@/hooks';
import {
  ClayButton,
  ClayCard,
  ClayInput,
  GlassContainer,
  GlassSurface,
} from '@/components/ui';
import { CardFormData, createCardFormSchema } from '@/features/schemas';
import { isCardError } from '@/repositories';

/** Converte o texto digitado em um dia inteiro; vazio vira `undefined`. */
function parseDayInput(text: string): number | undefined {
  const digits = text.replace(/\D/g, '').slice(0, 2);
  if (digits === '') return undefined;
  return parseInt(digits, 10);
}

export default function CardFormScreen() {
  const theme = useAppTheme();
  const isLiquidGlass = useLiquidGlass();
  const { maxFormWidth } = useWindowClass();
  const params = useLocalSearchParams<{ id?: string }>();
  const isEditing = Boolean(params.id);

  const { data: cardsList } = useCards();
  const { data: existingCard } = useCardDetail(params.id);
  const createMutation = useCreateCard();
  const updateMutation = useUpdateCard();
  const archiveMutation = useArchiveCard();
  const unarchiveMutation = useUnarchiveCard();
  const deleteMutation = useDeleteCard();

  const isArchivedCard = existingCard?.archived === 1;

  // Só cartões ativos disputam o nome; o cartão em edição não conta contra si mesmo.
  const schema = useMemo(() => {
    const takenNames = isArchivedCard
      ? []
      : (cardsList?.active ?? [])
          .filter((c) => c.id !== params.id)
          .map((c) => c.name);
    return createCardFormSchema(takenNames);
  }, [cardsList, isArchivedCard, params.id]);

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CardFormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      limit_cents: 0,
      closing_day: undefined,
      due_day: undefined,
    },
  });

  const isBusy =
    isSubmitting ||
    createMutation.isPending ||
    updateMutation.isPending ||
    archiveMutation.isPending ||
    unarchiveMutation.isPending ||
    deleteMutation.isPending;

  useEffect(() => {
    if (existingCard) {
      reset({
        name: existingCard.name,
        limit_cents: existingCard.limit_cents,
        closing_day: existingCard.closing_day,
        due_day: existingCard.due_day,
      });
    }
  }, [existingCard, reset]);

  const goToList = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/more/cards' as any);
    }
  };

  const onSubmit = async (values: CardFormData) => {
    try {
      if (isEditing && params.id) {
        await updateMutation.mutateAsync({ id: params.id, ...values });
      } else {
        await createMutation.mutateAsync(values);
      }
      goToList();
    } catch (err: any) {
      Alert.alert(
        'Erro ao salvar',
        err?.message ?? 'Não foi possível salvar o cartão.'
      );
    }
  };

  const handleArchiveToggle = async () => {
    if (!params.id || isBusy) return;
    try {
      if (isArchivedCard) {
        await unarchiveMutation.mutateAsync(params.id);
      } else {
        await archiveMutation.mutateAsync(params.id);
      }
      goToList();
    } catch (err: any) {
      Alert.alert(
        isArchivedCard ? 'Erro ao desarquivar' : 'Erro ao arquivar',
        err?.message ?? 'Não foi possível alterar o cartão.'
      );
    }
  };

  const runDelete = async () => {
    if (!params.id) return;
    try {
      await deleteMutation.mutateAsync(params.id);
      goToList();
    } catch (err: any) {
      if (isCardError(err, 'CARD_IN_USE')) {
        Alert.alert(
          'Não é possível apagar',
          err.message,
          isArchivedCard
            ? [{ text: 'Entendi', style: 'cancel' }]
            : [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Arquivar cartão', onPress: handleArchiveToggle },
              ]
        );
        return;
      }
      Alert.alert(
        'Erro ao apagar',
        err?.message ?? 'Não foi possível apagar o cartão.'
      );
    }
  };

  const handleDelete = () => {
    if (!params.id || isBusy) return;
    Alert.alert(
      'Apagar cartão',
      'Deseja apagar este cartão? Esta ação não pode ser desfeita.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Apagar', style: 'destructive', onPress: runDelete },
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
            styles.headerTitle,
            { color: theme.colors.textPrimary },
          ]}
        >
          {isEditing ? 'Editar Cartão' : 'Novo Cartão'}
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
          <Controller
            control={control}
            name="name"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Nome do cartão"
                placeholder="Ex.: Nubank, Itaú Platinum..."
                value={value}
                onChangeText={onChange}
                maxLength={30}
                leftIcon={
                  <CreditCardIcon size={18} color={theme.colors.textSecondary} />
                }
                errorMessage={errors.name?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="limit_cents"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Limite (R$)"
                isCurrency
                valueCents={value}
                onChangeCents={onChange}
                errorMessage={errors.limit_cents?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="closing_day"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Dia de fechamento da fatura"
                placeholder="Ex.: 25"
                keyboardType="number-pad"
                maxLength={2}
                value={value === undefined ? '' : String(value)}
                onChangeText={(text) => onChange(parseDayInput(text))}
                errorMessage={errors.closing_day?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="due_day"
            render={({ field: { value, onChange } }) => (
              <ClayInput
                label="Dia de vencimento da fatura"
                placeholder="Ex.: 5"
                keyboardType="number-pad"
                maxLength={2}
                value={value === undefined ? '' : String(value)}
                onChangeText={(text) => onChange(parseDayInput(text))}
                errorMessage={errors.due_day?.message}
              />
            )}
          />

          <Text
            style={[
              theme.typography.caption,
              { color: theme.colors.textSecondary, marginLeft: 4 },
            ]}
          >
            Se o mês não tiver o dia escolhido (por exemplo, 31), vale o último
            dia do mês.
          </Text>

          {isEditing ? (
            <View
              style={[
                styles.noteBox,
                { backgroundColor: theme.colors.primaryLight },
              ]}
            >
              <Info size={18} color={theme.colors.primary} />
              <Text
                style={[
                  theme.typography.caption,
                  styles.noteText,
                  { color: theme.colors.textPrimary },
                ]}
              >
                Mudar o dia de fechamento só vale para compras futuras. As compras
                antigas continuam na fatura em que foram lançadas.
              </Text>
            </View>
          ) : null}
        </ClayCard>

        <ClayButton
          title={isEditing ? 'Salvar Alterações' : 'Adicionar Cartão'}
          onPress={handleSubmit(onSubmit)}
          loading={
            isSubmitting || createMutation.isPending || updateMutation.isPending
          }
          disabled={isBusy}
          size="lg"
        />

        {isEditing && existingCard ? (
          <>
            <ClayButton
              title={isArchivedCard ? 'Desarquivar Cartão' : 'Arquivar Cartão'}
              onPress={handleArchiveToggle}
              variant="secondary"
              icon={
                isArchivedCard ? (
                  <ArchiveRestore size={18} color={theme.colors.textPrimary} />
                ) : (
                  <Archive size={18} color={theme.colors.textPrimary} />
                )
              }
              loading={archiveMutation.isPending || unarchiveMutation.isPending}
              disabled={isBusy}
              style={styles.secondaryAction}
            />
            <ClayButton
              title="Apagar Cartão"
              onPress={handleDelete}
              variant="danger"
              icon={<Trash2 size={18} color="#FFFFFF" />}
              loading={deleteMutation.isPending}
              disabled={isBusy}
              style={styles.secondaryAction}
            />
          </>
        ) : null}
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
  headerTitle: {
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
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
  },
  noteText: {
    flex: 1,
    marginLeft: 10,
  },
  secondaryAction: {
    marginTop: 12,
  },
});
