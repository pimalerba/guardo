import React, { useState } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { Clock } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { isValidReminderTime } from '@/utils/reminders';
import { ClayInput } from './ClayInput';

export interface NativeTimeFieldProps {
  label?: string;
  /** HH:MM */
  value: string;
  onChange: (nextTime: string) => void;
  containerStyle?: StyleProp<ViewStyle>;
}

/**
 * Fallback Android/Web para seleção de hora: campo de texto, como o de data.
 * Só repassa o valor quando o horário está completo e válido.
 */
export function NativeTimeField({
  label = 'Horário',
  value,
  onChange,
  containerStyle,
}: NativeTimeFieldProps) {
  const theme = useAppTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;

  const handleChange = (next: string) => {
    const digits = next.replace(/\D/g, '').slice(0, 4);
    const masked =
      digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
    setDraft(masked);
    if (isValidReminderTime(masked)) onChange(masked);
  };

  return (
    <ClayInput
      label={`${label} (HH:MM)`}
      placeholder="09:00"
      keyboardType="number-pad"
      value={text}
      onChangeText={handleChange}
      onEndEditing={() => setDraft(null)}
      leftIcon={<Clock size={18} color={theme.colors.textSecondary} />}
      errorMessage={
        draft !== null && draft.length === 5 && !isValidReminderTime(draft)
          ? 'Horário inválido.'
          : undefined
      }
      containerStyle={containerStyle}
    />
  );
}
