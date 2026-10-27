import { validateBackupPayload } from '../backup';

const demoPayload = require('../../../docs/loja/backup-demo.json');

describe('Validação do arquivo demo para loja (docs/loja/backup-demo.json)', () => {
  it('o arquivo de backup demo é um JSON válido e passa em 100% das validações estruturais e relacionais', () => {
    expect(demoPayload).toBeDefined();

    const result = validateBackupPayload(demoPayload);

    if (!result.valid) {
      throw new Error(`Validação falhou: ${result.error}`);
    }

    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.payload).toBeDefined();

    const payload = result.payload!;
    expect(payload.app).toBe('Clayfin');
    expect(payload.version).toBe(2);

    // Valida presença de registros de cada domínio
    expect(payload.data.categories.length).toBeGreaterThan(0);
    expect(payload.data.transactions.length).toBeGreaterThan(0);
    expect(payload.data.budgets.length).toBeGreaterThan(0);
    expect(payload.data.goals.length).toBeGreaterThan(0);
    expect(payload.data.goal_contributions.length).toBeGreaterThan(0);
    expect(payload.data.recurring_rules?.length).toBeGreaterThan(0);

    // Valida que todos os recurring_rule_id nas transações existem nas regras
    const ruleIds = new Set((payload.data.recurring_rules || []).map((r) => r.id));
    for (const tx of payload.data.transactions) {
      if (tx.recurring_rule_id) {
        expect(ruleIds.has(tx.recurring_rule_id)).toBe(true);
      }
    }
  });
});
