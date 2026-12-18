import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createState, materialize, validateState } from '../model.mjs';
import { CHANGE_FORMAT, applyTaskChanges, taskExport, taskHistory, taskRecord, taskVersion, weeklyScore }
  from '../supabase/functions/_shared/task-transfer.mjs';
import { createIntegrationHandler, credentialsFrom, hallmarkReader } from '../supabase/functions/tracker-integration/handler.mjs';

const today = '2026-12-18';
const sessionId = 'clinical-session@2026-12-17';
const context = { today, at: '2026-12-18T18:00:00.000Z', actor: 'owner', source: 'import' };
const changeSet = (...operations) => ({ format: CHANGE_FORMAT, version: 1, operations });
const create = (taskId, fields = {}) => ({ operationId: 'create-' + taskId, taskId, action: 'create',
  fields: { title: taskId, ...fields } });
const update = (state, taskId, operationId, changes = {}) => ({ operationId, taskId, action: 'update',
  expectedVersion: taskVersion(taskRecord(state, taskId)), ...changes });
const apply = (state, ...operations) => applyTaskChanges(state, changeSet(...operations), context);
const fixture = () => createState({
  cycles: { cycle: { id: 'cycle', title: 'Cycle', start: '2026-12-14', end: '2026-12-27' } },
  goals: { goal: { id: 'goal', title: 'Goal', cycleId: 'cycle' } },
  tactics: { 'clinical-session': { id: 'clinical-session', title: '30-minute clinical review session', goalId: 'goal',
    measure: 'lead', frequency: 'weekly', days: [4], effective: '2026-12-14', minutes: 30 } },
});

test('preview is atomic, records durable versions, and unscored tasks leave historical and current scores alone', () => {
  const original = fixture();
  materialize(original, today);
  const initial = weeklyScore(original, today);
  const operations = [create('closeout', { kind: 'milestone', goalId: 'goal', dueDate: today }),
    create('follow-up', { owner: 'Colleague', workstream: 'Planning', dependencies: ['closeout'], status: 'waiting' })];
  const preview = apply(original, ...operations);
  assert.equal(preview.changed, 2);
  assert.equal(taskRecord(original, 'closeout'), undefined);
  assert.equal(weeklyScore(preview.state, today).percent, initial.percent);
  assert.equal(weeklyScore(preview.state, today).scheduled, 1);
  const saved = JSON.parse(JSON.stringify(preview.state));
  assert.equal(apply(saved, ...operations).changed, 0);
  assert.throws(() => apply(saved, create('closeout', { title: 'different' })), /already used/);
  assert.throws(() => apply(saved, { ...create('closeout'), operationId: 'other' }), /already in use/);
  assert.equal(taskExport(saved, today).priorities.dueTasks[0].id, 'closeout');
});

test('versions reject stale proposals, explicit completion checks dependencies, and updates retain audit history', () => {
  let state = apply(fixture(), create('first'), create('second', { dependencies: ['first'], external: 'reference:1' })).state;
  assert.throws(() => apply(state, create('duplicate', { external: 'reference:1' })), /already uses external reference/);
  assert.throws(() => apply(state, create('duplicate'), create('broken', { dependencies: ['missing'] })), /Unknown task dependency/);
  assert.equal(taskRecord(state, 'duplicate'), undefined);
  assert.throws(() => apply(state, update(state, 'first', 'cycle', { fields: { dependencies: ['second'] } })), /circular/);
  assert.throws(() => apply(state, update(state, 'first', 'implicit', { fields: { status: 'complete' } })), /explicit/);
  const complete = (taskId) => update(state, taskId, 'done-' + taskId, { action: 'complete', reason: 'Criteria met' });
  assert.throws(() => apply(state, complete('second')), /Complete the dependencies/);
  state = apply(state, complete('first')).state;
  const blocked = update(state, 'second', 'block', { fields: { status: 'blocked', blocker: 'Awaiting sign-off', dueDate: today }, note: 'Contacted owner' });
  const stale = update(state, 'second', 'stale', { note: 'Old proposal' });
  state = apply(state, blocked).state;
  assert.equal(taskRecord(state, 'second').notes, 'Contacted owner');
  assert.equal(apply(state, blocked).changed, 0);
  assert.throws(() => apply(state, stale), { status: 409 });
  state = apply(state, complete('second')).state;
  const second = taskRecord(state, 'second');
  assert.equal(second.completedAt, context.at);
  assert.deepEqual(taskHistory(second).map((event) => event.action), ['create', 'update', 'complete']);
  assert.equal(taskHistory(second)[1].changes.status.from, 'not_started');
  assert.equal(taskHistory(second)[2].operation.reason, 'Criteria met');
});

test('record scored work on its existing occurrence and preserve legacy completion dates and reschedule links', () => {
  const before = fixture();
  materialize(before, today);
  const blocked = apply(before, update(before, sessionId, 'block-session',
    { fields: { status: 'blocked', blocker: 'Waiting for materials' } })).state;
  assert.equal(weeklyScore(blocked, today).scheduled, 1);
  const complete = update(blocked, sessionId, 'complete-session', { action: 'complete', reason: '30 minutes of review' });
  const { state } = apply(blocked, complete);
  assert.equal(weeklyScore(state, today).percent, 100);
  assert.equal(state.occurrences[sessionId].completedAt, context.at);
  const moved = apply(before, update(before, sessionId, 'move-session',
    { fields: { dueDate: today }, reason: 'Schedule conflict' })).state;
  assert.equal(moved.occurrences['clinical-session@' + today].fromId, sessionId);
  assert.equal(moved.occurrences['clinical-session@' + today].taskAudit.length, 0);
  assert.equal(weeklyScore(moved, today).scheduled, 2);
  assert.throws(() => apply(before, { ...create('test'), taskId: sessionId }), /new task identifier/);
  const legacy = fixture();
  materialize(legacy, today);
  legacy.occurrences[sessionId].status = 'done';
  legacy.occurrences[sessionId].completedOn = '2026-12-17';
  validateState(legacy);
  assert.equal(weeklyScore(legacy, today).percent, 100);
  const legacyNote = apply(legacy, update(legacy, sessionId, 'legacy-note', { note: 'Historical context' }));
  assert.equal(legacyNote.state.occurrences[sessionId].completedAt, undefined);
  assert.equal(legacyNote.state.occurrences[sessionId].completedOn, '2026-12-17');
});

const keyFor = (char) => 'etr_' + char.repeat(64);
const owners = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
const credential = (key, owner, scopes, expiresAt = '2027-01-01T00:00:00Z') => ({
  name: 'assistant', sha256: createHash('sha256').update(key).digest('hex'), owner, scopes, expiresAt,
});

test('API authenticates, scopes owners, previews without saving, checks approval and returns history', async () => {
  const states = new Map([[owners[0], { state: fixture(), revision: 1 }]]);
  const keys = [keyFor('a'), keyFor('b'), keyFor('c'), keyFor('d')];
  let saves = 0;
  const api = createIntegrationHandler({
    timeZone: 'America/Chicago', clock: () => new Date(context.at),
    credentials: credentialsFrom(JSON.stringify([
      credential(keys[0], owners[0], ['read', 'write']),
      credential(keys[1], owners[0], ['read']),
      credential(keys[2], owners[1], ['read', 'write']),
      credential(keys[3], owners[0], ['read'], '2026-12-18T17:59:59Z'),
    ])),
    storage: {
      read: (owner) => states.get(owner),
      save(owner, revision, state) {
        saves++;
        if ((states.get(owner)?.revision ?? 0) !== revision) return null;
        states.set(owner, { revision: revision + 1, state });
        return revision + 1;
      },
    },
  });
  const invoke = (path, key, body) => api(new Request('https://example.test/functions/v1/tracker-integration/v1/' + path, {
    method: body === undefined ? 'GET' : 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  assert.equal((await invoke('tasks', '', undefined)).status, 401);
  assert.equal((await invoke('tasks', keys[3])).status, 401);
  const document = changeSet(create('test-task'));
  assert.equal((await invoke('changes', keys[1], { changeSet: document, approved: true })).status, 403);
  assert.equal((await invoke('changes', keys[0], { changeSet: document })).status, 400);
  assert.equal((await invoke('preview', keys[0], document)).status, 200);
  assert.equal(saves, 0);
  assert.equal((await invoke('changes', keys[0], { changeSet: document, approved: true })).status, 200);
  assert.equal(saves, 1);
  assert.equal((await (await invoke('changes', keys[0], { changeSet: document, approved: true })).json()).changed, 0);
  assert.equal(saves, 1);
  assert.equal((await invoke('tasks/test-task', keys[2])).status, 404);
  assert.equal((await (await invoke('tasks/test-task/history', keys[0])).json()).items[0].actor, 'assistant');
  assert.equal((await (await invoke('weekly-score', keys[0])).json()).scheduled, 1);
});

test('Hallmark adapter reads aggregate counts for one owner and has no approval operation', async () => {
  let fetched = 0;
  const read = hallmarkReader({ owner: owners[0], endpoint: 'https://hallmark.example/summary', token: 'private',
    fetcher: async (url, options) => {
      fetched++;
      assert.equal(url.pathname, '/summary');
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      return Response.json({ asOf: today, total: 10, reviewed: 6, approved: 3, extra: 'drop upstream detail' });
    } });
  await assert.rejects(read(owners[1]), { status: 503 });
  assert.equal(fetched, 0);
  assert.deepEqual(await read(owners[0]), { source: 'Hallmark OS', asOf: today, total: 10, reviewed: 6, approved: 3 });
});
