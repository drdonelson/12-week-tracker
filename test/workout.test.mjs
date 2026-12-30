import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, validateState, mergeStates, allScores } from '../model.mjs';
import {
  exercises,
  phase,
  program,
  sequence,
  progress,
  check,
  weekly,
  adjustTimer,
} from '../workout-program.mjs';
import { diagram } from '../workout-diagrams.mjs';
import { healthLine } from '../workout.mjs';

const date = '2026-12-28';
const session = (sessionId = 'A', week = 1) => ({
  date,
  sessionId,
  week,
  startedAt: 500,
  setLogs: {},
  moves: {},
});
test('every movement has a two-frame visual, cues and valid swaps', () => {
  for (const e of Object.values(exercises)) {
    assert.ok(e.cues.length >= 2);
    assert.match(diagram(e.id, e.media.altText), /START.*END/);
    for (const alt of e.substitutions) assert.ok(exercises[alt]);
  }
});
test('advance, undo and skip with a persisted rest deadline', () => {
  const log = session();
  assert.equal(check(log, 0, 1000, 90), 1);
  assert.equal(log.timer.end, 91000);
  adjustTimer(log, 'plus', 2000);
  assert.equal(log.timer.end, 106000);
  adjustTimer(log, 'stop', 3000);
  assert.equal(log.timer, null);
  assert.equal(log.setLogs[0].checkedAt, 1000);
  assert.equal(check(log, 0, 2000, 90), 0);
  assert.equal(log.timer, null);
  log.moves.breath = { skip: true };
  assert.equal(progress(log).next, 2);
  assert.equal(progress(log).pct, 0);
});
test('superset rests after the second exercise only', () => {
  const log = session();
  const start = sequence('A', 1).findIndex((r) => r.id === 'land');
  for (let i = 0; i <= start; i++) check(log, i, 1000, 90);
  assert.equal(log.timer, null);
  assert.equal(progress(log).rows[start + 1].id, 'row');
  check(log, start + 1, 2000, 90);
  assert.equal(log.timer.end, 92000);
});
test('eight weeks change RIR, lifting volume, bike intervals and deload', () => {
  assert.equal(program({ start: date }, '2027-02-15').week, 8);
  assert.deepEqual(
    [1, 3, 5, 7, 8].map((w) => phase(w).rir),
    ['4', '3', '2–3', '2–3', '4'],
  );
  assert.deepEqual(
    [1, 3, 5, 7, 8].map((w) =>
      sequence('D', w)
        .filter((r) => r.id === 'hard')
        .map((r) => r.seconds),
    ),
    [Array(5).fill(60), Array(6).fill(120), Array(5).fill(180), Array(4).fill(240), []],
  );
  assert.deepEqual(
    [1, 7, 8].map((w) => sequence('C', w).filter((r) => r.id === 'trap').length),
    [3, 4, 2],
  );
  const log = session('D', 7);
  check(log, 0, 1000, 0);
  check(log, 1, 2000, 0);
  assert.deepEqual(log.timer, { index: 2, end: 182000 });
  assert.equal(progress(log).rows[2].id, 'easy');
});
test('reload and merge keep the draft, load, next set and timer alongside work', () => {
  const base = createState(),
    local = structuredClone(base),
    remote = structuredClone(base);
  const log = session();
  log.setLogs[0] = { load: '17' };
  check(log, 0, 1000, 90);
  local.days[date] = { id: date, workout: { active: 'A', logs: { A: log } } };
  remote.days[date] = { id: date, reflection: 'Work' };
  const merged = mergeStates(base, JSON.parse(JSON.stringify(local)), remote);
  validateState(merged.state);
  assert.deepEqual(merged.conflicts, []);
  const day = merged.state.days[date];
  assert.equal(day.reflection, 'Work');
  assert.deepEqual(day.workout.logs.A, log);
  assert.equal(progress(day.workout.logs.A).next, 1);
});
test('partial adherence counts only after save and leaves work scores unchanged', () => {
  const state = createState(),
    scores = allScores(state, date),
    log = session();
  state.days[date] = {
    id: date,
    workout: { logs: { A: log, R: { sessionId: 'R', finishedAt: 100, completionPct: 100 } } },
  };
  check(log, 0, 1000, 20);
  assert.equal(weekly(state.days, date).pct, 0);
  log.completionPct = progress(log).pct;
  log.finishedAt = 2000;
  assert.match(healthLine(state, date), /A 4%/);
  assert.equal(weekly(state.days, date).pct, 1);
  assert.deepEqual(allScores(state, date), scores);
});
