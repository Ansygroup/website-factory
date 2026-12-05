import { intake } from './intake.js';
import { referenceIntelligence } from './reference-intelligence.js';
import { businessStrategy } from './business-strategy.js';
import { creativeDirector } from './creative-director.js';
import { designSelector } from './design-selector.js';
import { technicalArchitect } from './technical-architect.js';
import { workspaceManager } from './workspace-manager.js';
import { photoCurator } from './photo-curator.js';
import { frontendEngineer } from './frontend-engineer.js';
import { buildRuntime } from './build-runtime.js';
import { functionalQa } from './functional-qa.js';
import { visualQa } from './visual-qa.js';
import { qualityGate } from './quality-gate.js';
import { releasePackage } from './release-package.js';
import { deployPreview } from './deploy-preview.js';
import { monitor } from './monitor.js';

export const HANDLERS = {
  intake,
  reference_intelligence: referenceIntelligence,
  business_strategy: businessStrategy,
  design_directions: creativeDirector,
  design_selection: designSelector,
  architecture: technicalArchitect,
  task_plan: technicalArchitect,
  workspace_provision: workspaceManager,
  photo_curation: photoCurator,
  site_build: frontendEngineer,
  build_verification: buildRuntime,
  functional_qa: functionalQa,
  visual_qa: visualQa,
  quality_gate: qualityGate,
  package: releasePackage,
  deploy_preview: deployPreview,
  monitor
};
