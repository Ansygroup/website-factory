// Lifecycle and task state machines (blueprint sections 2.2 and 2.3). Agents never set state
// directly: every transition goes through transitionProject()/transitionTask() here.
export const PROJECT_STATES = [
  'draft', 'intake_ready', 'researching', 'design_proposal', 'design_approved_or_auto_selected',
  'architecture_planned', 'building', 'validating', 'repairing', 'quality_gate', 'packaged',
  'deployment_pending', 'deployed', 'monitoring', 'completed',
  'blocked', 'cancelled', 'failed', 'paused_budget', 'needs_review'
];

const LINEAR = [
  'draft', 'intake_ready', 'researching', 'design_proposal', 'design_approved_or_auto_selected',
  'architecture_planned', 'building', 'validating', 'repairing', 'quality_gate', 'packaged',
  'deployment_pending', 'deployed', 'monitoring', 'completed'
];

export const PROJECT_TRANSITIONS = (() => {
  const map = new Map();
  for (let i = 0; i < LINEAR.length; i += 1) {
    const next = new Set();
    if (i + 1 < LINEAR.length) next.add(LINEAR[i + 1]);
    if (LINEAR[i] === 'validating') next.add('repairing');
    if (LINEAR[i] === 'repairing') next.add('validating');
    if (LINEAR[i] === 'quality_gate') { next.add('needs_review'); next.add('packaged'); }
    map.set(LINEAR[i], next);
  }
  map.set('needs_review', new Set(['quality_gate', 'cancelled', 'failed']));
  map.set('deployment_pending', new Set(['deployed', 'blocked', 'failed']));
  map.set('completed', new Set());
  return map;
})();

export const TASK_STATES = ['queued', 'ready', 'running', 'retry_wait', 'succeeded', 'failed', 'cancelled', 'skipped', 'needs_approval'];

export const TASK_TRANSITIONS = new Map(Object.entries({
  queued: ['ready', 'running', 'cancelled', 'skipped'],
  ready: ['running', 'cancelled', 'skipped'],
  running: ['succeeded', 'retry_wait', 'failed', 'needs_approval', 'ready'],
  retry_wait: ['ready', 'failed', 'cancelled'],
  needs_approval: ['ready', 'cancelled'],
  succeeded: [],
  failed: [],
  cancelled: [],
  skipped: []
}));

export const RUN_STATUSES = ['queued', 'running', 'paused', 'paused_budget', 'needs_review', 'completed', 'failed', 'cancelled'];

export function assertTransition(state, next, table, label) {
  const allowed = table && table.get ? table.get(state) : null;
  if (!allowed || !allowed.has(next)) {
    const err = new Error(`invalid ${label} transition: ${state} -> ${next}`);
    err.code = 'INVALID_TRANSITION';
    throw err;
  }
  return next;
}

// Exceptional states (blueprint 2.2) can be entered from any state: they describe why work
// stopped rather than how far it got.
export const EXCEPTIONAL_STATES = new Set(['blocked', 'cancelled', 'failed', 'paused_budget', 'needs_review']);

export function transitionProject(from, to) {
  if (from === to) return to;
  if (EXCEPTIONAL_STATES.has(to)) return to;
  return assertTransition(from, to, PROJECT_TRANSITIONS, 'project lifecycle');
}

export function transitionTask(from, to) {
  const allowed = TASK_TRANSITIONS.get(from) || [];
  if (!allowed.includes(to)) {
    const err = new Error(`invalid task transition: ${from} -> ${to}`);
    err.code = 'INVALID_TRANSITION';
    throw err;
  }
  return to;
}

// Stage name reported on the run, derived from the task graph node that is executing.
export const STAGES = {
  intake: 'intake',
  reference_intelligence: 'research',
  business_strategy: 'strategy',
  design_directions: 'design',
  design_selection: 'design',
  architecture: 'architecture',
  task_plan: 'plan',
  workspace_provision: 'workspace',
  site_build: 'build',
  build_verification: 'build_verification',
  functional_qa: 'qa',
  visual_qa: 'qa',
  quality_gate: 'quality_gate',
  package: 'package',
  deploy_preview: 'deploy',
  monitor: 'monitor'
};

// Which project lifecycle state the project should be in once a stage succeeds.
export const STAGE_LIFECYCLE = {
  intake: 'intake_ready',
  research: 'researching',
  strategy: 'researching',
  design: 'design_proposal',
  architecture: 'architecture_planned',
  plan: 'architecture_planned',
  workspace: 'building',
  build: 'building',
  build_verification: 'building',
  qa: 'validating',
  quality_gate: 'quality_gate',
  package: 'packaged',
  deploy: 'deployment_pending',
  monitor: 'deployed'
};
