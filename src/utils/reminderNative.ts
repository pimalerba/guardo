/**
 * Ponte com o aparelho: notificações LOCAIS agendadas (nada de push, token ou
 * servidor) e as preferências no kv-store local, fora do SQLite e fora do backup.
 */
import * as Notifications from 'expo-notifications';
import { Storage } from 'expo-sqlite/kv-store';
import { Linking, Platform } from 'react-native';
import { CardInvoiceRepository } from '@/repositories/CardInvoiceRepository';
import { RecurringRepository } from '@/repositories/RecurringRepository';
import { createSyncQueue, ReminderSyncDeps, syncReminders } from './reminderActions';
import {
  parseReminderPrefs,
  Reminder,
  REMINDER_STORAGE_KEY,
  ReminderPrefs,
  serializeReminderPrefs,
} from './reminders';

const ANDROID_CHANNEL_ID = 'lembretes-contas';

export function areRemindersSupported(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

export function loadReminderPrefsSync(): ReminderPrefs {
  try {
    return parseReminderPrefs(Storage.getItemSync(REMINDER_STORAGE_KEY));
  } catch {
    return parseReminderPrefs(null);
  }
}

export async function loadReminderPrefs(): Promise<ReminderPrefs> {
  return parseReminderPrefs(await Storage.getItemAsync(REMINDER_STORAGE_KEY));
}

export async function saveReminderPrefs(prefs: ReminderPrefs): Promise<void> {
  await Storage.setItemAsync(REMINDER_STORAGE_KEY, serializeReminderPrefs(prefs));
}

/** No Android 8+ o aviso precisa de um canal; no 13+ o pedido só aparece depois dele. */
async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Lembretes de contas',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

function isGranted(status: Notifications.NotificationPermissionsStatus): boolean {
  return (
    status.granted ||
    status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

export async function hasReminderPermission(): Promise<boolean> {
  return isGranted(await Notifications.getPermissionsAsync());
}

export async function requestReminderPermission(): Promise<boolean> {
  if (!areRemindersSupported()) return false;
  try {
    await ensureAndroidChannel();
    if (await hasReminderPermission()) return true;
    return isGranted(
      await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      })
    );
  } catch (err) {
    console.warn('Não foi possível pedir a permissão de notificações:', err);
    return false;
  }
}

export async function openReminderSystemSettings(): Promise<void> {
  await Linking.openSettings();
}

async function scheduleReminder(reminder: Reminder): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier: reminder.id,
    content: {
      title: reminder.title,
      body: reminder.body,
      data: { ...reminder.data },
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: reminder.fireAt,
      channelId: ANDROID_CHANNEL_ID,
    },
  });
}

export const reminderSyncDeps: ReminderSyncDeps = {
  isSupported: areRemindersSupported,
  loadPrefs: loadReminderPrefs,
  hasPermission: hasReminderPermission,
  loadRules: () => RecurringRepository.list(),
  loadInvoices: (today, days) => CardInvoiceRepository.listUpcoming(today, days),
  listScheduledIds: async () =>
    (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier),
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
  schedule: async (reminder) => {
    await ensureAndroidChannel();
    await scheduleReminder(reminder);
  },
  now: () => new Date(),
};

/** Pede o reagendamento de todos os lembretes. Nunca lança erro. */
export const requestReminderSync = createSyncQueue(() => syncReminders(reminderSyncDeps));

/** Com o app aberto, o aviso também aparece. */
export function configureReminderPresentation(): void {
  if (!areRemindersSupported()) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
