import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CreditCard } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { CardPaymentWithCard } from '@/types';
import { formatCentsToBRL } from '@/utils/currency';
import { formatPaymentSubtitle } from '@/utils/transactionList';
import { ClayCard } from '@/components/ui';

export interface CardPaymentRowProps {
  payment: CardPaymentWithCard;
  /** Abre a fatura do cartão e do mês a que o pagamento pertence. */
  onPress?: () => void;
}

/**
 * Linha de pagamento de fatura na lista de Transações. O valor leva sinal de
 * menos, mas em cor neutra e com ícone de cartão: não é um gasto, é o dinheiro
 * da conta indo pagar compras que já foram contadas. Sem deslizar para excluir:
 * desfazer o pagamento fica só na tela da fatura.
 */
export function CardPaymentRow({ payment, onPress }: CardPaymentRowProps) {
  const theme = useAppTheme();
  const subtitle = formatPaymentSubtitle(payment);
  const amount = formatCentsToBRL(payment.amount_cents);

  return (
    <ClayCard
      radius="lg"
      padding={14}
      onPress={onPress}
      style={styles.card}
      accessibilityLabel={`Pagamento de fatura, ${subtitle}, ${amount}. Toque para abrir a fatura.`}
    >
      <View style={styles.row}>
        <View
          style={[styles.iconBubble, { backgroundColor: `${theme.colors.textMuted}22` }]}
        >
          <CreditCard size={20} color={theme.colors.textSecondary} />
        </View>

        <View style={styles.infoCol}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.8}
            style={[theme.typography.h3, { color: theme.colors.textPrimary }]}
          >
            Pagamento de fatura
          </Text>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.8}
            style={[theme.typography.bodySmall, { color: theme.colors.textSecondary }]}
          >
            {subtitle}
          </Text>
        </View>

        <Text
          maxFontSizeMultiplier={2.0}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          numberOfLines={1}
          style={[
            theme.typography.h3,
            styles.amount,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.extraBold },
          ]}
        >
          - {amount}
        </Text>
      </View>
    </ClayCard>
  );
}

const styles = StyleSheet.create({
  // As outras linhas têm margem de 10 abaixo; aqui a margem é do próprio card.
  card: {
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
  amount: {
    textAlign: 'right',
  },
});
