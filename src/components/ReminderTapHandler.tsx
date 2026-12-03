import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { router, useRootNavigationState } from 'expo-router';
import { getReminderInvoiceTarget } from '@/utils/reminders';

/**
 * Toque no aviso: o sistema já abre o app; se for de fatura, abre também a tela
 * daquele cartão e mês. Com o bloqueio ligado, a tela de bloqueio fica por cima
 * até a pessoa se autenticar.
 */
export function ReminderTapHandler() {
  const response = Notifications.useLastNotificationResponse();
  const navigationKey = useRootNavigationState()?.key;

  useEffect(() => {
    if (!response || !navigationKey) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const target = getReminderInvoiceTarget(response.notification.request.content.data);
    // Marca como tratado para não navegar de novo numa próxima abertura.
    Notifications.clearLastNotificationResponse();
    if (!target) return;
    router.push({
      pathname: '/(tabs)/more/cards/[id]/invoice',
      params: { id: target.cardId, month: target.invoiceMonth },
    } as any);
  }, [response, navigationKey]);

  return null;
}
