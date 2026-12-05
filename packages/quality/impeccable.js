// impeccable (pbakaus/impeccable, Apache-2.0) organises design work into modes: audit, critique,
// polish, distill, harden, animate, typeset. We already run checks that cover every one of them.
// This module maps each mode onto the checks that already exist, so the pipeline reports which
// mode's ground is covered, and refuses to run the same check twice under two mode names.

export const MODE_SOURCES = {
  audit: 'reference/audit.md — technical quality checks: a11y, perf, responsive',
  critique: 'reference/critique.md — UX design review with heuristic scoring',
  polish: 'reference/polish.md — final quality pass before shipping',
  distill: 'reference/distill.md — strip to essence, remove complexity',
  harden: 'reference/harden.md — production-ready: errors, i18n, edge cases',
  animate: 'reference/animate.md — purposeful animations and motion',
  typeset: 'reference/typeset.md — typography hierarchy and fonts'
};

// Each existing check belongs to exactly one mode. If a check is listed twice, the module throws at
// load time: that is the "same check twice under two names" failure the owner asked us to prevent.
export const MODE_CHECKS = {
  audit: [
    'a11y.skip_link',
    'a11y.focus_visible',
    'a11y.img_alt',
    'a11y.single_h1',
    'browser.overflow',
    'browser.available',
    'security.https_only',
    'security.third_party_origins',
    'weight.css',
    'weight.page'
  ],
  critique: ['design.unslop', 'content.title', 'content.caps'],
  animate: ['motion.reduced', 'motion.duration'],
  typeset: ['type.sizes', 'type.ratio', 'type.families', 'type.declared_fonts'],
  distill: ['palette.count', 'spacing.grid', 'shape.radius'],
  harden: [
    'links.internal',
    'security.no_inline_handlers',
    'security.no_secrets',
    'security.no_critical',
    'build.no_placeholders',
    'browser.console',
    'journeys.pass',
    'delivery.docs',
    'blockers.disclosed'
  ],
  polish: ['contrast.body', 'contrast.accent', 'contrast.button', 'palette.pure', 'seo.description', 'seo.jsonld', 'responsive.viewports']
};

export const MODE_NAMES = Object.keys(MODE_CHECKS);

/** A check id belongs to a mode when it matches exactly or carries a bracketed page suffix. */
function claims(modeId, checkId) {
  return checkId === modeId || checkId.startsWith(`${modeId}[`);
}

export function assertNoDoubleCoverage(mapping = MODE_CHECKS) {
  const owner = new Map();
  for (const [mode, ids] of Object.entries(mapping)) {
    for (const id of ids) {
      if (owner.has(id)) throw new Error(`check ${id} is claimed by both ${owner.get(id)} and ${mode}`);
      owner.set(id, mode);
    }
  }
  return owner.size;
}

/**
 * Report which impeccable modes the current run actually covers, from the checks the pipeline ran.
 * A mode with no matching check in the run is reported as uncovered rather than as passing.
 */
export function modeReport(checks = []) {
  const byMode = {};
  for (const mode of MODE_NAMES) {
    const ids = MODE_CHECKS[mode];
    const matched = checks.filter((c) => ids.some((id) => claims(id, c.id)));
    const failing = matched.filter((c) => c.status !== 'pass').map((c) => c.id);
    byMode[mode] = {
      source: MODE_SOURCES[mode],
      covered: matched.length > 0,
      checks: matched.length,
      passing: matched.length - failing.length,
      failing
    };
  }
  return {
    modes: byMode,
    coveredModes: MODE_NAMES.filter((m) => byMode[m].covered),
    uncoveredModes: MODE_NAMES.filter((m) => !byMode[m].covered),
    failingModes: MODE_NAMES.filter((m) => byMode[m].failing.length > 0)
  };
}

assertNoDoubleCoverage();
