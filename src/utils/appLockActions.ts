import {
  AppLockSettings,
  AuthCapability,
  AuthOutcome,
  LockDelay,
} from './appLock';

/** Dependências injetadas para a lógica ser testável sem módulos nativos. */
export interface AppLockDeps {
  getCapability: () => Promise<AuthCapability>;
  authenticate: (promptMessage: string) => Promise<AuthOutcome>;
  save: (settings: AppLockSettings) => Promise<void> | void;
}

export interface ToggleResult {
  changed: boolean;
  settings: AppLockSettings;
  /** Mensagem em português para mostrar à pessoa, quando houver. */
  message: string | null;
}

export const PROMPT_ENABLE = 'Confirme sua identidade para ligar o bloqueio do Guardô';
export const PROMPT_DISABLE = 'Confirme sua identidade para desligar o bloqueio do Guardô';
export const PROMPT_UNLOCK = 'Desbloqueie o Guardô';
export const FALLBACK_LABEL = 'Usar a senha do aparelho';

const CONFIRM_FAILED_MESSAGE =
  'Não foi possível confirmar sua identidade. Nada foi alterado.';

/**
 * Liga ou desliga o bloqueio. Os dois exigem autenticação bem-sucedida na hora.
 * Sem biometria nem senha no aparelho, não liga. Para desligar nesse caso não há
 * como autenticar, então permite desligar para ninguém ficar trancado fora.
 */
export async function toggleAppLock(
  current: AppLockSettings,
  enable: boolean,
  deps: AppLockDeps
): Promise<ToggleResult> {
  if (current.enabled === enable) {
    return { changed: false, settings: current, message: null };
  }

  const capability = await deps.getCapability();

  if (!capability.available) {
    if (enable) {
      return { changed: false, settings: current, message: capability.message };
    }
    const off = { ...current, enabled: false };
    await deps.save(off);
    return { changed: true, settings: off, message: null };
  }

  const outcome = await deps.authenticate(enable ? PROMPT_ENABLE : PROMPT_DISABLE);
  if (outcome === 'cancelled') {
    return { changed: false, settings: current, message: null };
  }
  if (outcome === 'unavailable') {
    if (enable) {
      return {
        changed: false,
        settings: current,
        message:
          'Este aparelho não tem Face ID, biometria nem senha configurados. Configure uma nos Ajustes do aparelho.',
      };
    }
    const off = { ...current, enabled: false };
    await deps.save(off);
    return { changed: true, settings: off, message: null };
  }
  if (outcome !== 'success') {
    return { changed: false, settings: current, message: CONFIRM_FAILED_MESSAGE };
  }

  const next = { ...current, enabled: enable };
  await deps.save(next);
  return { changed: true, settings: next, message: null };
}

/** Tentativa de desbloqueio: sem nenhuma autenticação no aparelho, retorna 'unavailable'. */
export async function attemptUnlock(
  deps: Pick<AppLockDeps, 'getCapability' | 'authenticate'>
): Promise<AuthOutcome> {
  const capability = await deps.getCapability();
  if (!capability.available) return 'unavailable';
  return deps.authenticate(PROMPT_UNLOCK);
}

export async function changeLockDelay(
  current: AppLockSettings,
  delay: LockDelay,
  save: AppLockDeps['save']
): Promise<AppLockSettings> {
  if (current.delay === delay) return current;
  const next = { ...current, delay };
  await save(next);
  return next;
}
