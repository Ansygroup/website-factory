// The executable task graph (blueprint 7.2). Every node declares its owner role, dependencies,
// output contract, budget estimate and approval class; the scheduler refuses to run a node whose
// dependencies are not satisfied.
export const TASK_GRAPH = [
  { name: 'intake', stage: 'intake', agentRole: 'intake', dependsOn: [], outputContract: 'requirements.spec.v1', estimateUsd: 0.02, approvalClass: 0 },
  { name: 'reference_intelligence', stage: 'research', agentRole: 'reference_intelligence', dependsOn: ['intake'], outputContract: 'reference.report.v1', estimateUsd: 0.05, approvalClass: 0 },
  { name: 'business_strategy', stage: 'strategy', agentRole: 'business_strategy', dependsOn: ['intake', 'reference_intelligence'], outputContract: 'business.strategy.v1', estimateUsd: 0.04, approvalClass: 0 },
  { name: 'design_directions', stage: 'design', agentRole: 'creative_director', dependsOn: ['intake', 'reference_intelligence'], outputContract: 'design.directions.v1', estimateUsd: 0.06, approvalClass: 0 },
  { name: 'design_selection', stage: 'design', agentRole: 'design_selector', dependsOn: ['design_directions'], outputContract: 'design.profile.v1', estimateUsd: 0.03, approvalClass: 0 },
  { name: 'architecture', stage: 'architecture', agentRole: 'technical_architect', dependsOn: ['design_selection', 'business_strategy'], outputContract: 'architecture.record.v1', estimateUsd: 0.03, approvalClass: 0 },
  { name: 'task_plan', stage: 'plan', agentRole: 'technical_architect', dependsOn: ['architecture'], outputContract: 'task.graph.v1', estimateUsd: 0.02, approvalClass: 0 },
  { name: 'workspace_provision', stage: 'workspace', agentRole: 'workspace_manager', dependsOn: ['task_plan'], outputContract: 'workspace.manifest.v1', estimateUsd: 0.01, approvalClass: 1 },
  { name: 'photo_curation', stage: 'build', agentRole: 'photo_curator', dependsOn: ['workspace_provision', 'design_selection'], outputContract: 'photo.set.v1', estimateUsd: 0.02, approvalClass: 1 },
  { name: 'site_build', stage: 'build', agentRole: 'frontend_engineer', dependsOn: ['workspace_provision', 'design_selection', 'photo_curation'], outputContract: 'implementation.report.v1', estimateUsd: 0.08, approvalClass: 1 },
  { name: 'build_verification', stage: 'build_verification', agentRole: 'build_runtime', dependsOn: ['site_build'], outputContract: 'build.evidence.v1', estimateUsd: 0.02, approvalClass: 1 },
  { name: 'functional_qa', stage: 'qa', agentRole: 'functional_qa', dependsOn: ['build_verification'], outputContract: 'test.report.v1', estimateUsd: 0.06, approvalClass: 0 },
  { name: 'visual_qa', stage: 'qa', agentRole: 'visual_qa', dependsOn: ['functional_qa'], outputContract: 'visual.report.v1', estimateUsd: 0.06, approvalClass: 0 },
  { name: 'quality_gate', stage: 'quality_gate', agentRole: 'release_manager', dependsOn: ['functional_qa', 'visual_qa'], outputContract: 'release.report.v1', estimateUsd: 0.02, approvalClass: 0 },
  { name: 'package', stage: 'package', agentRole: 'release_manager', dependsOn: ['quality_gate'], outputContract: 'release.bundle.v1', estimateUsd: 0.02, approvalClass: 1 },
  { name: 'deploy_preview', stage: 'deploy', agentRole: 'delivery', dependsOn: ['package'], outputContract: 'preview.manifest.v1', estimateUsd: 0.01, approvalClass: 2 },
  { name: 'monitor', stage: 'monitor', agentRole: 'monitoring', dependsOn: ['deploy_preview'], outputContract: 'monitoring.report.v1', estimateUsd: 0.01, approvalClass: 0 }
];

export const TASK_NAMES = TASK_GRAPH.map((t) => t.name);

export function graphForRun() {
  return TASK_GRAPH.map((node) => ({ ...node }));
}

export function assertAcyclic(nodes = TASK_GRAPH) {
  const names = new Set(nodes.map((n) => n.name));
  for (const node of nodes) {
    for (const dep of node.dependsOn) {
      if (!names.has(dep)) throw new Error(`task ${node.name} depends on unknown task ${dep}`);
    }
  }
  const state = new Map();
  const visit = (name) => {
    if (state.get(name) === 'visiting') throw new Error(`cycle in task graph at ${name}`);
    if (state.get(name) === 'done') return;
    state.set(name, 'visiting');
    const node = nodes.find((n) => n.name === name);
    for (const dep of node.dependsOn) visit(dep);
    state.set(name, 'done');
  };
  for (const node of nodes) visit(node.name);
  return true;
}
