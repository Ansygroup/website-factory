// Model router (blueprint section 15). Phase 1 ships the deterministic provider only: no client
// project data leaves the machine unless an operator explicitly enables an external provider.
export const PROVIDERS = {
  deterministic: {
    id: 'deterministic',
    class: 'local-rules',
    costPerCallUsd: 0,
    notes: 'Structural analysis and generation in trusted code. No network, no model, no data egress.'
  }
};

export class ProviderDisabled extends Error {
  constructor(message) {
    super(message);
    this.code = 'PROVIDER_DISABLED';
  }
}

export function createModelRouter({ enabledProviders = ['deterministic'] } = {}) {
  const usage = [];

  function route({ taskClass }) {
    const table = {
      classify: 'deterministic',
      summarize: 'deterministic',
      plan: 'deterministic',
      design: 'deterministic',
      code: 'deterministic',
      critique: 'deterministic'
    };
    const providerId = table[taskClass] || 'deterministic';
    if (!enabledProviders.includes(providerId)) {
      throw new ProviderDisabled(`provider ${providerId} is not enabled for this deployment`);
    }
    return PROVIDERS[providerId];
  }

  function record({ provider, taskClass, units = 0, costUsd = 0, meta = {} }) {
    const entry = { provider: provider.id, taskClass, units, costUsd, meta, at: new Date().toISOString() };
    usage.push(entry);
    return entry;
  }

  return { route, record, usage: () => usage.slice(), enabledProviders: enabledProviders.slice() };
}
