import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, equal } from '../model.mjs';
import { legacyArchive, mergeImport } from '../migration.mjs';

test('JSONB key reordering and omitted optional fields do not create changes', () => {
  assert.ok(equal({ id: 'goal', title: 'Practice', owner: undefined }, { title: 'Practice', id: 'goal' }));
  assert.equal(equal({ days: [1, 3] }, { days: [3, 1] }), false);
});

test('importing identical history twice preserves the existing archive and score inputs', async () => {
  const raw = { 'execution-tracker-v1': '{"2026-12-14":{"plan":true,"win":"Test entry"}}' };
  const archive = await legacyArchive(raw);
  const incoming = createState({ legacy: { [archive.id]: archive } });
  const current = mergeImport(createState(), incoming).state;
  const duplicate = await legacyArchive(raw);
  duplicate.capturedAt = '2027-01-01T00:00:00Z';
  const again = mergeImport(current, createState({ legacy: { [duplicate.id]: duplicate } }));
  assert.deepEqual(again.conflicts, []);
  assert.deepEqual(again.state, current);
});
