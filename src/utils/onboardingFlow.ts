/**
 * Regras da introdução (onboarding), separadas da tela para serem testadas.
 *
 * Primeira vez: "Pular" e o último botão gravam que a introdução foi concluída e
 * vão para a Home. Modo de rever (aberto pelo menu Mais): nada é gravado, e os dois
 * apenas fecham a tela e voltam para onde o usuário estava.
 */

export type OnboardingMode = 'first-run' | 'replay';

/** Parâmetro de rota que liga o modo de rever: /onboarding?replay=1. */
export const REPLAY_PARAM_NAME = 'replay';
export const REPLAY_PARAM_VALUE = '1';
export const REPLAY_ROUTE_PARAMS = { [REPLAY_PARAM_NAME]: REPLAY_PARAM_VALUE };

export function getOnboardingMode(param: string | string[] | undefined): OnboardingMode {
  const value = Array.isArray(param) ? param[0] : param;
  return value === REPLAY_PARAM_VALUE ? 'replay' : 'first-run';
}

export function getFinalButtonLabel(mode: OnboardingMode): string {
  return mode === 'replay' ? 'Fechar' : 'Começar a Usar o Guardô';
}

export interface FinishActions {
  /** Grava o onboarding_completed e atualiza o cache (só na primeira vez). */
  complete: () => Promise<unknown>;
  /** Vai para a Home, trocando a rota atual (só na primeira vez). */
  goHome: () => void;
  /** Fecha a tela e volta para a anterior (só no modo de rever). */
  goBack: () => void;
}

/** Termina a introdução pelo "Pular" ou pelo botão do último slide. */
export async function finishOnboarding(
  mode: OnboardingMode,
  actions: FinishActions
): Promise<void> {
  if (mode === 'replay') {
    actions.goBack();
    return;
  }
  await actions.complete();
  actions.goHome();
}

/** Itens do menu Mais que levam aos guias: Como usar e Rever introdução, nessa ordem. */
export interface GuideMenuItem {
  id: 'how-to' | 'replay-intro';
  title: string;
  description: string;
  pathname: string;
  params?: Record<string, string>;
}

export const GUIDE_MENU_ITEMS: GuideMenuItem[] = [
  {
    id: 'how-to',
    title: 'Como usar o Guardô',
    description: 'Guia rápido de lançamentos, orçamento, cofrinhos e backup',
    pathname: '/(tabs)/more/how-to',
  },
  {
    id: 'replay-intro',
    title: 'Rever introdução',
    description: 'Veja de novo os slides de boas-vindas',
    pathname: '/onboarding',
    params: REPLAY_ROUTE_PARAMS,
  },
];
