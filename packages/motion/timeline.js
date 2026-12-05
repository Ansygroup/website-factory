// Motion layer. The blueprint asks for a Motion Engineer that ships a motion spec plus its
// implementation. A scene file is the spec: plain JSON, no runtime dependency, reviewable in a diff.
// compileScene turns it into Web Animations tracks, which is what the browser and the frame renderer
// both replay, so the clip we ship and the page we ship come from one description.

export const EASINGS = {
  quiet: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
  entrance: 'cubic-bezier(0.16, 0.84, 0.24, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
  linear: 'linear',
  standard: 'cubic-bezier(0.2, 0, 0, 1)'
};

// camelCase scene properties become CSS. Anything not listed is refused: a typo in a scene file
// should fail loudly at compile time, not animate nothing on the page.
const CSS_PROPS = {
  opacity: (v) => ({ opacity: String(v) }),
  translateY: (v) => ({ transform: `translateY(${v}px)` }),
  translateX: (v) => ({ transform: `translateX(${v}px)` }),
  scale: (v) => ({ transform: `scale(${v})` }),
  scaleX: (v) => ({ transform: `scaleX(${v})` })
};

export class SceneError extends Error {}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function cssOf(state, where) {
  const out = {};
  for (const [key, value] of Object.entries(state)) {
    const map = CSS_PROPS[key];
    if (!map) throw new SceneError(`${where}: unknown property "${key}" (allowed: ${Object.keys(CSS_PROPS).join(', ')})`);
    if (!isNum(value)) throw new SceneError(`${where}: ${key} must be a number`);
    Object.assign(out, map(value));
  }
  if (!Object.keys(out).length) throw new SceneError(`${where}: empty state`);
  // Two transform-ish props in one state would overwrite each other silently.
  const transforms = Object.values(out).filter((v, i) => Object.keys(out)[i] === 'transform').length;
  if (transforms > 1) throw new SceneError(`${where}: only one transform property per state`);
  return out;
}

/**
 * Validate a scene and compile it into tracks.
 * @param {object} scene parsed scene JSON
 * @param {{reduced?: boolean, maxDurationMs?: number}} [opts] reduced honours prefers-reduced-motion:
 *   a reduced compile produces no tracks at all, so the page shows its final state and nothing moves.
 */
export function compileScene(scene, opts = {}) {
  if (!scene || typeof scene !== 'object') throw new SceneError('scene must be an object');
  const { id, durationMs, tracks } = scene;
  if (typeof id !== 'string' || !id) throw new SceneError('scene.id is required');
  if (!isNum(durationMs) || durationMs <= 0) throw new SceneError('scene.durationMs must be a positive number');
  const maxDurationMs = opts.maxDurationMs ?? 1200;
  if (durationMs > maxDurationMs) throw new SceneError(`scene.durationMs ${durationMs} is over the ${maxDurationMs}ms tolerance`);
  if (!Array.isArray(tracks) || tracks.length === 0) throw new SceneError('scene.tracks must be a non-empty array');

  if (opts.reduced) return { id, durationMs: 0, reduced: true, tracks: [] };

  let end = 0;
  const compiled = tracks.map((t, i) => {
    const where = `tracks[${i}]${t && t.target ? ` (${t.target})` : ''}`;
    if (!t || typeof t !== 'object') throw new SceneError(`${where}: must be an object`);
    if (typeof t.target !== 'string' || !t.target) throw new SceneError(`${where}: target selector is required`);
    const atMs = t.atMs ?? 0;
    const dur = t.durationMs;
    if (!isNum(atMs) || atMs < 0) throw new SceneError(`${where}: atMs must be >= 0`);
    if (!isNum(dur) || dur <= 0) throw new SceneError(`${where}: durationMs must be > 0`);
    const easing = EASINGS[t.easing ?? 'quiet'];
    if (!easing) throw new SceneError(`${where}: unknown easing "${t.easing}" (allowed: ${Object.keys(EASINGS).join(', ')})`);
    const keyframes = [
      { offset: 0, ...cssOf(t.from, `${where}.from`) },
      { offset: 1, ...cssOf(t.to, `${where}.to`) }
    ];
    end = Math.max(end, atMs + dur);
    return { target: t.target, atMs, durationMs: dur, easing, keyframes };
  });

  if (end > durationMs) throw new SceneError(`tracks run ${end}ms, past the scene's ${durationMs}ms`);
  return { id, durationMs, reduced: false, tracks: compiled };
}

/** Frame times for a render: 0..durationMs inclusive, integer milliseconds, no duplicates. */
export function framesFor(durationMs, fps) {
  if (!isNum(durationMs) || durationMs < 0) throw new SceneError('durationMs must be >= 0');
  if (!isNum(fps) || fps <= 0 || fps > 60) throw new SceneError('fps must be between 1 and 60');
  const step = 1000 / fps;
  const times = [];
  for (let t = 0; t <= durationMs + 1e-6; t += step) {
    const ms = Math.round(t);
    if (times[times.length - 1] !== ms) times.push(ms);
  }
  return times;
}
