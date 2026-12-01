import {
  DEFAULT_APP_LOCK_SETTINGS,
  LOCK_DELAY_MS,
  LockEvent,
  LockState,
  UNAVAILABLE_RELEASE_NOTICE,
  createInitialLockState,
  lockReducer,
  mapAuthResult,
  parseAppLockSettings,
  resolveAuthCapability,
  serializeAppLockSettings,
  shouldAutoPrompt,
  shouldCoverContent,
  shouldLockAfterBackground,
} from '../appLock';

const on = (delay: 'immediate' | '1min' | '5min' = '1min') => ({
  enabled: true,
  delay,
});

function run(state: LockState, ...events: LockEvent[]): LockState {
  return events.reduce(lockReducer, state);
}

describe('configuração do bloqueio', () => {
  it('vem desligado e com 1 minuto por padrão', () => {
    expect(DEFAULT_APP_LOCK_SETTINGS).toEqual({ enabled: false, delay: '1min' });
    expect(parseAppLockSettings(null)).toEqual(DEFAULT_APP_LOCK_SETTINGS);
    expect(parseAppLockSettings('lixo{')).toEqual(DEFAULT_APP_LOCK_SETTINGS);
  });

  it('serializa e lê de volta, ignorando tempo inválido', () => {
    const s = on('5min');
    expect(parseAppLockSettings(serializeAppLockSettings(s))).toEqual(s);
    expect(parseAppLockSettings('{"enabled":true,"delay":"9h"}')).toEqual(on('1min'));
  });
});

describe('shouldLockAfterBackground', () => {
  const t0 = 1_000_000;

  it('nunca bloqueia com o bloqueio desligado', () => {
    expect(
      shouldLockAfterBackground({
        settings: { enabled: false, delay: 'immediate' },
        backgroundedAt: t0,
        now: t0 + 10 * 60_000,
      })
    ).toBe(false);
  });

  it('imediatamente bloqueia sempre que volta', () => {
    expect(
      shouldLockAfterBackground({ settings: on('immediate'), backgroundedAt: t0, now: t0 })
    ).toBe(true);
  });

  it('1 minuto: não bloqueia antes e bloqueia a partir de 60 s', () => {
    const base = { settings: on('1min'), backgroundedAt: t0 };
    expect(shouldLockAfterBackground({ ...base, now: t0 + LOCK_DELAY_MS['1min'] - 1 })).toBe(false);
    expect(shouldLockAfterBackground({ ...base, now: t0 + LOCK_DELAY_MS['1min'] })).toBe(true);
  });

  it('5 minutos: 4 min não bloqueia, 5 min bloqueia', () => {
    const base = { settings: on('5min'), backgroundedAt: t0 };
    expect(shouldLockAfterBackground({ ...base, now: t0 + 4 * 60_000 })).toBe(false);
    expect(shouldLockAfterBackground({ ...base, now: t0 + 5 * 60_000 })).toBe(true);
  });

  it('sem horário registrado não bloqueia; relógio voltando bloqueia', () => {
    expect(shouldLockAfterBackground({ settings: on(), backgroundedAt: null, now: t0 })).toBe(false);
    expect(shouldLockAfterBackground({ settings: on(), backgroundedAt: t0, now: t0 - 1 })).toBe(true);
  });
});

describe('capacidade de autenticação do aparelho', () => {
  it('sem biometria nem senha: indisponível, com mensagem em português', () => {
    const r = resolveAuthCapability({ hasHardware: true, enrolledLevel: 0 });
    expect(r.available).toBe(false);
    if (!r.available) expect(r.message).toMatch(/Configure/);
    const r2 = resolveAuthCapability({ hasHardware: false, enrolledLevel: 0 });
    expect(r2.available).toBe(false);
  });

  it('só senha (nível 1) ou biometria disponível', () => {
    expect(resolveAuthCapability({ hasHardware: false, enrolledLevel: 1 }).available).toBe(true);
    expect(resolveAuthCapability({ hasHardware: true, enrolledLevel: 3 }).available).toBe(true);
  });
});

describe('mapAuthResult', () => {
  it('mapeia sucesso, cancelamento, indisponível e falha', () => {
    expect(mapAuthResult({ success: true })).toBe('success');
    expect(mapAuthResult({ success: false, error: 'user_cancel' })).toBe('cancelled');
    expect(mapAuthResult({ success: false, error: 'system_cancel' })).toBe('cancelled');
    expect(mapAuthResult({ success: false, error: 'passcode_not_set' })).toBe('unavailable');
    expect(mapAuthResult({ success: false, error: 'not_enrolled' })).toBe('unavailable');
    expect(mapAuthResult({ success: false, error: 'authentication_failed' })).toBe('failed');
    expect(mapAuthResult({ success: false, error: 'lockout' })).toBe('failed');
  });
});

describe('máquina de estados do bloqueio', () => {
  it('partida a frio ligada nasce bloqueada; desligada nasce liberada', () => {
    expect(createInitialLockState(on()).phase).toBe('locked');
    expect(createInitialLockState(DEFAULT_APP_LOCK_SETTINGS).phase).toBe('unlocked');
  });

  it('enquanto lê a configuração não mostra dados e depois decide', () => {
    const s = createInitialLockState(null);
    expect(s.phase).toBe('loading');
    expect(shouldCoverContent(s)).toBe(true);
    expect(shouldAutoPrompt(s)).toBe(false);
    expect(lockReducer(s, { type: 'loaded', settings: on() }).phase).toBe('locked');
    expect(lockReducer(s, { type: 'loaded', settings: DEFAULT_APP_LOCK_SETTINGS }).phase).toBe(
      'unlocked'
    );
  });

  it('volta do segundo plano: bloqueia só se o tempo passou', () => {
    const base = createInitialLockState(on('1min'));
    const unlocked = run(base, { type: 'authBegin', purpose: 'unlock' }, {
      type: 'authEnd',
      purpose: 'unlock',
      outcome: 'success',
    });
    expect(unlocked.phase).toBe('unlocked');

    const quick = run(
      unlocked,
      { type: 'appState', next: 'inactive', now: 1000 },
      { type: 'appState', next: 'background', now: 1000 },
      { type: 'appState', next: 'inactive', now: 20_000 },
      { type: 'appState', next: 'active', now: 20_000 }
    );
    expect(quick.phase).toBe('unlocked');

    const slow = run(
      unlocked,
      { type: 'appState', next: 'background', now: 1000 },
      { type: 'appState', next: 'active', now: 1000 + 61_000 }
    );
    expect(slow.phase).toBe('locked');
    expect(shouldAutoPrompt(slow)).toBe(true);
  });

  it('cobre o conteúdo em inactive/background só com o bloqueio ligado', () => {
    const unlockedOn = { ...createInitialLockState(on()), phase: 'unlocked' as const };
    expect(shouldCoverContent(lockReducer(unlockedOn, { type: 'appState', next: 'inactive', now: 1 }))).toBe(true);
    expect(shouldCoverContent(lockReducer(unlockedOn, { type: 'appState', next: 'background', now: 1 }))).toBe(true);
    expect(shouldCoverContent(unlockedOn)).toBe(false);

    const off = createInitialLockState(DEFAULT_APP_LOCK_SETTINGS);
    expect(shouldCoverContent(lockReducer(off, { type: 'appState', next: 'inactive', now: 1 }))).toBe(false);
  });

  it('o prompt do sistema (inactive) não cobre nem bloqueia durante a autenticação', () => {
    const unlockedOn = { ...createInitialLockState(on('immediate')), phase: 'unlocked' as const };
    const s = run(
      unlockedOn,
      { type: 'authBegin', purpose: 'toggle' },
      { type: 'appState', next: 'inactive', now: 1 },
      { type: 'appState', next: 'background', now: 2 },
      { type: 'appState', next: 'active', now: 3 }
    );
    expect(shouldCoverContent({ ...s, appState: 'inactive' })).toBe(false);
    expect(s.phase).toBe('unlocked');
  });

  it('prompt automático dispara uma vez; cancelar/falhar não entra em loop', () => {
    let s = createInitialLockState(on());
    expect(shouldAutoPrompt(s)).toBe(true);

    s = lockReducer(s, { type: 'authBegin', purpose: 'unlock' });
    expect(shouldAutoPrompt(s)).toBe(false);

    // O prompt deixa o app inactive e depois active de novo.
    s = run(
      s,
      { type: 'appState', next: 'inactive', now: 1 },
      { type: 'appState', next: 'active', now: 2 },
      { type: 'authEnd', purpose: 'unlock', outcome: 'cancelled' }
    );
    expect(s.phase).toBe('locked');
    expect(shouldAutoPrompt(s)).toBe(false);

    s = run(
      s,
      { type: 'authBegin', purpose: 'unlock' },
      { type: 'authEnd', purpose: 'unlock', outcome: 'failed' }
    );
    expect(s.phase).toBe('locked');
    expect(shouldAutoPrompt(s)).toBe(false);

    s = run(
      s,
      { type: 'authBegin', purpose: 'unlock' },
      { type: 'authEnd', purpose: 'unlock', outcome: 'success' }
    );
    expect(s.phase).toBe('unlocked');
  });

  it('um novo bloqueio libera um novo prompt automático', () => {
    let s = createInitialLockState(on('immediate'));
    s = run(
      s,
      { type: 'authBegin', purpose: 'unlock' },
      { type: 'authEnd', purpose: 'unlock', outcome: 'success' },
      { type: 'appState', next: 'background', now: 5 },
      { type: 'appState', next: 'active', now: 6 }
    );
    expect(s.phase).toBe('locked');
    expect(shouldAutoPrompt(s)).toBe(true);
  });

  it('sem nenhuma autenticação no aparelho: libera, desliga e avisa', () => {
    const s = run(
      createInitialLockState(on()),
      { type: 'authBegin', purpose: 'unlock' },
      { type: 'authEnd', purpose: 'unlock', outcome: 'unavailable' }
    );
    expect(s.phase).toBe('unlocked');
    expect(s.settings.enabled).toBe(false);
    expect(s.notice).toBe(UNAVAILABLE_RELEASE_NOTICE);
    expect(shouldCoverContent(s)).toBe(false);
  });

  it('ligar/desligar (settingsChanged) deixa o app liberado', () => {
    const s = lockReducer(createInitialLockState(DEFAULT_APP_LOCK_SETTINGS), {
      type: 'settingsChanged',
      settings: on(),
    });
    expect(s.phase).toBe('unlocked');
    expect(s.settings.enabled).toBe(true);
  });
});
