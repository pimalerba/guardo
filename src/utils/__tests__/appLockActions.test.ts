/* eslint-disable @typescript-eslint/no-require-imports */
import {
  AppLockSettings,
  AuthCapability,
  AuthOutcome,
  DEFAULT_APP_LOCK_SETTINGS,
} from '../appLock';
import {
  FALLBACK_LABEL,
  PROMPT_ENABLE,
  attemptUnlock,
  changeLockDelay,
  toggleAppLock,
} from '../appLockActions';

const mockStore = new Map<string, string>();

jest.mock('expo-sqlite/kv-store', () => ({
  Storage: {
    getItemSync: (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null),
    getItemAsync: async (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null),
    setItemAsync: async (k: string, v: string) => {
      mockStore.set(k, v);
    },
  },
}));

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

const LocalAuth = require('expo-local-authentication');
const {
  authenticateDevice,
  getAuthCapability,
  loadAppLockSettings,
  loadAppLockSettingsSync,
  saveAppLockSettings,
} = require('../appLockNative');

function makeDeps(capability: AuthCapability, outcome: AuthOutcome) {
  return {
    getCapability: jest.fn().mockResolvedValue(capability),
    authenticate: jest.fn().mockResolvedValue(outcome),
    save: jest.fn().mockResolvedValue(undefined),
  };
}

const AVAILABLE: AuthCapability = { available: true };
const UNAVAILABLE: AuthCapability = { available: false, message: 'Configure uma senha.' };
const OFF = DEFAULT_APP_LOCK_SETTINGS;
const ON: AppLockSettings = { enabled: true, delay: '1min' };

beforeEach(() => {
  mockStore.clear();
  jest.clearAllMocks();
});

describe('ligar e desligar o bloqueio', () => {
  it('liga só depois de autenticar com sucesso', async () => {
    const deps = makeDeps(AVAILABLE, 'success');
    const r = await toggleAppLock(OFF, true, deps);
    expect(deps.authenticate).toHaveBeenCalledWith(PROMPT_ENABLE);
    expect(r.changed).toBe(true);
    expect(r.settings.enabled).toBe(true);
    expect(deps.save).toHaveBeenCalledWith({ enabled: true, delay: '1min' });
  });

  it('desligar também exige autenticação', async () => {
    const deps = makeDeps(AVAILABLE, 'success');
    const r = await toggleAppLock(ON, false, deps);
    expect(deps.authenticate).toHaveBeenCalledTimes(1);
    expect(r.settings.enabled).toBe(false);
  });

  it('cancelar ou falhar não altera nada', async () => {
    for (const outcome of ['cancelled', 'failed'] as const) {
      const deps = makeDeps(AVAILABLE, outcome);
      const on = await toggleAppLock(OFF, true, deps);
      const off = await toggleAppLock(ON, false, deps);
      expect(on.changed).toBe(false);
      expect(off.changed).toBe(false);
      expect(on.settings.enabled).toBe(false);
      expect(off.settings.enabled).toBe(true);
      expect(deps.save).not.toHaveBeenCalled();
    }
  });

  it('aparelho sem biometria nem senha: não liga e explica', async () => {
    const deps = makeDeps(UNAVAILABLE, 'success');
    const r = await toggleAppLock(OFF, true, deps);
    expect(r.changed).toBe(false);
    expect(r.message).toBe('Configure uma senha.');
    expect(deps.authenticate).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it('aparelho sem autenticação ainda permite desligar (sem trancar a pessoa)', async () => {
    const deps = makeDeps(UNAVAILABLE, 'success');
    const r = await toggleAppLock(ON, false, deps);
    expect(r.changed).toBe(true);
    expect(r.settings.enabled).toBe(false);
  });

  it('mudar o tempo mantém o bloqueio ligado', async () => {
    const save = jest.fn();
    const next = await changeLockDelay(ON, '5min', save);
    expect(next).toEqual({ enabled: true, delay: '5min' });
    expect(save).toHaveBeenCalledWith(next);
  });
});

describe('desbloqueio', () => {
  it('sem autenticação no aparelho retorna unavailable sem abrir prompt', async () => {
    const deps = makeDeps(UNAVAILABLE, 'success');
    expect(await attemptUnlock(deps)).toBe('unavailable');
    expect(deps.authenticate).not.toHaveBeenCalled();
  });

  it('repassa o resultado da autenticação', async () => {
    expect(await attemptUnlock(makeDeps(AVAILABLE, 'cancelled'))).toBe('cancelled');
    expect(await attemptUnlock(makeDeps(AVAILABLE, 'success'))).toBe('success');
  });
});

describe('integração com expo-local-authentication (mock)', () => {
  it('authenticateAsync usa textos em português e mantém a senha do aparelho como alternativa', async () => {
    LocalAuth.authenticateAsync.mockResolvedValue({ success: true });
    expect(await authenticateDevice('Desbloqueie o Guardô')).toBe('success');
    const opts = LocalAuth.authenticateAsync.mock.calls[0][0];
    expect(opts.promptMessage).toBe('Desbloqueie o Guardô');
    expect(opts.fallbackLabel).toBe(FALLBACK_LABEL);
    expect(opts.disableDeviceFallback).toBeUndefined();
  });

  it('cancelamento, falha e exceção viram resultados seguros', async () => {
    LocalAuth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
    expect(await authenticateDevice('x')).toBe('cancelled');
    LocalAuth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'authentication_failed' });
    expect(await authenticateDevice('x')).toBe('failed');
    LocalAuth.authenticateAsync.mockRejectedValueOnce(new Error('boom'));
    expect(await authenticateDevice('x')).toBe('failed');
  });

  it('capacidade usa hasHardwareAsync e getEnrolledLevelAsync', async () => {
    LocalAuth.hasHardwareAsync.mockResolvedValue(true);
    LocalAuth.getEnrolledLevelAsync.mockResolvedValue(0);
    expect((await getAuthCapability()).available).toBe(false);
    LocalAuth.getEnrolledLevelAsync.mockResolvedValue(1);
    expect((await getAuthCapability()).available).toBe(true);
  });

  it('guarda e lê a configuração no kv-store local', async () => {
    expect(loadAppLockSettingsSync()).toEqual(OFF);
    await saveAppLockSettings({ enabled: true, delay: '5min' });
    expect(loadAppLockSettingsSync()).toEqual({ enabled: true, delay: '5min' });
    expect(await loadAppLockSettings()).toEqual({ enabled: true, delay: '5min' });
  });
});
