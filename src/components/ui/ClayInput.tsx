import React, { ReactNode, useState } from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { useAppTheme } from '@/theme';
import { formatCentsForInput, parseCurrencyInputToCents } from '@/utils/currency';

export interface ClayInputProps extends Omit<TextInputProps, 'onChangeText' | 'value'> {
  label?: string;
  value?: string;
  onChangeText?: (text: string) => void;
  errorMessage?: string;
  leftIcon?: ReactNode;
  rightElement?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  /**
   * Se true, ativa máscara monetária da direita para a esquerda (centavos).
   */
  isCurrency?: boolean;
  valueCents?: number;
  onChangeCents?: (cents: number) => void;
}

const CURRENCY_LINE_HEIGHT_RATIO = 1.4;

/**
 * Fonte do campo de valor conforme o tamanho do texto exibido
 * (ex.: "R$ 100,00" = 9 caracteres; "R$ 1.234.567,89" = 15).
 */
export function getCurrencyFontSize(textLength: number): number {
  if (textLength <= 12) return 22;
  if (textLength <= 15) return 19;
  return 16;
}

export function ClayInput({
  label,
  value,
  onChangeText,
  errorMessage,
  leftIcon,
  rightElement,
  containerStyle,
  isCurrency = false,
  valueCents = 0,
  onChangeCents,
  placeholder,
  ...rest
}: ClayInputProps) {
  const theme = useAppTheme();
  const [focused, setFocused] = useState(false);

  const handleTextChange = (raw: string) => {
    if (isCurrency) {
      const nextCents = parseCurrencyInputToCents(raw);
      onChangeCents?.(nextCents);
    } else {
      onChangeText?.(raw);
    }
  };

  const displayValue = isCurrency ? formatCentsForInput(valueCents) : value;

  // Campo de valor: o tamanho da fonte diminui conforme o texto cresce e o
  // lineHeight acompanha a fonte (a Nunito ExtraBold tem ascendentes altos e
  // é cortada quando o lineHeight herdado de `body` é menor que o fontSize).
  const currencyFontSize = getCurrencyFontSize(displayValue?.length ?? 0);
  const currencyTextStyle = isCurrency
    ? {
        fontFamily: theme.fontFamilies.extraBold,
        fontSize: currencyFontSize,
        lineHeight: Math.ceil(currencyFontSize * CURRENCY_LINE_HEIGHT_RATIO),
        color: theme.colors.textPrimary,
      }
    : null;

  return (
    <View style={[styles.wrapper, containerStyle]}>
      {label ? (
        <Text
          style={[
            theme.typography.bodySmall,
            styles.label,
            { color: theme.colors.textSecondary },
          ]}
        >
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.inputOuter,
          {
            backgroundColor: theme.colors.inputBackground,
            borderRadius: theme.radii.md,
            borderColor: errorMessage
              ? theme.colors.expense
              : focused
              ? theme.colors.primary
              : theme.colors.inputBorder,
          },
        ]}
      >
        {leftIcon ? <View style={styles.leftIcon}>{leftIcon}</View> : null}

        <TextInput
          value={displayValue}
          onChangeText={handleTextChange}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textPlaceholder}
          keyboardType={
            isCurrency
              ? Platform.OS === 'ios'
                ? 'number-pad'
                : 'numeric'
              : rest.keyboardType
          }
          inputMode={isCurrency ? 'numeric' : rest.inputMode}
          accessibilityLabel={rest.accessibilityLabel ?? label ?? placeholder}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            theme.typography.body,
            styles.input,
            isCurrency && styles.currencyInput,
            currencyTextStyle,
            !isCurrency && { color: theme.colors.textPrimary },
          ]}
          maxFontSizeMultiplier={isCurrency ? 1.4 : undefined}
          {...rest}
        />

        {rightElement ? <View style={styles.rightSlot}>{rightElement}</View> : null}
      </View>

      {errorMessage ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            theme.typography.caption,
            styles.errorText,
            { color: theme.colors.expense },
          ]}
        >
          {errorMessage}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 14,
  },
  label: {
    marginBottom: 6,
    marginLeft: 4,
    fontWeight: '600',
  },
  inputOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 16,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
  },
  leftIcon: {
    marginRight: 10,
  },
  rightSlot: {
    marginLeft: 10,
  },
  input: {
    flex: 1,
    paddingVertical: 10,
  },
  currencyInput: {
    // Folga vertical para ascendentes/descendentes não serem cortados.
    paddingVertical: 14,
  },
  errorText: {
    marginTop: 5,
    marginLeft: 6,
  },
});
