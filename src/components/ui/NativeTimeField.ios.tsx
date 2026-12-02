import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DatePicker, Host } from '@expo/ui/swift-ui';
import {
  datePickerStyle,
  environment,
  labelsHidden,
} from '@expo/ui/swift-ui/modifiers';
import { Clock } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { formatReminderTime, parseReminderTime } from '@/utils/reminders';
import type { NativeTimeFieldProps } from './NativeTimeField';

/** Seletor de hora nativo do iOS: o mesmo `DatePicker` SwiftUI usado nas datas. */
export function NativeTimeField({
  label = 'Horário',
  value,
  onChange,
  containerStyle,
}: NativeTimeFieldProps) {
  const theme = useAppTheme();
  const selection = useMemo(() => {
    const { hour, minute } = parseReminderTime(value);
    const date = new Date();
    date.setHours(hour, minute, 0, 0);
    return date;
  }, [value]);

  return (
    <View style={[styles.wrapper, containerStyle]}>
      <Text
        style={[
          theme.typography.bodySmall,
          styles.label,
          { color: theme.colors.textSecondary },
        ]}
      >
        {label}
      </Text>

      <View
        style={[
          styles.inputOuter,
          {
            backgroundColor: theme.colors.inputBackground,
            borderRadius: theme.radii.md,
            borderColor: theme.colors.inputBorder,
          },
        ]}
      >
        <Clock size={18} color={theme.colors.textSecondary} />
        <Host
          matchContents
          alignment="trailing"
          colorScheme={theme.isDark ? 'dark' : 'light'}
          seedColor={theme.colors.primary}
          style={styles.host}
        >
          <DatePicker
            title={label}
            selection={selection}
            displayedComponents={['hourAndMinute']}
            modifiers={[
              datePickerStyle('compact'),
              labelsHidden(),
              environment('locale', 'pt-BR'),
            ]}
            onDateChange={(next: Date) => {
              if (!next || Number.isNaN(next.getTime())) return;
              onChange(formatReminderTime(next.getHours(), next.getMinutes()));
            }}
          />
        </Host>
      </View>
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
    justifyContent: 'space-between',
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
  },
  host: {
    minHeight: 38,
    minWidth: 90,
  },
});
