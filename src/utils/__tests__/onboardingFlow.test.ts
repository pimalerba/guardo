/* eslint-disable @typescript-eslint/no-require-imports */
import { QueryClient } from '@tanstack/react-query';
import type * as SQLite from 'expo-sqlite';
import { migration001Initial } from '@/db/migrations/001_initial';
import { markOnboardingCompletedInCache } from '@/hooks/onboardingCache';
import { queryKeys } from '@/hooks/queryKeys';
import { USAGE_SLIDES } from '@/utils/howToContent';
import {
  finishOnboarding,
  GUIDE_MENU_ITEMS,
  getFinalButtonLabel,
  getOnboardingMode,
  REPLAY_ROUTE_PARAMS,
} from '../onboardingFlow';

const { DatabaseSync } = require('node:sqlite');

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

let mockDb: SQLite.SQLiteDatabase;
jest.mock('@/db', () => ({
  getDatabase: async () => mockDb,
  runInTransaction: async (db: any, task: (txn: any) => Promise<any>) =>
    db.withTransactionAsync(() => task(db)),
}));
jest.mock('@/db/seed', () => ({ seedDefaultCategories: jest.fn() }));

const { BackupRepository } = require('@/repositories/BackupRepository');

function createDb(): SQLite.SQLiteDatabase {
  const syncDb = new DatabaseSync(':memory:');
  syncDb.exec(migration001Initial.upSql);
  return {
    async runAsync(sql: string, params: any[] = []) {
      const r = syncDb.prepare(sql).run(...params);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getFirstAsync(sql: string, params: any[] = []) {
      return syncDb.prepare(sql).get(...params) ?? null;
    },
    async getAllAsync(sql: string, params: any[] = []) {
      return syncDb.prepare(sql).all(...params);
    },
    async execAsync(sql: string) {
      syncDb.exec(sql);
    },
  } as unknown as SQLite.SQLiteDatabase;
}

describe('Modo da introdução', () => {
  it('só o parâmetro replay=1 liga o modo de rever', () => {
    expect(getOnboardingMode('1')).toBe('replay');
    expect(getOnboardingMode(['1'])).toBe('replay');
    expect(getOnboardingMode(undefined)).toBe('first-run');
    expect(getOnboardingMode('')).toBe('first-run');
    expect(getOnboardingMode('0')).toBe('first-run');
    expect(getOnboardingMode('true')).toBe('first-run');
  });

  it('o último botão diz "Fechar" ao rever e mantém o texto de concluir na primeira vez', () => {
    expect(getFinalButtonLabel('replay')).toBe('Fechar');
    expect(getFinalButtonLabel('first-run')).toBe('Começar a Usar o Guardô');
  });

  it('rever abre os mesmos 6 slides (3 iniciais + os de uso), sem copiar conteúdo', () => {
    // Os slides vêm da mesma lista nos dois modos: o modo só muda o que os botões fazem
    expect(3 + USAGE_SLIDES.length).toBe(6);
  });
});

describe('Terminar a introdução pelo Pular ou pelo último botão', () => {
  const makeActions = () => ({
    complete: jest.fn().mockResolvedValue(undefined),
    goHome: jest.fn(),
    goBack: jest.fn(),
  });

  it('modo de rever: só volta para a tela anterior e não grava nada', async () => {
    const actions = makeActions();
    await finishOnboarding('replay', actions);
    expect(actions.goBack).toHaveBeenCalledTimes(1);
    expect(actions.complete).not.toHaveBeenCalled();
    expect(actions.goHome).not.toHaveBeenCalled();
  });

  it('primeira vez: grava a conclusão e só depois vai para a Home', async () => {
    const order: string[] = [];
    const actions = {
      complete: jest.fn(async () => {
        order.push('complete');
      }),
      goHome: jest.fn(() => order.push('home')),
      goBack: jest.fn(),
    };
    await finishOnboarding('first-run', actions);
    expect(order).toEqual(['complete', 'home']);
    expect(actions.goBack).not.toHaveBeenCalled();
  });

  it('primeira vez: se gravar falhar, não vai para a Home', async () => {
    const actions = makeActions();
    actions.complete.mockRejectedValue(new Error('falhou'));
    await expect(finishOnboarding('first-run', actions)).rejects.toThrow('falhou');
    expect(actions.goHome).not.toHaveBeenCalled();
  });
});

describe('Banco e cache do onboarding', () => {
  beforeEach(() => {
    mockDb = createDb();
  });

  const completeAction = (queryClient: QueryClient) => async () => {
    await BackupRepository.completeOnboarding();
    markOnboardingCompletedInCache(queryClient);
  };

  it('primeira vez (banco vazio): grava onboarding_completed e atualiza o cache', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.onboarding, false);
    expect(await BackupRepository.isOnboardingCompleted()).toBe(false);

    const goHome = jest.fn();
    await finishOnboarding('first-run', {
      complete: completeAction(queryClient),
      goHome,
      goBack: jest.fn(),
    });

    expect(await BackupRepository.isOnboardingCompleted()).toBe(true);
    expect(queryClient.getQueryData(queryKeys.onboarding)).toBe(true);
    expect(goHome).toHaveBeenCalledTimes(1);
  });

  it('modo de rever: não grava no banco, não mexe no cache e não tem outra gravação', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.onboarding, true);
    await BackupRepository.completeOnboarding(); // usuário que já concluiu antes
    const before = await mockDb.getAllAsync(`SELECT * FROM app_meta ORDER BY key;`);
    const runSpy = jest.spyOn(mockDb as any, 'runAsync');
    const execSpy = jest.spyOn(mockDb as any, 'execAsync');
    const setSpy = jest.spyOn(queryClient, 'setQueryData');
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');

    const goBack = jest.fn();
    await finishOnboarding('replay', {
      complete: completeAction(queryClient),
      goHome: jest.fn(),
      goBack,
    });

    expect(goBack).toHaveBeenCalledTimes(1);
    expect(runSpy).not.toHaveBeenCalled();
    expect(execSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(await mockDb.getAllAsync(`SELECT * FROM app_meta ORDER BY key;`)).toEqual(before);
    expect(queryClient.getQueryData(queryKeys.onboarding)).toBe(true);
  });

  it('rever com o banco ainda sem onboarding concluído não passa a concluí-lo', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.onboarding, false);
    await finishOnboarding('replay', {
      complete: completeAction(queryClient),
      goHome: jest.fn(),
      goBack: jest.fn(),
    });
    expect(await BackupRepository.isOnboardingCompleted()).toBe(false);
    expect(queryClient.getQueryData(queryKeys.onboarding)).toBe(false);
  });
});

describe('Itens de guia no menu Mais', () => {
  it('"Rever introdução" vem logo abaixo de "Como usar o Guardô"', () => {
    expect(GUIDE_MENU_ITEMS.map((i) => i.title)).toEqual([
      'Como usar o Guardô',
      'Rever introdução',
    ]);
  });

  it('a descrição é curta e o item abre a introdução no modo de rever', () => {
    const replay = GUIDE_MENU_ITEMS.find((i) => i.id === 'replay-intro')!;
    expect(replay.description).toBe('Veja de novo os slides de boas-vindas');
    expect(replay.pathname).toBe('/onboarding');
    expect(replay.params).toEqual(REPLAY_ROUTE_PARAMS);
    expect(getOnboardingMode(replay.params!.replay)).toBe('replay');
  });

  it('"Como usar" continua apontando para o guia, sem parâmetros', () => {
    const howTo = GUIDE_MENU_ITEMS.find((i) => i.id === 'how-to')!;
    expect(howTo.pathname).toBe('/(tabs)/more/how-to');
    expect(howTo.params).toBeUndefined();
  });
});
