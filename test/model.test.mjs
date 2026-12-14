import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, allScores, capacityOn, carryForward, createState, materialize, mergeStates, occurrencesBetween,
  reschedule, score, updateOccurrence, validateState, weekStart } from '../model.mjs';

function fixture() {
  const state = createState();
  state.cycles.sprint = { id: 'sprint', title: 'Sprint', start: '2026-12-14', end: '2026-12-31', kind: 'sprint' };
  state.cycles.standard = { id: 'standard', title: 'Regular cycle', start: '2027-01-04', end: '2027-03-28', kind: 'standard' };
  state.goals.close = { id: 'close', title: 'Close', cycleId: 'sprint' };
  state.goals.build = { id: 'build', title: 'Build', cycleId: 'standard' };
  return state;
}

function tactic(state, id, fields) {
  state.tactics[id] = { id, title: id, goalId: 'close', measure: 'lead', frequency: 'daily', minutes: 15,
    effective: '2026-12-14', ...fields };
}

test('partial weeks clip commitments at sprint boundaries and maintain the 85% target', () => {
  const state = fixture();
  tactic(state, 'daily');
  tactic(state, 'after', { frequency: 'once', date: '2027-01-01' });
  tactic(state, 'lag', { measure: 'lag' });
  materialize(state, '2027-01-04');
  assert.equal(Object.keys(state.occurrences).length, 18);
  assert.deepEqual(allScores(state, '2026-12-31').map(({ scheduled, target }) => [scheduled, target]), [[7, 85], [7, 85], [4, 85]]);
  assert.equal(weekStart('2027-03-14'), '2027-03-08');
  assert.equal(addDays('2027-03-14', 1), '2027-03-15');
});

test('supports biweekly, monthly, multi-weekday and custom occurrences', () => {
  const state = fixture();
  const cycle = { goalId: 'build', effective: '2027-01-04' };
  tactic(state, 'every-other', { ...cycle, frequency: 'biweekly', days: [6] });
  tactic(state, 'monthly', { ...cycle, frequency: 'monthly', days: [5], ordinal: 1 });
  tactic(state, 'multi', { ...cycle, frequency: 'weekly', days: [1, 3, 5] });
  tactic(state, 'custom', { ...cycle, frequency: 'custom', dates: ['2027-01-07', '2027-02-15'] });
  const rows = occurrencesBetween(state, '2027-01-04', '2027-02-15');
  const dates = (key) => rows.filter((row) => row.tacticId === key).map((row) => row.date);
  assert.deepEqual(dates('every-other'), ['2027-01-09', '2027-01-23', '2027-02-06']);
  assert.deepEqual(dates('monthly'), ['2027-02-05']);
  assert.deepEqual(dates('multi').slice(0, 3), ['2027-01-04', '2027-01-06', '2027-01-08']);
  assert.deepEqual(dates('custom'), ['2027-01-07', '2027-02-15']);
});

test('late moves keep the original miss and current exceptions require a reason', () => {
  const state = fixture();
  tactic(state, 'move', { frequency: 'once', date: '2026-12-14' });
  tactic(state, 'excuse', { frequency: 'once', date: '2026-12-15' });
  materialize(state, '2026-12-15');
  const original = state.occurrences['move@2026-12-14'];
  reschedule(state, original, '2026-12-18', 'Moved after date', '2026-12-15');
  const exception = state.occurrences['excuse@2026-12-15'];
  assert.throws(() => updateOccurrence(state, exception, { status: 'exception' }, '2026-12-15'), /reason/i);
  updateOccurrence(state, exception, { status: 'exception', reason: 'Dependency unavailable' }, '2026-12-15');
  const moved = state.occurrences['move@2026-12-18'];
  updateOccurrence(state, moved, { status: 'done', externalStatus: 'waiting' }, '2026-12-18');
  updateOccurrence(state, moved, { status: 'done', externalStatus: 'received' }, '2026-12-18');
  assert.deepEqual(score(Object.values(state.occurrences)), { completed: 1, scheduled: 2, excluded: 1, percent: 50 });
  assert.equal(state.occurrences[original.id].audit[0].priorStatus, 'pending');
});

test('template edits preserve snapshots and carry-forward creates a linked one-time lead measure', () => {
  const state = fixture();
  tactic(state, 'old', { frequency: 'once', date: '2026-12-18' });
  materialize(state, '2026-12-18');
  const row = state.occurrences['old@2026-12-18'];
  state.tactics.old.title = 'New name';
  carryForward(state, row, 'build', '2027-01-04', 'January handoff', '2026-12-19');
  const carried = occurrencesBetween(state, '2027-01-04', '2027-01-04')[0];
  assert.equal(carried.title, 'old');
  assert.equal(carried.goalId, 'build');
  assert.equal(state.tactics[carried.tacticId].fromId, row.id);
  assert.equal(score([state.occurrences[row.id]]).scheduled, 1);
});

test('protected blocks subtract overlapping available capacity and Scenario B requires approval', () => {
  const state = fixture();
  state.schedules.work = { day: 1, scenario: 'both', startTime: '09:00', endTime: '13:00' };
  state.schedules.life = { day: 1, scenario: 'both', startTime: '10:00', endTime: '11:30', protected: true };
  assert.equal(capacityOn(state, '2026-12-14'), 150);
  state.settings.activeScenario = 'B';
  assert.throws(() => validateState(state), /explicit approval/);
  state.settings.fundingApproved = true;
  state.settings.practiceCapacityConfirmed = true;
  assert.equal(validateState(state), state);
});

test('independent edits merge and overlapping records require a deliberate choice', () => {
  const base = fixture();
  const local = structuredClone(base);
  const remote = structuredClone(base);
  local.days['2026-12-14'] = { reflection: 'local' };
  remote.days['2026-12-15'] = { reflection: 'remote' };
  assert.deepEqual(mergeStates(base, local, remote).state.days, { ...local.days, ...remote.days });
  remote.days['2026-12-14'] = { reflection: 'overlap' };
  const result = mergeStates(base, local, remote);
  assert.deepEqual(result.conflicts, ['days/2026-12-14/reflection']);
  assert.equal(result.state.days['2026-12-14'].reflection, 'overlap');
  assert.equal(mergeStates(base, local, remote, true).state.days['2026-12-14'].reflection, 'local');
  local.days['2026-12-14'] = { inbox: { a: { title: 'One' } } };
  remote.days['2026-12-14'] = { habits: { reset: true }, inbox: { b: { title: 'Two' } } };
  const checkIn = mergeStates(base, local, remote);
  assert.deepEqual(checkIn.conflicts, []);
  assert.deepEqual(checkIn.state.days['2026-12-14'], { habits: { reset: true }, inbox: { a: { title: 'One' }, b: { title: 'Two' } } });
});
