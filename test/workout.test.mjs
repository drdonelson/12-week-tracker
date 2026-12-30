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
test('each movement has cues, valid swaps and only approved media', () => {
  for (const e of Object.values(exercises)) {
    assert.ok(e.cues.length >= 2);
    assert.ok(e.media, e.id);
    {
      assert.ok(e.media.sourceName);
      assert.ok(e.media.altText);
      assert.equal(
        new URL(e.media.url).searchParams.get('v'),
        new URL(e.media.thumbnailUrl).pathname.split('/')[2],
      );
    }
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

import { workoutView, weightTrend } from '../workout.mjs';
function render(state, day = date) {
  const root = { querySelector: () => null };
  let target = day;
  const html = workoutView({
    state,
    date: day,
    today: date,
    root,
    go: (d) => (target = d),
    esc: (v) => String(v ?? ''),
    save: (f) => f(state),
  });
  return {
    html,
    click: (gym) => {
      root.onclick({ target: { closest: () => ({ dataset: { gym } }) } });
      return target;
    },
  };
}
test('skip day and undo retain a draft, date navigation never creates future workouts', () => {
  const s = createState(),
    l = session();
  s.days[date] = { id: date, workout: { logs: { A: l } } };
  check(l, 0, 1000, 20);
  const before = structuredClone(s);
  assert.equal(render(s).click('date:2026-12-29'), '2026-12-29');
  assert.doesNotMatch(render(s, '2026-12-29').html, /data-gym="open:B"/);
  render(s, '2026-12-29').click('open:B');
  assert.deepEqual(s, before);
  render(s).click('skipday');
  assert.match(render(s).html, /Skipped · Undo/);
  assert.equal(weekly(s.days, date).pct, 0);
  render(s).click('skipday');
  assert.deepEqual(s.days[date].workout.logs.A, before.days[date].workout.logs.A);
});
test('one weekly prompt, separate historical averages and unchanged waist data', () => {
  const s = createState();
  s.days[date] = { id: date, workout: { weight: 170, waist: 30 } };
  assert.doesNotMatch(render(s).html, /waist/i);
  render(s).click('dismiss');
  assert.equal(s.days[date].workout.weighIn.dismissed, true);
  assert.doesNotMatch(render(s, '2027-01-03').html, /Skip this week/);
  s.days[date].workout.weighIn = { value: '170.5' };
  assert.deepEqual(weightTrend(s, date)[0], ['170.50', '170.0']);
  assert.equal(s.days[date].workout.waist, 30);
  assert.equal(weekly(s.days, date).pct, 0);
});
test('set rows have one picker and preserve timer deadlines across reloads', () => {
  const s = createState(),
    l = session();
  check(l, 0, 1000, 90);
  s.days[date] = { id: date, workout: { active: 'A', logs: { A: l } } };
  const html = render(JSON.parse(JSON.stringify(s))).html;
  assert.match(html, /data-end="91000"/);
  assert.match(html, /data-gym="actual:0"/);
  assert.doesNotMatch(html, /data-field="set:/);
  assert.equal(l.setLogs[0].actual, undefined);
});
