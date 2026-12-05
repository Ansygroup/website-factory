import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const inventory = JSON.parse(readFileSync(new URL('../docs/corpus/INVENTORY.json', import.meta.url), 'utf8'));

test('every corpus entry records its license, verdict and reason', () => {
  assert.ok(inventory.entries.length >= 10, 'the corpus covers the named systems');
  for (const entry of inventory.entries) {
    assert.ok(entry.id, 'entry has an id');
    assert.ok(entry.license, `${entry.id} records a license`);
    assert.ok(['vendored', 'referenced-only', 'excluded'].includes(entry.verdict), `${entry.id} has a known verdict`);
    assert.ok(entry.why && entry.why.length > 40, `${entry.id} explains the verdict`);
  }
});

test('nothing enters the corpus without a clear license', () => {
  for (const entry of inventory.entries.filter((e) => e.verdict === 'vendored')) {
    assert.ok(entry.repo, `${entry.id} names the repository it came from`);
    assert.ok(!/unclear|not found|NOASSERTION/i.test(entry.license), `${entry.id} has a resolved license`);
    assert.ok(entry.machineReadable === true, `${entry.id} is machine-readable, not images`);
    assert.ok(entry.pushedAt, `${entry.id} records when it was last pushed`);
  }
});

test('an entry that is excluded or under review says what is missing', () => {
  for (const entry of inventory.entries.filter((e) => e.verdict !== 'vendored')) {
    assert.ok(entry.why.length > 40, `${entry.id} explains what blocks it`);
  }
});
