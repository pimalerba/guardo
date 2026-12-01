import * as LocalAuthentication from 'expo-local-authentication';
import { Storage } from 'expo-sqlite/kv-store';
import {
  APP_LOCK_STORAGE_KEY,
  AppLockSettings,
  AuthCapability,
  AuthOutcome,
  mapAuthResult,
  parseAppLockSettings,
  resolveAuthCapability,
  serializeAppLockSettings,
} from './appLock';
import { FALLBACK_LABEL } from './appLockActions';

/**
 * A configuração fica no kv-store local (o mesmo do tema), fora do SQLite e fora
 * do backup. "Limpar dados" e "Importar backup" só mexem em tabelas do SQLite.
 */
export function loadAppLockSettingsSync(): AppLockSettings | null {
  try {
    return parseAppLockSettings(Storage.getItemSync(APP_LOCK_STORAGE_KEY));
  } catch {
    return null;
  }
}

export async function loadAppLockSettings(): Promise<AppLockSettings> {
  try {
    return parseAppLockSettings(await Storage.getItemAsync(APP_LOCK_STORAGE_KEY));
  } catch (err) {
    console.warn('Não foi possível ler a configuração do bloqueio:', err);
    return parseAppLockSettings(null);
  }
}

export async function saveAppLockSettings(settings: AppLockSettings): Promise<void> {
  await Storage.setItemAsync(APP_LOCK_STORAGE_KEY, serializeAppLockSettings(settings));
}

export async function getAuthCapability(): Promise<AuthCapability> {
  try {
    const [hasHardware, enrolledLevel] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.getEnrolledLevelAsync(),
    ]);
    return resolveAuthCapability({ hasHardware, enrolledLevel });
  } catch {
    return resolveAuthCapability({ hasHardware: false, enrolledLevel: 0 });
  }
}

/** Sem disableDeviceFallback: a senha do aparelho continua como alternativa. */
export async function authenticateDevice(promptMessage: string): Promise<AuthOutcome> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancelar',
      fallbackLabel: FALLBACK_LABEL,
    });
    return mapAuthResult(result);
  } catch {
    return 'failed';
  }
}
