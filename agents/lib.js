import { createHash } from 'node:crypto';

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function luminance(hexColor) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(String(hexColor).replace('#', '').slice(i - 1, i + 1), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const [light, dark] = l1 > l2 ? [l1, l2] : [l2, l1];
  return Number(((light + 0.05) / (dark + 0.05)).toFixed(2));
}

export function parseBrief(project) {
  try {
    const parsed = JSON.parse(project.brief);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // fall through: a plain-text brief is upgraded to a minimal structured brief
  }
  return {
    name: project.name,
    business: project.brief,
    audience: 'general audience',
    goals: project.goals?.length ? project.goals : ['clarity'],
    pages: ['index']
  };
}

export function titleCase(value) {
  return String(value || '').replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}
