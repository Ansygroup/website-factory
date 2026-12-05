// Typed artifact contracts (blueprint section 10.1). Each artifact an agent emits is validated
// against one of these before it is written to the artifact store.
const str = (min = 1, max = 4000) => ({ type: 'string', minLength: min, maxLength: max });

export const projectBrief = {
  type: 'object',
  required: ['name', 'business', 'audience', 'goals', 'pages'],
  additionalProperties: false,
  properties: {
    name: str(2, 120),
    business: str(10, 2000),
    industry: str(2, 80),
    audience: str(4, 600),
    goals: { type: 'array', minItems: 1, items: str(2, 120) },
    pages: { type: 'array', minItems: 1, items: str(2, 40) },
    referenceUrls: { type: 'array', items: { type: 'string', pattern: '^https?://' } },
    // Copy and structure supplied by the client. The factory never invents commercial content,
    // prices or contact details; it composes what the brief carries.
    contentPack: { type: 'object' },
    constraints: {
      type: 'object',
      additionalProperties: false,
      properties: {
        stack: { type: 'string' },
        budgetUsd: { type: 'number', minimum: 0 },
        deadlineMinutes: { type: 'number', minimum: 1 },
        autonomy: { type: 'string', enum: ['supervised', 'autonomous'] },
        deployment: { type: 'string', enum: ['preview_only', 'production'] },
        languages: { type: 'array', items: { type: 'string' } }
      }
    }
  }
};

export const requirementsSpec = {
  type: 'object',
  required: ['summary', 'pages', 'goals', 'assumptions', 'openQuestions'],
  additionalProperties: false,
  properties: {
    summary: str(20, 2000),
    pages: { type: 'array', minItems: 1, items: { type: 'object', required: ['slug', 'title', 'purpose'], additionalProperties: false, properties: { slug: str(1, 40), title: str(1, 120), purpose: str(5, 400) } } },
    goals: { type: 'array', minItems: 1, items: str(2, 160) },
    assumptions: { type: 'array', items: str(3, 300) },
    openQuestions: { type: 'array', items: str(3, 300) }
  }
};

export const referenceReport = {
  type: 'object',
  required: ['pages', 'observations', 'gaps', 'untrusted'],
  additionalProperties: false,
  properties: {
    pages: { type: 'array', items: { type: 'object', required: ['url', 'status', 'title'], additionalProperties: false, properties: { url: str(8, 500), status: { type: 'number' }, title: str(0, 300), bytes: { type: 'number' }, contentHash: str(4, 80) } } },
    observations: { type: 'array', items: { type: 'object', required: ['kind', 'value'], additionalProperties: false, properties: { kind: str(2, 40), value: str(1, 400), source: str(2, 300) } } },
    gaps: { type: 'array', items: str(3, 300) },
    untrusted: { type: 'boolean' },
    injectionSignals: { type: 'array', items: str(3, 200) }
  }
};

export const designDirections = {
  type: 'object',
  required: ['directions'],
  additionalProperties: false,
  properties: {
    directions: {
      type: 'array',
      minItems: 2,
      items: {
        type: 'object',
        required: ['id', 'name', 'thesis', 'dna'],
        additionalProperties: false,
        properties: {
          id: str(2, 40),
          name: str(2, 60),
          thesis: str(20, 600),
          dna: {
            type: 'object',
            required: ['palette', 'type', 'space', 'motion', 'texture'],
            additionalProperties: false,
            properties: {
              palette: { type: 'object', required: ['ground', 'ink', 'accent', 'muted'], additionalProperties: false, properties: { ground: str(4, 20), ink: str(4, 20), accent: str(4, 20), muted: str(4, 20), support: str(4, 20) } },
              type: { type: 'object', required: ['display', 'body', 'scale'], additionalProperties: false, properties: { display: str(2, 60), body: str(2, 60), scale: { type: 'array', minItems: 3, items: { type: 'number', minimum: 0.5, maximum: 12 } } } },
              space: { type: 'object', required: ['unit', 'rhythm'], additionalProperties: false, properties: { unit: { type: 'number', minimum: 2, maximum: 16 }, rhythm: { type: 'array', minItems: 3, items: { type: 'number' } } } },
              motion: { type: 'object', required: ['style', 'durationMs', 'easing'], additionalProperties: false, properties: { style: str(2, 40), durationMs: { type: 'number', minimum: 0, maximum: 1200 }, easing: str(4, 60) } },
              texture: str(2, 200)
            }
          },
          originality: str(10, 400)
        }
      }
    }
  }
};

export const designProfile = {
  type: 'object',
  required: ['selectedId', 'rationale', 'dna', 'scores'],
  additionalProperties: false,
  properties: {
    selectedId: str(2, 40),
    rationale: str(20, 800),
    dna: { type: 'object' },
    scores: { type: 'array', minItems: 1, items: { type: 'object', required: ['id', 'score'], additionalProperties: false, properties: { id: str(2, 40), score: { type: 'number' }, notes: str(3, 300) } } }
  }
};

export const uxBlueprint = {
  type: 'object',
  required: ['pages'],
  additionalProperties: false,
  properties: {
    pages: { type: 'array', minItems: 1, items: { type: 'object', required: ['slug', 'sections', 'journey'], additionalProperties: false, properties: { slug: str(1, 40), sections: { type: 'array', minItems: 2, items: str(2, 40) }, journey: str(10, 400) } } }
  }
};

export const architectureRecord = {
  type: 'object',
  required: ['stackPreset', 'decision', 'consequences', 'deployment'],
  additionalProperties: false,
  properties: {
    stackPreset: { type: 'string', enum: ['static_story_v1'] },
    decision: str(20, 800),
    consequences: { type: 'array', items: str(3, 300) },
    deployment: { type: 'object', required: ['target', 'mode'], additionalProperties: false, properties: { target: str(2, 60), mode: { type: 'string', enum: ['preview', 'production'] } } }
  }
};

export const taskGraph = {
  type: 'object',
  required: ['nodes'],
  additionalProperties: false,
  properties: {
    nodes: { type: 'array', minItems: 1, items: { type: 'object', required: ['name', 'owner', 'dependsOn', 'outputContract'], additionalProperties: false, properties: { name: str(2, 60), owner: str(2, 60), dependsOn: { type: 'array', items: { type: 'string' } }, outputContract: str(3, 80), estimateUsd: { type: 'number', minimum: 0 } } } }
  }
};

export const testReport = {
  type: 'object',
  required: ['suite', 'checks', 'status'],
  additionalProperties: false,
  properties: {
    suite: str(2, 40),
    status: { type: 'string', enum: ['pass', 'fail', 'partial', 'skipped'] },
    checks: { type: 'array', items: { type: 'object', required: ['id', 'status'], additionalProperties: false, properties: { id: str(2, 80), status: { type: 'string', enum: ['pass', 'fail', 'skip'] }, detail: str(0, 400), severity: { type: 'string', enum: ['critical', 'major', 'minor', 'info'] } } } }
  }
};

export const ARTIFACT_TYPES = [
  'requirements.spec.v1', 'reference.report.v1', 'reference.raw.v1', 'business.strategy.v1',
  'design.directions.v1', 'design.profile.v1', 'ux.blueprint.v1', 'architecture.record.v1',
  'task.graph.v1', 'workspace.manifest.v1', 'implementation.report.v1', 'site.source.v1',
  'build.evidence.v1', 'test.report.v1', 'visual.report.v1', 'defect.list.v1',
  'release.bundle.v1', 'release.report.v1', 'preview.manifest.v1', 'monitoring.report.v1', 'screenshot.v1', 'photo.set.v1'
];

export const SCHEMAS = {
  'requirements.spec.v1': requirementsSpec,
  'reference.report.v1': referenceReport,
  'design.directions.v1': designDirections,
  'design.profile.v1': designProfile,
  'ux.blueprint.v1': uxBlueprint,
  'architecture.record.v1': architectureRecord,
  'task.graph.v1': taskGraph,
  'test.report.v1': testReport
};
