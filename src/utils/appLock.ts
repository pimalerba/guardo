/**
 * Lógica pura do bloqueio do app (Face ID, biometria ou senha do aparelho).
 * Sem dependência de React nem de módulos nativos: tudo aqui é testável no Jest.
 */

export type LockDelay = 'immediate' | '1min' | '5min';

export const LOCK_DELAY_OPTIONS: { value: LockDelay; label: string }[] = [
  { value: 'immediate', label: 'Imediatamente' },
  { value: '1min', label: '1 minuto' },
  { value: '5min', label: '5 minutos' },
];

export const LOCK_DELAY_MS: Record<LockDelay, number> = {
  immediate: 0,
  '1min': 60 * 1000,
  '5min': 5 * 60 * 1000,
};

export const DEFAULT_LOCK_DELAY: LockDelay = '1min';

export interface AppLockSettings {
  enabled: boolean;
  delay: LockDelay;
}

export const DEFAULT_APP_LOCK_SETTINGS: AppLockSettings = {
  enabled: false,
  delay: DEFAULT_LOCK_DELAY,
};

/** Chave na área de configurações locais (kv-store). Nunca entra no backup. */
export const APP_LOCK_STORAGE_KEY = 'guardo_app_lock_settings';

function isLockDelay(value: unknown): value is LockDelay {
  return value === 'immediate' || value === '1min' || value === '5min';
}

export function parseAppLockSettings(raw: string | null | undefined): AppLockSettings {
  if (!raw) return { ...DEFAULT_APP_LOCK_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as { enabled?: unknown; delay?: unknown };
    return {
      enabled: parsed.enabled === true,
      delay: isLockDelay(parsed.delay) ? parsed.delay : DEFAULT_LOCK_DELAY,
    };
  } catch {
    return { ...DEFAULT_APP_LOCK_SETTINGS };
  }
}

export function serializeAppLockSettings(settings: AppLockSettings): string {
  return JSON.stringify({ enabled: settings.enabled, delay: settings.delay });
}

/**
 * Decide se o app deve bloquear ao voltar do segundo plano.
 * Relógio andando para trás (now < backgroundedAt) bloqueia por segurança.
 */
export function shouldLockAfterBackground(params: {
  settings: AppLockSettings;
  backgroundedAt: number | null;
  now: number;
}): boolean {
  const { settings, backgroundedAt, now } = params;
  if (!settings.enabled) return false;
  if (backgroundedAt === null) return false;
  if (now < backgroundedAt) return true;
  return now - backgroundedAt >= LOCK_DELAY_MS[settings.delay];
}

// ---------------------------------------------------------------------------
// Autenticação do aparelho
// ---------------------------------------------------------------------------

export type AuthOutcome = 'success' | 'cancelled' | 'failed' | 'unavailable';

/** Valores de SecurityLevel do expo-local-authentication. */
export const ENROLLED_LEVEL_NONE = 0;

export type AuthCapability =
  | { available: true }
  | { available: false; message: string };

export const NO_AUTH_MESSAGE =
  'Este aparelho não tem Face ID, biometria nem senha configurados. Configure uma senha ou biometria nos Ajustes do aparelho para usar o bloqueio.';

/** Aparelho sem biometria nem senha não pode usar o bloqueio. */
export function resolveAuthCapability(params: {
  hasHardware: boolean;
  enrolledLevel: number;
}): AuthCapability {
  const { hasHardware, enrolledLevel } = params;
  // Senha do aparelho conta mesmo sem sensor biométrico (hasHardware pode ser false).
  if (enrolledLevel > ENROLLED_LEVEL_NONE) return { available: true };
  return {
    available: false,
    message: hasHardware
      ? 'Nenhum Face ID, biometria ou senha está configurado neste aparelho. Configure um nos Ajustes do aparelho para usar o bloqueio.'
      : NO_AUTH_MESSAGE,
  };
}

export type RawAuthResult =
  | { success: true }
  | { success: false; error?: string };

export function mapAuthResult(result: RawAuthResult): AuthOutcome {
  if (result.success) return 'success';
  switch (result.error) {
    case 'user_cancel':
    case 'system_cancel':
    case 'app_cancel':
    case 'user_fallback':
      return 'cancelled';
    case 'not_enrolled':
    case 'passcode_not_set':
    case 'not_available':
      return 'unavailable';
    default:
      return 'failed';
  }
}

// ---------------------------------------------------------------------------
// Máquina de estados do bloqueio
// ---------------------------------------------------------------------------

export type LockPhase = 'loading' | 'unlocked' | 'locked';
export type LockAppState = 'active' | 'inactive' | 'background' | 'unknown' | 'extension';
export type AuthPurpose = 'unlock' | 'toggle';

export interface LockState {
  phase: LockPhase;
  settings: AppLockSettings;
  appState: LockAppState;
  /** Há um prompt do sistema aberto (o iOS deixa o app inactive nesse instante). */
  authenticating: boolean;
  /** O prompt automático já foi disparado para o bloqueio atual. */
  autoPrompted: boolean;
  backgroundedAt: number | null;
  /** Aviso a mostrar (ex.: bloqueio desligado por falta de senha no aparelho). */
  notice: string | null;
}

export type LockEvent =
  | { type: 'loaded'; settings: AppLockSettings }
  | { type: 'settingsChanged'; settings: AppLockSettings }
  | { type: 'appState'; next: LockAppState; now: number }
  | { type: 'authBegin'; purpose: AuthPurpose }
  | { type: 'authEnd'; purpose: AuthPurpose; outcome: AuthOutcome }
  | { type: 'dismissNotice' };

export const UNAVAILABLE_RELEASE_NOTICE =
  'Este aparelho não tem mais senha nem biometria configuradas. Para você não ficar sem acesso aos seus dados, o bloqueio do Guardô foi desligado. Configure uma senha no aparelho e ligue o bloqueio de novo.';

/** Estado inicial. `settings` nulo = ainda não lido: nada é mostrado. */
export function createInitialLockState(
  settings: AppLockSettings | null,
  appState: LockAppState = 'active'
): LockState {
  const base = {
    appState,
    authenticating: false,
    autoPrompted: false,
    backgroundedAt: null,
    notice: null,
  };
  if (settings === null) {
    return { ...base, phase: 'loading', settings: { ...DEFAULT_APP_LOCK_SETTINGS } };
  }
  return {
    ...base,
    settings,
    // Partida a frio: com o bloqueio ligado, o app já nasce bloqueado.
    phase: settings.enabled ? 'locked' : 'unlocked',
  };
}

export function lockReducer(state: LockState, event: LockEvent): LockState {
  switch (event.type) {
    case 'loaded': {
      if (state.phase !== 'loading') return state;
      return {
        ...state,
        settings: event.settings,
        phase: event.settings.enabled ? 'locked' : 'unlocked',
      };
    }
    case 'settingsChanged': {
      // Chamado após ligar/desligar com autenticação bem-sucedida (já desbloqueado).
      return {
        ...state,
        settings: event.settings,
        phase: 'unlocked',
        backgroundedAt: null,
        autoPrompted: false,
      };
    }
    case 'appState': {
      const { next, now } = event;
      if (next === state.appState) return state;
      const withState = { ...state, appState: next };

      if (next === 'background') {
        // O prompt de autenticação não conta como ida ao segundo plano.
        if (state.authenticating || state.phase !== 'unlocked') return withState;
        return { ...withState, backgroundedAt: now };
      }

      if (next === 'active') {
        if (state.phase !== 'unlocked' || state.authenticating) return withState;
        const lock = shouldLockAfterBackground({
          settings: state.settings,
          backgroundedAt: state.backgroundedAt,
          now,
        });
        if (lock) {
          return { ...withState, phase: 'locked', autoPrompted: false, backgroundedAt: null };
        }
        return { ...withState, backgroundedAt: null };
      }

      return withState;
    }
    case 'authBegin': {
      return {
        ...state,
        authenticating: true,
        autoPrompted: event.purpose === 'unlock' ? true : state.autoPrompted,
      };
    }
    case 'authEnd': {
      const done = { ...state, authenticating: false };
      if (event.purpose !== 'unlock') return done;
      if (event.outcome === 'success') {
        return { ...done, phase: 'unlocked', backgroundedAt: null };
      }
      if (event.outcome === 'unavailable') {
        // Sem nenhuma autenticação no aparelho: libera e desliga o bloqueio.
        return {
          ...done,
          phase: 'unlocked',
          backgroundedAt: null,
          settings: { ...state.settings, enabled: false },
          notice: UNAVAILABLE_RELEASE_NOTICE,
        };
      }
      // Cancelou ou falhou: continua bloqueado, sem novo prompt automático.
      return done;
    }
    case 'dismissNotice':
      return { ...state, notice: null };
    default:
      return state;
  }
}

/** O prompt automático dispara uma única vez por bloqueio. */
export function shouldAutoPrompt(state: LockState): boolean {
  return (
    state.phase === 'locked' &&
    state.appState === 'active' &&
    !state.authenticating &&
    !state.autoPrompted
  );
}

/** Conteúdo coberto: lendo estado, bloqueado, ou no seletor de apps com bloqueio ligado. */
export function shouldCoverContent(state: LockState): boolean {
  if (state.phase === 'loading' || state.phase === 'locked') return true;
  if (!state.settings.enabled) return false;
  // O prompt do Face ID deixa o app inactive por um instante: não cobrir nesse caso.
  if (state.authenticating) return false;
  return state.appState === 'inactive' || state.appState === 'background';
}
