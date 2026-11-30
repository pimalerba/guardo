import React from 'react';
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { CreditCard, Edit3, Repeat, Trash2 } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { TransactionWithCategory } from '@/types';
import { formatCentsToBRL } from '@/utils/currency';
import { hapticSwipeAction } from '@/utils/haptics';
import { formatInstallmentMark } from '@/utils/installments';
import { getDeleteConfirmMessage } from '@/utils/recurringCard';
import { DynamicIcon } from '@/utils/icons';
import { ClayCard } from '@/components/ui';

export interface TransactionRowProps {
  transaction: TransactionWithCategory;
  onPress?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export function TransactionRow({
  transaction,
  onPress,
  onEdit,
  onDelete,
}: TransactionRowProps) {
  const theme = useAppTheme();
  const isIncome = transaction.type === 'income';
  const amountColor = isIncome
    ? theme.colors.income
    : theme.colors.expense;
  const sign = isIncome ? '+' : '-';
  const installmentMark = formatInstallmentMark(
    transaction.installment_no,
    transaction.installment_total
  );

  const handleEditAction = (swipeableMethods: SwipeableMethods) => {
    swipeableMethods.close();
    if (onEdit) {
      onEdit();
    } else {
      onPress?.();
    }
  };

  const handleDeleteAction = (swipeableMethods: SwipeableMethods) => {
    swipeableMethods.close();
    if (!onDelete) return;
    // Parcela: quem recebe `onDelete` abre a escolha entre só esta, esta e as
    // seguintes ou todas (com a própria confirmação), então não confirmamos aqui.
    if (transaction.installment_group_id) {
      onDelete();
      return;
    }
    Alert.alert(
      'Excluir transação',
      getDeleteConfirmMessage(transaction),
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => onDelete(),
        },
      ]
    );
  };

  const cardElement = (
    <ClayCard
      radius="lg"
      padding={14}
      onPress={onPress}
      style={Platform.OS === 'ios' ? undefined : styles.card}
      accessibilityLabel={`${transaction.category_name}, ${
        transaction.description || ''
      }, ${
        transaction.recurring_rule_id ? 'Transação recorrente, ' : ''
      }${transaction.card_name ? `no cartão ${transaction.card_name}, ` : ''}${
        installmentMark
          ? `parcela ${transaction.installment_no} de ${transaction.installment_total}, `
          : ''
      }${
        isIncome ? 'Receita' : 'Despesa'
      } de ${formatCentsToBRL(transaction.amount_cents)}`}
    >
      <View style={styles.row}>
        <View
          style={[
            styles.iconBubble,
            { backgroundColor: `${transaction.category_color}24` },
          ]}
        >
          <DynamicIcon
            name={transaction.category_icon}
            size={20}
            color={transaction.category_color}
          />
        </View>

        <View style={styles.infoCol}>
          <View style={styles.titleRow}>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.8}
              style={[
                theme.typography.h3,
                { color: theme.colors.textPrimary, flexShrink: 1 },
              ]}
            >
              {transaction.description || transaction.category_name}
            </Text>
            {transaction.recurring_rule_id ? (
              <View
                style={styles.repeatBadge}
                accessibilityLabel="Transação recorrente"
                accessible
              >
                <Repeat size={12} color={theme.colors.primary} />
              </View>
            ) : null}
          </View>
          <View style={styles.subtitleRow}>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.8}
              style={[
                theme.typography.bodySmall,
                { color: theme.colors.textSecondary, flexShrink: 1 },
              ]}
            >
              {transaction.category_name}
            </Text>
            {transaction.card_name ? (
              <View
                style={[
                  styles.cardBadge,
                  { backgroundColor: theme.colors.primaryLight },
                ]}
              >
                <CreditCard size={11} color={theme.colors.primary} />
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.6}
                  style={[
                    theme.typography.caption,
                    styles.cardBadgeText,
                    { color: theme.colors.primary },
                  ]}
                >
                  {transaction.card_name}
                  {installmentMark ? ` • ${installmentMark}` : ''}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <Text
          maxFontSizeMultiplier={2.0}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          numberOfLines={1}
          style={[
            theme.typography.h3,
            styles.amount,
            { color: amountColor, fontFamily: theme.fontFamilies.extraBold },
          ]}
        >
          {sign} {formatCentsToBRL(transaction.amount_cents)}
        </Text>
      </View>
    </ClayCard>
  );

  if (Platform.OS !== 'ios') {
    return cardElement;
  }

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      containerStyle={styles.swipeContainer}
      onSwipeableWillOpen={() => {
        hapticSwipeAction();
      }}
      renderRightActions={(_progress, _translation, swipeableMethods) => (
        <View style={styles.rightActionsRow}>
          <Pressable
            onPress={() => handleEditAction(swipeableMethods)}
            accessibilityRole="button"
            accessibilityLabel="Editar transação"
            style={[
              styles.swipeActionBtn,
              {
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radii.lg,
              },
            ]}
          >
            <Edit3 size={18} color="#FFFFFF" strokeWidth={2.4} />
            <Text
              style={[
                theme.typography.caption,
                styles.swipeActionLabel,
                { fontFamily: theme.fontFamilies.bold },
              ]}
            >
              Editar
            </Text>
          </Pressable>

          {onDelete ? (
            <Pressable
              onPress={() => handleDeleteAction(swipeableMethods)}
              accessibilityRole="button"
              accessibilityLabel="Excluir transação"
              style={[
                styles.swipeActionBtn,
                {
                  backgroundColor: theme.colors.expense,
                  borderRadius: theme.radii.lg,
                },
              ]}
            >
              <Trash2 size={18} color="#FFFFFF" strokeWidth={2.4} />
              <Text
                style={[
                  theme.typography.caption,
                  styles.swipeActionLabel,
                  { fontFamily: theme.fontFamilies.bold },
                ]}
              >
                Excluir
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
    >
      {cardElement}
    </ReanimatedSwipeable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 10,
  },
  swipeContainer: {
    marginBottom: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBubble: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  infoCol: {
    flex: 1,
    paddingRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 2,
  },
  cardBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
    flexShrink: 1,
  },
  cardBadgeText: {
    marginLeft: 4,
    flexShrink: 1,
  },
  repeatBadge: {
    backgroundColor: 'rgba(122, 90, 248, 0.12)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  amount: {
    textAlign: 'right',
  },
  rightActionsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    marginLeft: 10,
  },
  swipeActionBtn: {
    width: 74,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  swipeActionLabel: {
    color: '#FFFFFF',
    marginTop: 4,
  },
});
