export const SCHEMA = 2;
export const TARGET = 85;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MAPS = ['objectives', 'commitments', 'cycles', 'goals', 'projects', 'tactics', 'initiatives',
  'constraints', 'habits', 'schedules', 'occurrences', 'sessions', 'days', 'weeklyReviews', 'cycleReviews',
  'metrics', 'legacy'];
export const SINGLETONS = ['northStar', 'annual', 'settings'];

const DAY_MS = 86400000;
export const list = (records) => Object.values(records);
export const copy = (value) => JSON.parse(JSON.stringify(value));
// Postgres JSONB canonicalizes object keys, including keys inside records.
export function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((entry, index) => equal(entry, b[index]));
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  return keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length
    && keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]));
}
export const id = () => globalThis.crypto.randomUUID?.() ?? [...globalThis.crypto.getRandomValues(new Uint8Array(16))]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('');
export const dateKey = (date = new Date()) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, '0')).join('-');
export const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
export const addDays = (date, count) => new Date(Date.parse(date) + count * DAY_MS).toISOString().slice(0, 10);
export const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY_MS);
export const weekday = (date) => new Date(date).getUTCDay() || 7;
export const weekStart = (date) => addDays(date, 1 - weekday(date));
export const endOfWeek = (date) => addDays(weekStart(date), 6);
export const inRange = (date, start, end) => date >= start && date <= end;
export const weekNumber = (cycle, date) => 1 + Math.floor(dayDiff(weekStart(date), weekStart(cycle.start)) / 7);
export const cycleFor = (state, date) => list(state.cycles).find((cycle) => inRange(date, cycle.start, cycle.end));
export const cycleGoals = (state, cycleId) => list(state.goals).filter((goal) => goal.cycleId === cycleId);
export const weekDays = (date) => Array.from({ length: 7 }, (_, offset) => addDays(weekStart(date), offset));
export const TASK_STATUSES = {
  not_started: 'Not started', in_progress: 'In progress', waiting: 'Waiting on others',
  blocked: 'Blocked', complete: 'Complete', deferred: 'Deferred',
};
export const isTask = (record) => record?.measure === 'task';
export const safeTaskId = (value) => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value)
  && !['constructor', 'prototype'].includes(value);
export const TASK_TEXT_LIMITS = { title: 180, owner: 180, workstream: 180, criteria: 4000, notes: 8000,
  external: 500, blocker: 1000 };

export function createState(seed = {}) {
  return {
    schema: SCHEMA,
    ...Object.fromEntries(MAPS.map((key) => [key, seed[key] ?? {}])),
    northStar: seed.northStar ?? { year: '', text: '' },
    annual: seed.annual ?? { year: '', theme: '' },
    settings: seed.settings ?? { activeScenario: 'A', target: TARGET },
  };
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateState(state) {
  if (!object(state) || state.schema !== SCHEMA) throw Error('Unsupported tracker format.');
  for (const key of [...MAPS, ...SINGLETONS]) {
    if (!object(state[key])) throw Error('Missing or invalid tracker section: ' + key);
  }
  for (const key of MAPS) {
    for (const [recordId, record] of Object.entries(state[key])) {
      if (['__proto__', 'constructor', 'prototype'].includes(recordId) || !object(record)) {
        throw Error('Invalid record in ' + key);
      }
    }
  }
  const cycles = list(state.cycles).sort((a, b) => String(a.start).localeCompare(b.start));
  for (const [index, cycle] of cycles.entries()) {
    if (!isDate(cycle.start) || !isDate(cycle.end) || cycle.end < cycle.start || dayDiff(cycle.end, cycle.start) > 366
        || (cycle.kind === 'standard' && dayDiff(cycle.end, cycle.start) !== 83)
        || (index && cycles[index - 1].end >= cycle.start)) {
      throw Error('Cycles must have valid, non-overlapping dates. A standard cycle is 84 days.');
    }
  }
  for (const goal of list(state.goals)) {
    if (!Object.hasOwn(state.cycles, goal.cycleId) || (goal.objectiveId && !Object.hasOwn(state.objectives, goal.objectiveId))) {
      throw Error('Every goal needs a cycle and a valid objective link if supplied.');
    }
  }
  for (const project of list(state.projects)) {
    if (!Object.hasOwn(state.goals, project.goalId)) throw Error('Every project needs a goal.');
  }
  for (const tactic of list(state.tactics)) {
    if (isTask(tactic)) continue;
    const goal = state.goals[tactic.goalId];
    if (!Object.hasOwn(state.goals, tactic.goalId) || (tactic.projectId && state.projects[tactic.projectId]?.goalId !== goal.id)
        || (tactic.dependencyId && (!Object.hasOwn(state.tactics, tactic.dependencyId) || tactic.dependencyId === tactic.id))) {
      throw Error('Every tactic needs a goal and valid project and dependency links.');
    }
  }
  validateTasks(state);
  for (const occurrence of list(state.occurrences)) {
    const cycle = state.cycles[occurrence.cycleId];
    if (!isDate(occurrence.date) || !cycle || !inRange(occurrence.date, cycle.start, cycle.end)) {
      throw Error('A scheduled tactic falls outside its cycle.');
    }
  }
  const operationIds = new Set();
  for (const row of [...list(state.tactics).filter(isTask), ...list(state.occurrences)]) {
    if (row.taskAudit === undefined) continue;
    if (!Array.isArray(row.taskAudit)) throw Error('Invalid task change history.');
    for (const event of row.taskAudit) {
      const operation = event?.operation;
      if (!operation || !safeTaskId(operation.operationId) || operation.taskId !== row.id
          || typeof event.at !== 'string' || !Number.isFinite(Date.parse(event.at))
          || operationIds.has(operation.operationId)) throw Error('Invalid or duplicate task change history.');
      operationIds.add(operation.operationId);
    }
  }
  for (const session of list(state.sessions)) {
    const tactic = state.tactics[session.tacticId];
    const cycle = state.cycles[state.goals[tactic?.goalId]?.cycleId];
    if (!cycle || (session.date && (!isDate(session.date) || !inRange(session.date, cycle.start, cycle.end)))) {
      throw Error('Work sessions need a milestone and any scheduled date must fall within its cycle.');
    }
  }
  if (state.settings.target !== undefined && (!Number.isInteger(state.settings.target)
      || state.settings.target < 1 || state.settings.target > 100)) throw Error('Set an execution target from 1 to 100%.');
  if (!['A', 'B'].includes(state.settings.activeScenario)
      || (state.settings.activeScenario === 'B' && (!state.settings.fundingApproved || !state.settings.practiceCapacityConfirmed))) {
    throw Error('Scenario B requires explicit approval and confirmation of practice financial capacity.');
  }
  return state;
}

function validateTasks(state) {
  const names = new Set();
  const visited = new Set();
  const active = new Set();
  for (const [key, task] of Object.entries(state.tactics)) {
    if (!isTask(task)) continue;
    if (!safeTaskId(key) || key !== task.id || !['task', 'milestone'].includes(task.kind)
        || !Object.hasOwn(TASK_STATUSES, task.status) || !['must', 'should', 'defer'].includes(task.priority)
        || !Number.isInteger(task.minutes) || task.minutes < 0 || task.minutes > 1440
        || (task.dueDate !== '' && !isDate(task.dueDate))
        || !Array.isArray(task.dependencies) || task.dependencies.length > 30
        || new Set(task.dependencies).size !== task.dependencies.length || typeof task.title !== 'string' || !task.title.trim()
        || !Object.hasOwn(task, 'completedAt') || (task.status === 'complete'
          ? typeof task.completedAt !== 'string' || !Number.isFinite(Date.parse(task.completedAt))
          : task.completedAt !== null)
        || (task.status === 'blocked' && (typeof task.blocker !== 'string' || !task.blocker.trim()))) throw Error('Invalid task: ' + key);
    for (const [name, max] of Object.entries(TASK_TEXT_LIMITS)) {
      if (typeof task[name] !== 'string' || task[name].length > max) throw Error('Invalid ' + name + ' for task ' + key);
    }
    for (const [field, group] of [['goalId', 'goals'], ['objectiveId', 'objectives'], ['projectId', 'projects']]) {
      if (task[field] !== '' && (typeof task[field] !== 'string' || !Object.hasOwn(state[group], task[field]))) {
        throw Error('Invalid ' + field + ' for task ' + key);
      }
    }
    if (task.projectId && state.projects[task.projectId].goalId !== task.goalId) throw Error('Choose a project under this task’s cycle goal.');
    if (task.external && names.has(task.external)) throw Error('A task already uses external reference ' + task.external);
    if (task.external) names.add(task.external);
    for (const dep of task.dependencies) {
      if (!safeTaskId(dep) || !Object.hasOwn(state.tactics, dep) || !isTask(state.tactics[dep])) {
        throw Error('Unknown task dependency: ' + dep);
      }
    }
    if (task.status === 'complete' && task.dependencies.some((dep) => state.tactics[dep].status !== 'complete')) {
      throw Error('Complete the dependencies before completing ' + task.title + '.');
    }
  }
  // An iterative walk also handles long dependency chains in imported backups.
  for (const root of list(state.tactics).filter(isTask)) {
    const stack = [[root.id, false]];
    while (stack.length) {
      const [key, leaving] = stack.pop();
      if (leaving) { active.delete(key); visited.add(key); continue; }
      if (visited.has(key)) continue;
      if (active.has(key)) throw Error('Remove the circular task dependency.');
      active.add(key);
      stack.push([key, true]);
      for (const dep of state.tactics[key].dependencies) stack.push([dep, false]);
    }
  }
}

function isScheduled(tactic, cycle, date) {
  const days = tactic.days ?? [];
  switch (tactic.frequency) {
    case 'once': return date === tactic.date;
    case 'custom': return tactic.dates?.includes(date);
    case 'daily': return true;
    case 'weekly': return days.includes(weekday(date));
    case 'biweekly': return days.includes(weekday(date)) && (weekNumber(cycle, date) - 1) % 2 === 0;
    case 'monthly': {
      if (!days.includes(weekday(date))) return false;
      if (tactic.ordinal === -1) return addDays(date, 7).slice(0, 7) !== date.slice(0, 7);
      return Math.ceil(Number(date.slice(-2)) / 7) === (tactic.ordinal ?? 1);
    }
    default: return false;
  }
}

export function forecast(state, start, end) {
  const planned = [];
  for (const tactic of list(state.tactics)) {
    const goal = state.goals[tactic.goalId];
    const cycle = state.cycles[goal?.cycleId];
    if (!cycle || tactic.measure !== 'lead' || !isDate(tactic.effective)) continue;
    const first = [start, cycle.start, tactic.effective].sort().at(-1);
    const last = end < cycle.end ? end : cycle.end;
    for (let date = first; date <= last; date = addDays(date, 1)) {
      if ((tactic.stop && date >= tactic.stop) || !isScheduled(tactic, cycle, date)) continue;
      const key = tactic.id + '@' + date;
      if (Object.hasOwn(state.occurrences, key)) continue;
      planned.push({
        id: key, date, tacticId: tactic.id, goalId: goal.id, cycleId: cycle.id, objectiveId: goal.objectiveId,
        title: tactic.title, minutes: tactic.minutes, owner: tactic.owner, criteria: tactic.criteria,
        external: tactic.external, priority: tactic.priority, next: tactic.next, provisional: Boolean(tactic.provisional),
        status: 'pending', audit: [], version: tactic.planVersion,
      });
    }
  }
  return planned;
}

export function materialize(state, today) {
  const earliest = list(state.cycles).map(({ start }) => start).sort()[0];
  if (!earliest || earliest > endOfWeek(today)) return false;
  const rows = forecast(state, earliest, endOfWeek(today));
  for (const row of rows) state.occurrences[row.id] = row;
  return rows.length > 0;
}

export function occurrencesBetween(state, start, end) {
  return [...list(state.occurrences).filter((row) => inRange(row.date, start, end)), ...forecast(state, start, end)]
    .sort((a, b) => a.date.localeCompare(b.date) || priorityRank(a) - priorityRank(b) || a.title.localeCompare(b.title));
}

export function priorityRank(row) {
  return ({ must: 0, should: 1, defer: 2 })[row.priority] ?? 1;
}

function recordAudit(row, type, reason, priorStatus, at, changes) {
  row.audit = [...(row.audit ?? []), { type, priorStatus, reason, at, changes }];
}

export function updateOccurrence(state, row, fields, today, at = new Date().toISOString()) {
  const current = state.occurrences[row.id] ?? row;
  const priorStatus = current.status;
  const result = { ...current, ...fields };
  if (['exception', 'delegated', 'deferred', 'carry', 'rescheduled'].includes(result.status) && !result.reason?.trim()) {
    throw Error('Document the reason for this change.');
  }
  if (result.status === 'done') {
    result.completedOn ||= today;
    if (priorStatus !== 'done') result.completedAt = at;
  } else {
    delete result.completedOn;
    delete result.completedAt;
  }
  if (result.status === 'delegated' && !result.followUp) throw Error('Choose a follow-up date for the delegated task.');
  if (!equal(current, result)) {
    const changes = Object.fromEntries(Object.keys(fields).filter((key) => !equal(current[key], result[key]))
      .map((key) => [key, { from: current[key] ?? null, to: result[key] ?? null }]));
    recordAudit(result, result.status, result.reason ?? '', priorStatus, at, changes);
    result.version = id();
  }
  state.occurrences[row.id] = result;
  return result;
}

export function reschedule(state, row, destination, reason, today) {
  if (['done', 'rescheduled', 'carry'].includes(row.status)) throw Error('This occurrence already has a final disposition.');
  const cycle = state.cycles[row.cycleId];
  if (!isDate(destination) || !inRange(destination, cycle.start, cycle.end) || destination === row.date || destination < today) {
    throw Error('Choose a different date within this cycle, today or later.');
  }
  if (occurrencesBetween(state, destination, destination).some((item) => item.tacticId === row.tacticId)) {
    throw Error('This tactic already has an occurrence on that date.');
  }
  const source = updateOccurrence(state, row, { status: 'rescheduled', reason, toDate: destination,
    retainMiss: row.date < today }, today);
  const key = row.tacticId + '@' + destination;
  state.occurrences[key] = {
    ...row, id: key, date: destination, status: 'pending', fromId: source.id, reason: '', audit: [],
    retainMiss: false, actual: 0, notes: '', blocker: '', completedOn: undefined, completedAt: undefined, taskAudit: [], version: id(),
  };
}

export function carryForward(state, row, goalId, destination, reason, today) {
  if (['done', 'rescheduled', 'carry'].includes(row.status)) throw Error('This occurrence already has a final disposition.');
  const goal = state.goals[goalId];
  const cycle = state.cycles[goal?.cycleId];
  if (!cycle || cycle.start <= state.cycles[row.cycleId].end || !isDate(destination)
      || !inRange(destination, cycle.start, cycle.end) || destination < today) {
    throw Error('Choose a goal and a valid date in a later cycle.');
  }
  const newId = id();
  const template = state.tactics[row.tacticId];
  updateOccurrence(state, row, { status: 'carry', reason, toDate: destination, retainMiss: row.date < today }, today);
  state.tactics[newId] = {
    ...template, id: newId, goalId, title: row.title, next: row.next || template.next, frequency: 'once',
    effective: destination, date: destination, projectId: '', dependencyId: '', stop: '', fromId: row.id,
  };
}

export function score(rows) {
  const excluded = rows.filter((row) => row.status === 'exception'
    || (!row.retainMiss && ['delegated', 'deferred', 'carry', 'rescheduled'].includes(row.status)));
  const completed = rows.filter((row) => row.status === 'done').length;
  const scheduled = rows.length - excluded.length;
  return { completed, scheduled, excluded: excluded.length, percent: scheduled ? Math.round(completed * 100 / scheduled) : null };
}

const clockMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

export function blocksOn(state, date) {
  return list(state.schedules).filter((block) => {
    if (block.disabled || !['both', state.settings.activeScenario].includes(block.scenario)) return false;
    if (block.date) return date === block.date;
    if (weekday(date) !== block.day || (block.anchor && date < block.anchor)) return false;
    return block.cadence !== 'biweekly' || Math.floor(dayDiff(weekStart(date), weekStart(block.anchor)) / 7) % 2 === 0;
  });
}

export function capacityOn(state, date) {
  const blocks = blocksOn(state, date);
  const boundaries = [...new Set(blocks.flatMap((block) => [clockMinutes(block.startTime), clockMinutes(block.endTime)]))].sort((a, b) => a - b);
  return boundaries.slice(1).reduce((sum, end, index) => {
    const start = boundaries[index];
    const covering = blocks.filter((block) => clockMinutes(block.startTime) <= start && clockMinutes(block.endTime) >= end);
    return sum + (covering.some((block) => !block.protected) && !covering.some((block) => block.protected) ? end - start : 0);
  }, 0);
}

export const isProtectedDay = (state, date) => blocksOn(state, date)
  .some((block) => block.protected && block.startTime === '00:00' && block.endTime === '24:00');

export function allScores(state, today) {
  return list(state.cycles).filter((cycle) => cycle.start <= today).flatMap((cycle) => {
    const through = cycle.end < endOfWeek(today) ? cycle.end : endOfWeek(today);
    const weeks = [];
    for (let start = weekStart(cycle.start); start <= through; start = addDays(start, 7)) {
      const end = addDays(start, 6);
      weeks.push({ cycleId: cycle.id, cycle: cycle.title, week: weekNumber(cycle, start), start, end,
        target: state.settings.target ?? TARGET, ...score(occurrencesBetween(state, start, end).filter((row) => row.cycleId === cycle.id)) });
    }
    return weeks;
  });
}

export function mergeStates(base, local, server, preferLocal = false) {
  const merged = createState();
  const conflicts = [];
  const choose = (previous, mine, theirs, label) => {
    if (equal(mine, previous)) return theirs;
    if (equal(theirs, previous) || equal(mine, theirs)) return mine;
    if (label.startsWith('days/') && (previous === undefined || object(previous)) && object(mine) && object(theirs)) {
      const keys = new Set([...Object.keys(previous ?? {}), ...Object.keys(mine), ...Object.keys(theirs)]);
      return Object.fromEntries([...keys].map((key) =>
        [key, choose(previous?.[key], mine[key], theirs[key], label + '/' + key)]).filter(([, value]) => value !== undefined));
    }
    conflicts.push(label);
    return preferLocal ? mine : theirs;
  };
  for (const group of MAPS) {
    const keys = new Set([...Object.keys(base[group]), ...Object.keys(local[group]), ...Object.keys(server[group])]);
    for (const key of keys) {
      const value = choose(base[group][key], local[group][key], server[group][key], group + '/' + key);
      if (value !== undefined) Object.defineProperty(merged[group], key, { value, enumerable: true, configurable: true, writable: true });
    }
  }
  for (const key of SINGLETONS) merged[key] = choose(base[key], local[key], server[key], key);
  return { state: merged, conflicts };
}
