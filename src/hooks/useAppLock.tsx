import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { AppState } from 'react-native';
import {
  AppLockSettings,
  DEFAULT_APP_LOCK_SETTINGS,
  LockDelay,
  LockState,
  createInitialLockState,
  lockReducer,
  shouldAutoPrompt,
  shouldCoverContent,
} from '@/utils/appLock';
import {
  attemptUnlock,
  changeLockDelay,
  toggleAppLock,
  type ToggleResult,
} from '@/utils/appLockActions';
import {
  authenticateDevice,
  getAuthCapability,
  loadAppLockSettings,
  loadAppLockSettingsSync,
  saveAppLockSettings,
} from '@/utils/appLockNative';

interface AppLockContextValue {
  state: LockState;
  settings: AppLockSettings;
  isCovered: boolean;
  isLocked: boolean;
  unlock: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<ToggleResult>;
  setDelay: (delay: LockDelay) => Promise<void>;
  dismissNotice: () => void;
}

const AppLockContext = createContext<AppLockContextValue | null>(null);

const deps = {
  getCapability: getAuthCapability,
  authenticate: authenticateDevice,
  save: saveAppLockSettings,
};

function initState(): LockState {
  // Leitura síncrona: com o bloqueio ligado o app já nasce bloqueado, sem piscar dados.
  const sync = loadAppLockSettingsSync();
  const appState = AppState.currentState;
  return createInitialLockState(
    sync,
    appState === 'inactive' || appState === 'background' ? appState : 'active'
  );
}

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(lockReducer, undefined, initState);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Fallback assíncrono caso a leitura síncrona não esteja disponível.
  useEffect(() => {
    if (state.phase !== 'loading') return;
    let mounted = true;
    loadAppLockSettings().then((settings) => {
      if (mounted) dispatch({ type: 'loaded', settings });
    });
    return () => {
      mounted = false;
    };
  }, [state.phase]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      dispatch({ type: 'appState', next, now: Date.now() });
    });
    return () => sub.remove();
  }, []);

  const unlock = useCallback(async () => {
    if (stateRef.current.authenticating) return;
    dispatch({ type: 'authBegin', purpose: 'unlock' });
    const outcome = await attemptUnlock(deps);
    if (outcome === 'unavailable') {
      // Liberado e desligado: ninguém fica trancado fora dos próprios dados.
      await saveAppLockSettings({ ...stateRef.current.settings, enabled: false }).catch(
        () => {}
      );
    }
    dispatch({ type: 'authEnd', purpose: 'unlock', outcome });
  }, []);

  // Prompt automático: uma única vez por bloqueio. Depois, só pelo botão.
  useEffect(() => {
    if (shouldAutoPrompt(state)) {
      unlock();
    }
  }, [state, unlock]);

  const setEnabled = useCallback(async (enabled: boolean) => {
    dispatch({ type: 'authBegin', purpose: 'toggle' });
    try {
      const result = await toggleAppLock(stateRef.current.settings, enabled, deps);
      if (result.changed) {
        dispatch({ type: 'settingsChanged', settings: result.settings });
      }
      return result;
    } finally {
      dispatch({ type: 'authEnd', purpose: 'toggle', outcome: 'success' });
    }
  }, []);

  const setDelay = useCallback(async (delay: LockDelay) => {
    const next = await changeLockDelay(
      stateRef.current.settings,
      delay,
      saveAppLockSettings
    );
    dispatch({ type: 'settingsChanged', settings: next });
  }, []);

  const dismissNotice = useCallback(() => dispatch({ type: 'dismissNotice' }), []);

  const value = useMemo<AppLockContextValue>(
    () => ({
      state,
      settings: state.settings,
      isCovered: shouldCoverContent(state),
      isLocked: state.phase !== 'unlocked',
      unlock,
      setEnabled,
      setDelay,
      dismissNotice,
    }),
    [state, unlock, setEnabled, setDelay, dismissNotice]
  );

  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
}

export function useAppLock(): AppLockContextValue {
  const ctx = useContext(AppLockContext);
  if (!ctx) {
    return {
      state: createInitialLockState(DEFAULT_APP_LOCK_SETTINGS),
      settings: DEFAULT_APP_LOCK_SETTINGS,
      isCovered: false,
      isLocked: false,
      unlock: async () => {},
      setEnabled: async () => ({ changed: false, settings: DEFAULT_APP_LOCK_SETTINGS, message: null }),
      setDelay: async () => {},
      dismissNotice: () => {},
    };
  }
  return ctx;
}
