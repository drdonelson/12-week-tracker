import { TASK_STATUSES, TASK_TEXT_LIMITS, TARGET, copy, endOfWeek, equal, id, isDate, isProtectedDay,
  isTask, list, occurrencesBetween, priorityRank, reschedule, safeTaskId, score, updateOccurrence,
  validateState, weekStart } from './model.mjs';

export const CHANGE_FORMAT = 'execution-tracker-task-changes';
export const OCCURRENCE_STATUSES = {
  pending: 'not_started', done: 'complete', delegated: 'waiting', deferred: 'deferred',
  in_progress: 'in_progress', waiting: 'waiting', blocked: 'blocked',
};
const FINAL = new Set(['exception', 'rescheduled', 'carry']);
const FIELDS = [...Object.keys(TASK_TEXT_LIMITS), 'kind', 'goalId', 'objectiveId', 'projectId',
  'priority', 'minutes', 'dueDate', 'dependencies', 'status'];
const defaults = { kind: 'task', goalId: '', objectiveId: '', projectId: '', priority: 'should', minutes: 0,
  dueDate: '', dependencies: [], status: 'not_started', ...Object.fromEntries(Object.keys(TASK_TEXT_LIMITS).map((name) => [name, ''])) };
export const taskVersion = (record) => record.version ?? 'initial';
const owns = (value, key) => Object.hasOwn(value, key);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const changeKeys = ['operationId', 'taskId', 'action', 'expectedVersion', 'fields', 'reason', 'note'];
const occurrenceId = (key) => typeof key === 'string' && key.length > 11 && key.at(-11) === '@' && isDate(key.slice(-10));

export class TaskError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function occurrenceById(state, key) {
  if (owns(state.occurrences, key)) return state.occurrences[key];
  const date = key.slice(-10);
  return occurrencesBetween(state, date, date).find((row) => row.id === key);
}

export function taskRecord(state, key) {
  if (safeTaskId(key) && owns(state.tactics, key) && isTask(state.tactics[key])) return state.tactics[key];
  if (occurrenceId(key)) return occurrenceById(state, key);
  return undefined;
}

function checkedOperation(operation) {
  if (!object(operation) || Object.keys(operation).some((key) => !changeKeys.includes(key))) {
    throw new TaskError('Use only the documented operation properties.');
  }
  const { operationId, taskId, action, expectedVersion, fields, reason, note } = operation;
  if (!safeTaskId(operationId) || typeof taskId !== 'string' || (!safeTaskId(taskId) && !occurrenceId(taskId))
      || !['create', 'update', 'complete'].includes(action)) throw new TaskError('Invalid operation identifier, task identifier or action.');
  if (action === 'create' ? expectedVersion !== undefined : !safeTaskId(expectedVersion)) {
    throw new TaskError('Updates and completions require the exported expectedVersion.');
  }
  if (action === 'create' && !safeTaskId(taskId)) throw new TaskError('Use a new task identifier for creation.');
  if (fields !== undefined && (!object(fields) || Object.keys(fields).some((key) => !FIELDS.includes(key)))) {
    throw new TaskError('One or more task fields are unsupported.');
  }
  if (note !== undefined && (typeof note !== 'string' || !note.trim() || note.length > 2000)) {
    throw new TaskError('Use a progress note of 1 to 2,000 characters.');
  }
  if (reason !== undefined && (typeof reason !== 'string' || !reason.trim() || reason.length > 1000)) {
    throw new TaskError('Use a reason of 1 to 1,000 characters.');
  }
  if (action === 'complete' && (!reason || fields !== undefined)) {
    throw new TaskError('Completion requires an explicit complete action with a reason and no field edits.');
  }
  if (fields?.status === 'complete') throw new TaskError('Use the explicit complete action.');
  if (fields?.status !== undefined && !owns(TASK_STATUSES, fields.status)) throw new TaskError('Unknown task status.');
  if (action === 'update' && !note && !Object.keys(fields ?? {}).length) throw new TaskError('Supply a change or progress note.');
  return operation;
}

function appendNote(previous, note) {
  return [previous, note].filter(Boolean).join('\n');
}

function changeTask(state, current, operation, context) {
  const { action, taskId, fields, note } = operation;
  if (action === 'create' && (owns(state.tactics, taskId) || !safeTaskId(taskId))) {
    throw new TaskError('That task identifier is already in use or invalid.', 409);
  }
  const next = { ...(current ?? defaults), ...fields, id: taskId, measure: 'task' };
  for (const name of Object.keys(TASK_TEXT_LIMITS)) {
    if (typeof next[name] === 'string') next[name] = next[name].trim();
  }
  if (note) next.notes = appendNote(next.notes, note.trim());
  if (action === 'complete') next.status = 'complete';
  next.completedAt = next.status === 'complete' ? current?.completedAt ?? context.at : null;
  next.version = id();
  state.tactics[taskId] = next;
  return next;
}

function changeOccurrence(state, row, operation, context) {
  const { fields = {}, action, reason, note } = operation;
  if (FINAL.has(row.status)) throw new TaskError('This occurrence has a final disposition. Use its linked replacement where applicable.', 409);
  if (Object.keys(fields).some((name) => !['status', 'dueDate', 'owner', 'priority', 'minutes', 'criteria', 'blocker'].includes(name))) {
    throw new TaskError('That field is unavailable for dated scored tactics.');
  }
  if (owns(fields, 'dueDate')) {
    if (Object.keys(fields).length !== 1 || note || !reason || !isDate(fields.dueDate) || isProtectedDay(state, fields.dueDate)) {
      throw new TaskError('Reschedule separately with a valid, available date and a reason.');
    }
    reschedule(state, row, fields.dueDate, reason, context.today);
    return state.occurrences[row.id];
  }
  const { status, ...edits } = fields;
  if (status) edits.status = status === OCCURRENCE_STATUSES[row.status] ? row.status : status === 'not_started' ? 'pending' : status;
  for (const key of ['owner', 'criteria', 'blocker']) {
    if (owns(edits, key) && (typeof edits[key] !== 'string' || edits[key].length > TASK_TEXT_LIMITS[key])) {
      throw new TaskError('Invalid occurrence ' + key + '.');
    }
  }
  if (owns(edits, 'priority') && !['must', 'should', 'defer'].includes(edits.priority)) throw new TaskError('Invalid priority.');
  if (owns(edits, 'minutes') && (!Number.isInteger(edits.minutes) || edits.minutes < 0 || edits.minutes > 1440)) {
    throw new TaskError('Estimated effort must be 0 to 1,440 minutes.');
  }
  if (edits.status === 'deferred' && (row.status !== 'deferred' || reason)) {
    edits.retainMiss = row.date < context.today;
    edits.reason = reason;
  } else if (edits.status && edits.status !== row.status && edits.status !== 'deferred') {
    edits.retainMiss = false;
  }
  if ((edits.status ?? row.status) === 'blocked' && !(edits.blocker ?? row.blocker)?.trim()) throw new TaskError('Enter a blocker.');
  if (action === 'complete') {
    if (row.date >= context.today && isProtectedDay(state, row.date)) throw new TaskError('This date is protected. Reschedule first.');
    if (row.date > context.today) throw new TaskError('Wait until the scheduled date to record scored completion.');
    edits.status = 'done';
    edits.reason = '';
    edits.retainMiss = false;
  }
  if (note) {
    edits.notes = appendNote(row.notes, note.trim());
    if (edits.notes.length > TASK_TEXT_LIMITS.notes) throw new TaskError('Occurrence notes exceed 8,000 characters.');
  }
  const next = updateOccurrence(state, row, edits, context.today, context.at);
  next.version = id();
  return next;
}

function recordedOperations(state) {
  const operations = new Map();
  for (const record of [...list(state.tactics).filter(isTask), ...list(state.occurrences)]) {
    for (const event of record.taskAudit ?? []) {
      if (event.operation) operations.set(event.operation.operationId, event.operation);
    }
  }
  return operations;
}

export function taskView(state, row) {
  if (isTask(row)) {
    const fields = Object.fromEntries(FIELDS.map((key) => [key, row[key]]));
    return { id: row.id, version: taskVersion(row), scored: false, ...fields, completedAt: row.completedAt };
  }
  const template = state.tactics[row.tacticId];
  return { id: row.id, version: taskVersion(row), kind: 'tactic_occurrence', scored: true, title: row.title,
    goalId: row.goalId, objectiveId: row.objectiveId ?? '', projectId: template?.projectId ?? '',
    workstream: state.projects[template?.projectId]?.title ?? '', owner: row.owner ?? '', priority: row.priority ?? 'should',
    dueDate: row.date, minutes: row.minutes ?? 0, criteria: row.criteria ?? '',
    status: OCCURRENCE_STATUSES[row.status] ?? row.status, completedAt: row.completedAt ?? null,
    completedOn: row.completedOn ?? null, notes: row.notes ?? '', blocker: row.blocker ?? '',
    external: row.external ?? '', dependencies: template?.dependencyId ? [template.dependencyId] : [],
    replaces: row.fromId ?? null, replacementDate: row.toDate ?? null };
}

export function applyTaskChanges(state, document, context) {
  if (!object(document) || document.format !== CHANGE_FORMAT || document.version !== 1
      || Object.keys(document).some((key) => !['format', 'version', 'operations'].includes(key))
      || !Array.isArray(document.operations) || document.operations.length < 1 || document.operations.length > 50) {
    throw new TaskError('Select an execution-tracker-task-changes v1 file with 1 to 50 operations.');
  }
  const next = copy(state);
  const receipts = recordedOperations(next);
  const items = [];
  const seen = new Set();
  for (const [index, raw] of document.operations.entries()) {
    try {
      const operation = checkedOperation(raw);
      const { taskId, action, expectedVersion, operationId } = operation;
      if (seen.has(taskId)) throw new TaskError('Use one operation per task in a batch.');
      seen.add(taskId);
      const current = taskRecord(next, taskId);
      if (receipts.has(operationId)) {
        if (!equal(receipts.get(operationId), operation)) throw new TaskError('This operation identifier was already used for different data.', 409);
        items.push({ taskId, action, replayed: true, after: taskView(next, current) });
        continue;
      }
      if (action !== 'create' && (!current || taskVersion(current) !== expectedVersion)) {
        throw new TaskError('The task is missing or has changed. Export or retrieve a fresh copy.', 409);
      }
      const before = current ? taskView(next, current) : null;
      const changed = current && !isTask(current) ? changeOccurrence(next, current, operation, context)
        : changeTask(next, current, operation, context);
      const after = taskView(next, changed);
      const changes = Object.fromEntries(Object.keys(after).filter((key) => key !== 'version' && !equal(before?.[key], after[key]))
        .map((key) => [key, { from: before?.[key] ?? null, to: after[key] }]));
      changed.taskAudit = [...(changed.taskAudit ?? []), { at: context.at, actor: context.actor,
        source: context.source, action, changes, operation: copy(operation) }];
      receipts.set(operationId, operation);
      items.push({ taskId, action, replayed: false, before, after });
    } catch (error) {
      throw new TaskError('Operation ' + (index + 1) + ': ' + error.message, error.status);
    }
  }
  try { validateState(next); } catch (error) { throw new TaskError(error.message); }
  return { state: next, items, changed: items.filter((item) => !item.replayed).length };
}

export function taskHistory(row) {
  const events = [...(row.audit ?? []).map((entry) => ({ ...entry, source: 'tracker' })), ...(row.taskAudit ?? [])];
  return events.sort((a, b) => a.at.localeCompare(b.at));
}

export function outstandingTasks(state, today) {
  const occurrences = occurrencesBetween(state, weekStart(today), endOfWeek(today));
  const overdue = list(state.occurrences).filter((row) => row.date < weekStart(today) && !FINAL.has(row.status));
  return [...list(state.tactics).filter(isTask), ...overdue, ...occurrences.filter((row) => !FINAL.has(row.status))]
    .map((row) => taskView(state, row)).filter((row) => row.status !== 'complete')
    .sort((a, b) => priorityRank(a) - priorityRank(b) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999')
      || a.id.localeCompare(b.id));
}

export function currentPriorities(state, today) {
  const stored = (state.days[today]?.priorities ?? []).filter(Boolean);
  const suggested = outstandingTasks(state, today).filter((row) => row.dueDate && row.dueDate <= today
    && (!row.scored || row.dueDate === today) && !['deferred', 'blocked', 'waiting'].includes(row.status)).slice(0, 3);
  return { date: today, priorities: stored.length ? stored : suggested.map((row) => row.title),
    source: stored.length ? 'daily-plan' : 'due-tasks', dueTasks: suggested };
}

export function weeklyScore(state, date) {
  const start = weekStart(date);
  const end = endOfWeek(date);
  return { start, end, target: state.settings.target ?? TARGET, ...score(occurrencesBetween(state, start, end)) };
}

export function taskExport(state, date) {
  return { format: 'execution-tracker-task-export', version: 1, date, priorities: currentPriorities(state, date),
    weeklyScore: weeklyScore(state, date), tasks: outstandingTasks(state, date),
    goals: list(state.goals).map(({ id, title, cycleId }) => ({ id, title, cycleId })),
    projects: list(state.projects).map(({ id, title, goalId }) => ({ id, title, goalId })),
    objectives: list(state.objectives).map(({ id, title }) => ({ id, title })) };
}
