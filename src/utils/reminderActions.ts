/**
 * Ações dos lembretes (ligar, mudar preferências e reagendar) com as dependências
 * nativas injetadas, para serem testadas sem aparelho.
 */
import { RecurringRuleWithCategory, UpcomingCardInvoice } from '@/types';
import {
  buildReminders,
  getReminderLookaheadDays,
  Reminder,
  REMINDER_ID_PREFIX,
  ReminderPrefs,
  toLocalYMD,
} from './reminders';

export const REMINDER_PERMISSION_DENIED_MESSAGE =
  'O Guardô não tem permissão para enviar notificações, então os lembretes continuam desligados. Para usar, permita as notificações nos Ajustes do aparelho e ligue de novo.';

export const REMINDER_PERMISSION_REVOKED_MESSAGE =
  'As notificações estão desativadas nos Ajustes do aparelho. Enquanto isso, nenhum aviso é criado.';

export interface ToggleRemindersDeps {
  /** Mostra o pedido do sistema, se ainda puder; devolve se há permissão. */
  requestPermission: () => Promise<boolean>;
  save: (prefs: ReminderPrefs) => Promise<void>;
}

export interface ToggleRemindersResult {
  prefs: ReminderPrefs;
  changed: boolean;
  /** A pessoa não deu permissão: o interruptor fica desligado. */
  denied: boolean;
}

/** Único lugar que pede permissão: o momento em que a pessoa liga o interruptor. */
export async function toggleReminders(
  current: ReminderPrefs,
  enabled: boolean,
  deps: ToggleRemindersDeps
): Promise<ToggleRemindersResult> {
  if (enabled && !(await deps.requestPermission())) {
    return { prefs: current, changed: false, denied: true };
  }
  const prefs = { ...current, enabled };
  await deps.save(prefs);
  return { prefs, changed: true, denied: false };
}

export interface ReminderSyncDeps {
  isSupported: () => boolean;
  loadPrefs: () => Promise<ReminderPrefs>;
  /** Só consulta, nunca pede. */
  hasPermission: () => Promise<boolean>;
  loadRules: () => Promise<RecurringRuleWithCategory[]>;
  loadInvoices: (today: string, days: number) => Promise<UpcomingCardInvoice[]>;
  listScheduledIds: () => Promise<string[]>;
  cancel: (id: string) => Promise<void>;
  schedule: (reminder: Reminder) => Promise<void>;
  now: () => Date;
}

async function cancelOwnReminders(deps: ReminderSyncDeps): Promise<void> {
  const ids = await deps.listScheduledIds();
  for (const id of ids) {
    if (id.startsWith(REMINDER_ID_PREFIX)) await deps.cancel(id);
  }
}

/** Reagenda tudo: cancela só os avisos do Guardô e agenda de novo. */
export async function syncReminders(deps: ReminderSyncDeps): Promise<number> {
  if (!deps.isSupported()) return 0;
  const prefs = await deps.loadPrefs();
  if (!prefs.enabled || !(await deps.hasPermission())) {
    await cancelOwnReminders(deps);
    return 0;
  }

  // Lê tudo antes de cancelar: um erro de leitura não apaga os avisos que já existem.
  const today = toLocalYMD(deps.now());
  const rules = await deps.loadRules();
  const invoices = await deps.loadInvoices(today, getReminderLookaheadDays(prefs.leadDays));

  await cancelOwnReminders(deps);

  let scheduled = 0;
  for (const reminder of buildReminders({ now: deps.now(), rules, invoices, prefs })) {
    // O horário pode ter passado enquanto os anteriores eram agendados.
    if (reminder.fireAt.getTime() <= deps.now().getTime()) continue;
    try {
      await deps.schedule(reminder);
      scheduled += 1;
    } catch (err) {
      console.warn('Não foi possível agendar um lembrete:', err);
    }
  }
  return scheduled;
}

/**
 * Enfileira as reexecuções: nunca duas ao mesmo tempo (duplicaria avisos) e, enquanto
 * uma espera a vez, novos pedidos se juntam a ela.
 */
export function createSyncQueue(run: () => Promise<unknown>): () => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  let waiting: Promise<void> | null = null;

  return () => {
    if (waiting) return waiting;
    const next = tail.then(async () => {
      waiting = null;
      try {
        await run();
      } catch (err) {
        console.warn('Não foi possível reagendar os lembretes:', err);
      }
    });
    waiting = next;
    tail = next;
    return next;
  };
}
