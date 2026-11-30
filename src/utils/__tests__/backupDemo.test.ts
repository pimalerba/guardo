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
    expect(payload.app).toBe('Guardô');
    expect(payload.version).toBe(3);

    // Valida presença de registros de cada domínio
    expect(payload.data.categories.length).toBeGreaterThan(0);
    expect(payload.data.transactions.length).toBeGreaterThan(0);
    expect(payload.data.budgets.length).toBeGreaterThan(0);
    expect(payload.data.goals.length).toBeGreaterThan(0);
    expect(payload.data.goal_contributions.length).toBeGreaterThan(0);
    expect(payload.data.recurring_rules?.length).toBeGreaterThan(0);

    // Cartão, compra à vista, compra parcelada e pagamento de fatura
    expect(payload.data.credit_cards).toHaveLength(1);
    expect(payload.data.card_payments).toHaveLength(1);
    const cardTxs = payload.data.transactions.filter((t) => t.card_id);
    expect(cardTxs.some((t) => !t.installment_group_id)).toBe(true);
    const parcels = cardTxs.filter((t) => t.installment_group_id);
    expect(parcels.length).toBeGreaterThan(1);
    expect(new Set(parcels.map((p) => p.installment_total))).toEqual(new Set([parcels.length]));
    expect(payload.data.card_payments![0].card_id).toBe(payload.data.credit_cards![0].id);

    // Regra recorrente no cartão, com uma ocorrência lançada nele
    const cardRule = payload.data.recurring_rules!.find((r) => r.card_id);
    expect(cardRule?.card_id).toBe(payload.data.credit_cards![0].id);
    expect(cardRule?.type).toBe('expense');
    expect(
      cardTxs.some((t) => t.recurring_rule_id === cardRule?.id && !t.installment_group_id)
    ).toBe(true);

    // Valida que todos os recurring_rule_id nas transações existem nas regras
    const ruleIds = new Set((payload.data.recurring_rules || []).map((r) => r.id));
    for (const tx of payload.data.transactions) {
      if (tx.recurring_rule_id) {
        expect(ruleIds.has(tx.recurring_rule_id)).toBe(true);
      }
    }
  });
});
