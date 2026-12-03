import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, Switch, Text, View } from 'react-native';
import { Bell } from 'lucide-react-native';
import { useAppTheme } from '@/theme';
import { ClayButton, ClayCard, ClayChip, NativeTimeField } from '@/components/ui';
import {
  areRemindersSupported,
  hasReminderPermission,
  loadReminderPrefsSync,
  openReminderSystemSettings,
  requestReminderPermission,
  requestReminderSync,
  saveReminderPrefs,
} from '@/utils/reminderNative';
import {
  REMINDER_PERMISSION_DENIED_MESSAGE,
  REMINDER_PERMISSION_REVOKED_MESSAGE,
  toggleReminders,
} from '@/utils/reminderActions';
import { REMINDER_LEAD_OPTIONS, ReminderPrefs } from '@/utils/reminders';

/** Item "Lembretes de contas" da aba Mais. */
export function BillRemindersCard() {
  const theme = useAppTheme();
  const [prefs, setPrefs] = useState(loadReminderPrefsSync);
  const prefsRef = useRef(prefs);
  const [busy, setBusy] = useState(false);
  const [revoked, setRevoked] = useState(false);

  const apply = useCallback((next: ReminderPrefs) => {
    prefsRef.current = next;
    setPrefs(next);
  }, []);

  const checkPermission = useCallback(() => {
    if (!areRemindersSupported()) return;
    hasReminderPermission()
      .then((granted) => setRevoked(!granted))
      .catch(() => {});
  }, []);

  // A pessoa pode mudar a permissão nos Ajustes do aparelho e voltar.
  useEffect(() => {
    checkPermission();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') checkPermission();
    });
    return () => sub.remove();
  }, [checkPermission]);

  if (!areRemindersSupported()) return null;

  const showSettingsAlert = () => {
    Alert.alert('Notificações desativadas', REMINDER_PERMISSION_DENIED_MESSAGE, [
      { text: 'Agora não', style: 'cancel' },
      { text: 'Abrir Ajustes', onPress: () => void openReminderSystemSettings() },
    ]);
  };

  const showSaveError = () => {
    Alert.alert(
      'Lembretes de contas',
      'Não foi possível salvar a preferência. Tente novamente.'
    );
  };

  const handleToggle = async (value: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await toggleReminders(prefsRef.current, value, {
        requestPermission: requestReminderPermission,
        save: saveReminderPrefs,
      });
      if (result.denied) {
        showSettingsAlert();
        return;
      }
      apply(result.prefs);
      setRevoked(false);
      void requestReminderSync();
    } catch {
      showSaveError();
    } finally {
      setBusy(false);
    }
  };

  const update = async (change: Partial<ReminderPrefs>) => {
    const previous = prefsRef.current;
    const next = { ...previous, ...change };
    apply(next);
    try {
      await saveReminderPrefs(next);
      void requestReminderSync();
    } catch {
      apply(previous);
      showSaveError();
    }
  };

  const labelStyle = [
    theme.typography.bodySmall,
    { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.bold },
  ];

  return (
    <ClayCard radius="xl" style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.iconBox, { backgroundColor: theme.colors.primaryLight }]}>
          <Bell size={24} color={theme.colors.primary} />
        </View>
        <View style={styles.textCol}>
          <Text style={[theme.typography.h3, { color: theme.colors.textPrimary }]}>
            Lembretes de contas
          </Text>
          <Text
            style={[theme.typography.bodySmall, { color: theme.colors.textSecondary }]}
          >
            Os avisos são criados no próprio aparelho, e os dados continuam só nele.
          </Text>
        </View>
        <Switch
          value={prefs.enabled}
          onValueChange={handleToggle}
          disabled={busy}
          accessibilityLabel="Lembretes de contas"
          trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
        />
      </View>

      {prefs.enabled ? (
        <View style={styles.options}>
          {revoked ? (
            <View style={styles.revokedBox}>
              <Text
                accessibilityLiveRegion="polite"
                style={[
                  theme.typography.bodySmall,
                  styles.revokedText,
                  { color: theme.colors.textPrimary },
                ]}
              >
                {REMINDER_PERMISSION_REVOKED_MESSAGE}
              </Text>
              <ClayButton
                title="Abrir Ajustes"
                variant="secondary"
                size="sm"
                onPress={() => void openReminderSystemSettings()}
              />
            </View>
          ) : null}

          <Text style={[labelStyle, styles.label]}>Avisar</Text>
          <View style={styles.chipRow}>
            {REMINDER_LEAD_OPTIONS.map((opt) => (
              <ClayChip
                key={opt.value}
                label={opt.label}
                selected={prefs.leadDays === opt.value}
                onPress={() => update({ leadDays: opt.value })}
                style={styles.chip}
              />
            ))}
          </View>

          <NativeTimeField
            label="Horário"
            value={prefs.time}
            onChange={(time) => {
              if (time !== prefsRef.current.time) void update({ time });
            }}
          />

          <View style={styles.row}>
            <View style={styles.textCol}>
              <Text style={labelStyle}>Mostrar valores no aviso</Text>
              <Text
                style={[theme.typography.caption, { color: theme.colors.textSecondary }]}
              >
                O aviso aparece na tela bloqueada.
              </Text>
            </View>
            <Switch
              value={prefs.showAmounts}
              onValueChange={(showAmounts) => void update({ showAmounts })}
              accessibilityLabel="Mostrar valores no aviso"
              trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
            />
          </View>
        </View>
      ) : null}
    </ClayCard>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 14,
  },
  row: {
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
  options: {
    marginTop: 14,
  },
  label: {
    marginBottom: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    flexGrow: 1,
  },
  revokedBox: {
    marginBottom: 14,
  },
  revokedText: {
    marginBottom: 8,
  },
});
