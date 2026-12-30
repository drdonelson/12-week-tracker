import { MAPS, TARGET, DAY_NAMES, TASK_STATUSES, addDays, allScores, blocksOn, capacityOn, carryForward, createState, cycleFor,
  cycleGoals, dateKey, endOfWeek, equal, forecast, id, inRange, isDate, isProtectedDay, isTask, list, materialize,
  occurrencesBetween, priorityRank, reschedule, score, updateOccurrence, validateState, weekDays, weekNumber, weekStart
} from './model.mjs';
import { connect } from './sync.mjs';
import { connectBrowser, readExistingVault, vaultExists } from './vault.mjs';
import { LEGACY_KEYS, legacyArchive, mergeImport } from './migration.mjs';
import { CHANGE_FORMAT, applyTaskChanges, currentPriorities, taskExport, taskHistory, taskVersion } from './supabase/functions/_shared/task-transfer.mjs';

import { workoutView, healthLine } from './workout.mjs';

function workout() {
  return workoutView({
    state, date: selectedDate, today: currentDate, esc, root: main,
    save(apply, paint) {
      if (sync.conflict()) throw Error('Resolve the sync conflict before editing.');
      state = sync.edit(apply);
      if (paint) render();
    },
    go(date) { selectedDate = date; render(); },
  });
}
const main = document.querySelector('#workspace');
const cloudAvailable = document.body.dataset.persistence === 'cloud';
const cloudMode = cloudAvailable && new URLSearchParams(location.search).get('mode') !== 'guest';
const browserOnly = document.body.dataset.persistence === 'browser' || (cloudAvailable && !cloudMode);
let sync;
let client;
let user;
let cloudTransport;
let showAuth;
const notice = document.querySelector('#notice');
const dialog = document.querySelector('#editor');
const editor = document.querySelector('#editor-content');
const status = document.querySelector('#save-state');
const SECTIONS = { workout, today: todayView, week: weekView, plan: planView, projects: projectsView, tasks: tasksView, records: recordsView };
const PRIORITIES = { must: 'Must finish', should: 'Should finish', defer: 'Defer' };
const FREQ = { once: 'One time', daily: 'Daily', weekly: 'Weekly / multiple times per week', biweekly: 'Every other week', monthly: 'Monthly', custom: 'Custom dates' };
const STATUSES = { pending: 'Not started', done: 'Complete', in_progress: 'In progress', waiting: 'Waiting on others',
  blocked: 'Blocked', delegated: 'Delegated', deferred: 'Deferred', exception: 'Exception', rescheduled: 'Rescheduled', carry: 'Carried forward' };
const QUESTIONS = [
  ['accomplished', 'What did I accomplish?'], ['missed', 'What did I fail to execute?'], ['friction', 'What created friction?'],
  ['delegate', 'What can I delegate?'], ['stop', 'What should I stop doing?'], ['priorities', 'What are next week’s three priorities?'],
  ['alignment', 'Did my time allocation reflect my actual life priorities?'],
];
const LEGACY_ITEMS = ['Plan the day', 'CEO Block', 'Workout', 'Marriage Action', 'Breathing / Reset'];
const LEGACY_IDS = ['plan', 'ceo-block', 'workout', 'marriage', 'wellness'];
const formatDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const formatDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmt = (value, full = false) => isDate(value) ? (full ? formatDate : formatDay).format(new Date(value)) : '';
const range = (start, end) => fmt(start, true) + ' – ' + fmt(end, true);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const paragraphs = (value) => value ? '<p class="summary-note">' + esc(value) + '</p>' : '';
const empty = (value) => '<p class="empty">' + esc(value) + '</p>';
const attr = (name, value) => value ? ' ' + name : '';
const lineButton = (label, action, key = '', className = '') => `<button type="button" class="${className}" data-action="${action}" data-key="${esc(key)}">${esc(label)}</button>`;
const linkTo = (href, label) => `<a class="button" href="${esc(href)}">${esc(label)}</a>`;
const simpleOptions = (value) => Object.entries(value);
const selectRecords = (records) => records.map((record) => [record.id, record.title]);
const partial = (cycle, start) => cycle.start > start || cycle.end < addDays(start, 6);
const openTactic = (row) => ['pending', 'in_progress', 'waiting', 'blocked'].includes(row.status);
const countable = (row) => openTactic(row) || row.status === 'done';
const minutes = (value) => {
  const total = Number(value) || 0;
  const hours = Math.floor(total / 60);
  return hours ? hours + 'h' + (total % 60 ? ' ' + total % 60 + 'm' : '') : total + ' min';
};
const sum = (rows, field) => rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);

let currentDate = dateKey();
let selectedDate = currentDate;
let projectCycleId = '';
let state;
let tab = 'today';
let initialized = false;

function dayOf(date, data = state) {
  return data.days[date] ?? { id: date, priorities: [], habits: {}, inbox: {}, reflection: '' };
}

function futureCycles(date = currentDate) {
  return list(state.cycles).sort((a, b) => a.start.localeCompare(b.start)).filter((cycle) => cycle.start > date);
}

function refreshDate() {
  const actual = dateKey();
  if (actual !== currentDate) {
    if (currentDate === selectedDate) selectedDate = actual;
    currentDate = actual;
  }
}

function snapshot() {
  if (state && !sync.conflict() && forecast(state, list(state.cycles).map((cycle) => cycle.start).sort()[0] ?? currentDate,
        endOfWeek(currentDate)).length) {
    state = sync.edit((data) => materialize(data, currentDate));
  }
}

function browserLegacy() {
  return Object.fromEntries(LEGACY_KEYS.map((key) => [key, localStorage.getItem(key)]));
}

async function archiveLegacy(raw) {
  const archive = await legacyArchive(raw);
  if (!archive || list(state.legacy).some((entry) => equal(entry.raw, archive.raw))) return false;
  commit((data) => { data.legacy[archive.id] ??= archive; });
  return true;
}

function readBrowserHistory() {
  if (cloudMode) return;
  try { void archiveLegacy(browserLegacy()).catch(() => {}); } catch { /* Storage permission is handled by sync. */ }
}

const callbacks = {
  changed(next) {
    initialized = true;
    refreshDate();
    state = next;
    if (next) {
      snapshot();
      readBrowserHistory();
    }
    render();
  },
  status(message) { status.textContent = message; },
};

function commit(apply) {
  if (sync.conflict()) throw Error('Resolve the sync conflict before editing.');
  state = sync.edit((data) => {
    apply(data);
    materialize(data, currentDate);
  });
  render();
}

function setTab() {
  tab = location.hash.slice(1);
  if (tab === 'workout') { refreshDate(); selectedDate = currentDate; }
  if (!Object.hasOwn(SECTIONS, tab)) tab = 'today';
  render();
}
window.addEventListener('hashchange', setTab);
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state) return;
  refreshDate();
  snapshot();
  readBrowserHistory();
  render();
});
window.addEventListener('pageshow', () => { if (state) readBrowserHistory(); });

function render() {
  const focus = main.contains(document.activeElement) ? document.activeElement : null;
  const focusedControl = focus?.dataset;
  const open = [...main.querySelectorAll('details[data-open][open]')].map((detail) => detail.dataset.open);
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const conflict = sync?.conflict();
  notice.innerHTML = conflict ? `<div class="notice"><p>Two copies changed the same records. Export a backup or resolve the conflict to resume saving.</p>
    <div class="flex gap">${lineButton('Resolve conflict', 'conflict')}${lineButton('Export local copy', 'export')}</div></div>` : '';
  if (!state) {
    if (!initialized) return;
    main.setAttribute('aria-busy', 'false');
    if (showAuth && !user) return;
    if (browserOnly) { renderVaultPrompt(); return; }
    main.innerHTML = cloudMode ? `<h1>Couldn’t open your workspace</h1>
      <p>Reconnect to load your cloud workspace.</p>${lineButton('Retry', 'retry')}`
      : `<h1>Couldn’t open the tracker</h1>
      ${empty('Open the private tracker server or reconnect to load your plan.')}
      <div class="flex">${lineButton('Retry', 'retry')} ${linkTo('./legacy.html', 'Open legacy tracker')}</div>`;
    return;
  }
  initialized = true;
  main.setAttribute('aria-busy', 'false');
  main.onclick = main.oninput = null;
  main.innerHTML = SECTIONS[tab]();
  if (!conflict && !list(state.cycles).length && tab === 'today') {
    notice.innerHTML = `<section class="notice"><p>Start with a long-term vision, an annual objective and an execution cycle. Choose one to three goals and schedule measurable weekly tactics.</p>
      <div class="flex gap">${linkTo('#plan', 'Open Plan')}${lineButton('Try a fictional example', 'example')}
      ${cloudMode ? lineButton('Migrate from this browser', 'migrate') : lineButton('Import a plan or backup', 'import')}</div></section>`;
  }
  for (const detail of main.querySelectorAll('details[data-open]')) {
    if (open.includes(detail.dataset.open)) detail.open = true;
  }
  if (focusedControl?.focusKey) {
    const replacement = [...main.querySelectorAll('[data-focus-key]')].find((element) => element.dataset.focusKey === focusedControl.focusKey);
    replacement?.focus({ preventScroll: true });
  }
}

function renderVaultPrompt() {
  let existing;
  try { existing = sync.exists(); }
  catch {
    main.innerHTML = `<h1>Browser storage unavailable</h1>${empty('Enable site storage to use the encrypted workspace.')}
      ${linkTo('./legacy.html', 'Open original tracker')}`;
    return;
  }
  main.innerHTML = pageHead(existing ? 'Unlock your tracker' : 'Set up your tracker', 'Encrypted storage on this device')
    + (cloudAvailable ? linkTo('./', 'Open cloud tracker') : '')
    + panel(existing ? 'Private workspace' : 'Create a private workspace', `<p class="muted">Your new records stay in this browser.
      You can still open the original checklist and its history.</p>
      <form id="unlock-form" class="form-fields gap">
        <label class="field"><span>Passphrase</span><input type="password" name="passphrase" autocomplete="${existing ? 'current-password' : 'new-password'}" required></label>
        ${existing ? '' : `<label class="field"><span>Confirm passphrase</span><input type="password" name="confirmation" autocomplete="new-password" required></label>
          <p class="muted">Use at least 12 characters and keep the passphrase somewhere safe. It is required to reopen the vault.</p>`}
        <p class="error" role="alert"></p><div class="flex"><button class="primary">${existing ? 'Unlock' : 'Create vault'}</button>
          ${linkTo('./legacy.html', 'Open original tracker')}</div></form>`);
  const form = main.querySelector('#unlock-form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const error = form.querySelector('.error');
    const values = new FormData(form);
    button.disabled = true;
    error.textContent = '';
    try { await sync.unlock(values.get('passphrase'), existing ? undefined : values.get('confirmation')); }
    catch (problem) { error.textContent = problem.message; }
    finally { button.disabled = false; }
  };
}

function panel(title, body, action = '', className = '') {
  return `<section class="panel ${className}"><header><h2>${esc(title)}</h2>${action}</header>${body}</section>`;
}

function pageHead(title, subtitle, actions = '') {
  return `<header class="page-head"><div><h1>${esc(title)}</h1>${subtitle ? '<p class="muted">' + esc(subtitle) + '</p>' : ''}</div>${actions}</header>`;
}

function dateBar(date, step) {
  return `<div class="date-tools">
    <button type="button" aria-label="Previous ${step === 7 ? 'week' : 'day'}" data-action="date-shift" data-key="-${step}">‹</button>
    <label class="sr-only" for="view-date">View date</label><input type="date" id="view-date" value="${date}">
    <button type="button" aria-label="Next ${step === 7 ? 'week' : 'day'}" data-action="date-shift" data-key="${step}">›</button>
    ${date !== currentDate ? lineButton('Today', 'date-today', '', 'quiet') : ''}</div>`;
}

function trace(row) {
  const goal = state.goals[row.goalId];
  const objective = state.objectives[row.objectiveId ?? goal?.objectiveId];
  return [goal?.title, objective?.title].filter(Boolean).join(' / ');
}

function tacticRow(row, showDate = false) {
  const info = [showDate ? fmt(row.date) : '', row.minutes ? minutes(row.minutes) : '', row.priority === 'must' ? PRIORITIES.must : '',
    row.provisional ? 'Provisional' : '', ['pending', 'done'].includes(row.status) ? '' : STATUSES[row.status],
    row.owner && row.owner !== 'Me' ? row.owner : '', row.retainMiss ? 'Original miss retained' : '',
    row.completedOn > row.date ? 'Completed after due date' : ''].filter(Boolean).join(' · ');
  const title = `<strong class="${row.status === 'done' ? 'done-title' : ''}">${esc(row.title)}</strong>`;
  const unavailable = openTactic(row) && row.date >= currentDate && isProtectedDay(state, row.date);
  return `<div class="row"><div>${countable(row)
    ? `<label class="check"><input type="checkbox" data-toggle="tactic" data-key="${esc(row.id)}" data-focus-key="${esc(row.id)}"${attr('checked', row.status === 'done')}${attr('disabled', unavailable)}><span>${title}</span></label>`
    : title}${info ? '<p class="minutes">' + esc(info) + '</p>' : ''}
    ${unavailable ? '<small class="flag">Protected day. Reschedule this tactic.</small>' : ''}</div>
    <button type="button" aria-label="Details for ${esc(row.title)}" data-action="occurrence" data-key="${esc(row.id)}">Details</button></div>`;
}

function goalRows(cycle) {
  if (!cycle) return empty('This is a review, recovery and planning week.');
  return cycleGoals(state, cycle.id).map((goal) => `<div class="row"><div><strong>${esc(goal.title)}</strong>
    <p class="minutes">${esc(state.objectives[goal.objectiveId]?.title ?? '')}</p></div>${lineButton('Edit', 'goal', goal.id)}</div>`).join('')
    || empty('Planning shell. Add goals when you’re ready.');
}

function sessionRow(session) {
  return `<div class="row"><div><label class="check"><input type="checkbox" data-toggle="session" data-key="${esc(session.id)}" data-focus-key="${esc(session.id)}"
      ${attr('checked', session.done)}${attr('disabled', session.date && !session.done && isProtectedDay(state, session.date))}>
    <span><strong class="${session.done ? 'done-title' : ''}">${esc(session.title)}</strong></span></label>
    <p class="minutes">${esc([session.date && fmt(session.date), session.minutes && minutes(session.minutes), session.next].filter(Boolean).join(' · '))}</p></div>
    ${lineButton('Edit', 'session', session.id)}</div>`;
}

function milestoneRows(project) {
  return list(state.tactics).filter((item) => item.projectId === project.id);
}

function milestoneDone(tactic) {
  if (isTask(tactic)) return tactic.status === 'complete';
  return list(state.occurrences).some((row) => row.tacticId === tactic.id && row.status === 'done');
}

function projectFocus(project) {
  const open = milestoneRows(project).filter((tactic) => !milestoneDone(tactic) && !tactic.stop && tactic.status !== 'deferred');
  const allSessions = list(state.sessions);
  const active = open.find((tactic) => allSessions.some((session) => session.tacticId === tactic.id && session.done)) ?? open[0];
  const sessions = allSessions.filter((item) => item.tacticId === active?.id);
  const next = sessions.find((item) => !item.done);
  const latest = sessions.filter((item) => item.done).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0];
  return next?.next || next?.title || latest?.next || active?.next || project.next || active?.title || '';
}

function projectNext(cycle) {
  const projects = list(state.projects).filter((project) => project.status === 'active'
    && (!cycle || state.goals[project.goalId]?.cycleId === cycle.id));
  if (!projects.length) return empty('No active projects in this cycle.');
  return projects.map((project) => `<div class="row"><div><strong>${esc(project.title)}</strong><p>${esc(projectFocus(project) || 'Add a next action.')}</p></div>
    ${lineButton('Open', 'open-project', project.id)}</div>`).join('');
}

function todayView() {
  const date = selectedDate;
  const day = dayOf(date);
  const cycle = cycleFor(state, date);
  const due = occurrencesBetween(state, date, date);
  const work = list(state.sessions).filter((session) => session.date === date);
  const { priorities } = currentPriorities(state, date);
  const tasks = list(state.tactics).filter((row) => isTask(row) && row.dueDate && row.dueDate <= date
    && (row.status !== 'complete' || row.dueDate === date)).sort((a, b) => priorityRank(a) - priorityRank(b));
  const priorityBody = priorities.length ? '<ol class="priority-list">' + priorities.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ol>' : empty('Set up to three priorities for this day.');
  const habits = list(state.habits).filter((habit) => !habit.retired).map((habit) => `<div class="row">
    <label class="check"><input type="checkbox" data-toggle="habit" data-key="${esc(habit.id)}" data-focus-key="${esc(habit.id)}" ${attr('checked', day.habits?.[habit.id])}>
    <span>${esc(habit.title)}</span></label></div>`).join('');
  const inbox = list(day.inbox ?? {}).map((task) => `<div class="row"><label class="check"><input type="checkbox" data-toggle="inbox" data-key="${esc(task.id)}"
    data-focus-key="${esc(task.id)}" ${attr('checked', task.done)}><span class="${task.done ? 'done-title' : ''}">${esc(task.title)}</span></label>
    ${lineButton('Plan', 'promote', task.id)}</div>`).join('');
  const planned = sum(due.filter(countable), 'minutes') + sum(work, 'minutes');
  const blocked = isProtectedDay(state, date) ? '<p class="flag">This day is protected. Move any remaining commitments to an available day.</p>' : '';
  return pageHead(date === currentDate ? 'Today' : 'Daily check-in', fmt(date) + (cycle ? ' · ' + cycle.title : ''), dateBar(date, 1))
    + healthLine(state, date)
    + `<div class="grid split"><div>
    ${panel('Top three priorities', priorityBody, lineButton('Edit', 'priorities'), 'tint')}
    ${panel('Scheduled tactics', blocked + (due.map((row) => tacticRow(row)).join('') || empty('No tactics scheduled.'))
      + (work.length ? '<h3 class="gap">Work sessions</h3>' + work.map(sessionRow).join('') : ''), '<span class="minutes">Est. ' + minutes(planned) + '</span>')}
    ${panel('Quick capture', `<form class="capture" id="capture-form"><label class="sr-only" for="capture">Capture a task</label>
      <input id="capture" name="capture" maxlength="180" required placeholder="What came up?"><button class="primary">Add</button></form>${inbox}`)}
    </div><div>
    ${panel('Daily habits', habits || empty('Add habits from Records.'), '<span class="minutes">Unscored</span>')}
    ${panel('Strategic tasks due', tasks.map(taskRow).join('') || empty('No strategic tasks due.'), lineButton('Add task', 'task'))}
    ${panel('Project next actions', projectNext(cycle))}
    <section class="panel"><details data-open="reflection"><summary>Short reflection</summary>${paragraphs(day.reflection)}
    ${lineButton(day.reflection ? 'Edit reflection' : 'Add reflection', 'reflection')}</details></section>
    </div></div>`;
}

function weekView() {
  const start = weekStart(selectedDate);
  const end = endOfWeek(selectedDate);
  const active = list(state.cycles).filter((cycle) => cycle.start <= end && cycle.end >= start).sort((a, b) => a.start.localeCompare(b.start));
  const rows = occurrencesBetween(state, start, end);
  const sessions = list(state.sessions).filter((session) => session.date && inRange(session.date, start, end));
  const stats = score(rows);
  const target = state.settings.target ?? TARGET;
  const planned = sum(rows.filter(countable), 'minutes') + sum(sessions, 'minutes');
  const actual = sum(rows, 'actual') + sum(sessions, 'actual');
  const available = weekDays(start).reduce((total, date) => total + capacityOn(state, date), 0);
  const dailyOverflow = weekDays(start).filter((day) => {
    const dayTime = sum(rows.filter((row) => row.date === day && countable(row)), 'minutes')
      + sum(sessions.filter((session) => session.date === day), 'minutes');
    return dayTime > capacityOn(state, day) + 30 || (dayTime > 0 && isProtectedDay(state, day));
  });
  const followUps = list(state.occurrences).filter((row) => row.followUp && row.followUp <= end && !row.followedUp
    && (row.status === 'delegated' || (row.external && !['received', 'closed'].includes(row.externalStatus))));
  const deadlineEnd = addDays(end, 7);
  const deadlines = [
    ...occurrencesBetween(state, start, deadlineEnd).filter((row) =>
      openTactic(row) && ['once', 'custom'].includes(state.tactics[row.tacticId]?.frequency)),
    ...list(state.tactics).filter((task) => isTask(task) && !['complete', 'deferred'].includes(task.status)
      && inRange(task.dueDate, start, deadlineEnd)),
  ].sort((a, b) => (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date) || priorityRank(a) - priorityRank(b)).slice(0, 8);
  const review = state.weeklyReviews[start];
  const prior = state.weeklyReviews[addDays(start, -7)]?.priorities;
  const title = active.map((cycle) => cycle.title + ' · Week ' + weekNumber(cycle, start) + (partial(cycle, start) ? ' (partial)' : '')).join(' / ');
  return pageHead('Week', title || 'Review, recovery and planning', dateBar(selectedDate, 7))
    + healthLine(state, selectedDate, true)
    + `<div class="tiles">
      <div><small>Execution · ${target}% target</small><strong class="${stats.percent >= target ? 'achieved' : ''}">${stats.percent === null ? '—' : stats.percent + '%'}</strong></div>
      <div><small>Completed / scheduled</small><strong>${stats.completed} / ${stats.scheduled}</strong>${stats.excluded ? '<small>' + stats.excluded + ' documented exclusions</small>' : ''}</div>
      <div><small>Estimated / actual</small><strong>${minutes(planned)} / ${minutes(actual)}</strong></div>
      <div><small>Available capacity · ${state.settings.activeScenario}</small><strong>${minutes(available)}</strong></div>
    </div>
    ${planned > available + 60 || dailyOverflow.length ? `<p class="notice flag">Planned time exceeds available capacity${dailyOverflow.length
        ? ' on ' + dailyOverflow.map((item) => fmt(item)).join(', ') : ' this week'}. Review the dates or schedule.</p>` : ''}
    <div class="grid split gap"><div>
    ${panel('Scheduled tactics', rows.length || sessions.length ? weekDays(start).map((date) => {
      const daily = rows.filter((row) => row.date === date);
      const work = sessions.filter((session) => session.date === date);
      if (!daily.length && !work.length) return '';
      return `<details data-open="${date}" ${attr('open', date === selectedDate || date === currentDate)}><summary>${fmt(date)} <span class="minutes">· ${daily.filter((row) => row.status === 'done').length}/${score(daily).scheduled}</span></summary>
        ${daily.map((row) => tacticRow(row)).join('')}${work.map(sessionRow).join('')}</details>`;
    }).join('') : empty('No tactics scheduled this week.'), '<span class="minutes">' + esc(range(start, end)) + '</span>')}
    ${panel('Weekly review', (prior ? '<p class="summary-note"><strong>Priorities from the previous review</strong>\n' + esc(prior) + '</p>' : '')
      + (review ? QUESTIONS.filter(([key]) => review[key]).map(([key, prompt]) => '<div class="gap"><h3>' + esc(prompt) + '</h3>' + paragraphs(review[key]) + '</div>').join('')
        : empty('Seven short prompts. Aim for about 10 minutes.')), lineButton(review ? 'Edit review' : 'Start review', 'weekly-review', start))}
    </div><div>
    ${panel('Cycle goals', active.length ? active.map(goalRows).join('') : goalRows(null),
      active.length ? lineButton('Add goal', 'new-goal', active[0].id) : '')}
    ${panel('Upcoming deadlines', deadlines.length ? deadlines.map((row) => isTask(row) ? taskRow(row) : tacticRow(row, true)).join('') : empty('No near-term milestones.'))}
    ${panel('Delegated follow-ups', followUps.length ? followUps.map((row) => `<div class="row"><div><strong>${esc(row.title)}</strong>
      <p class="minutes">${esc(row.externalOwner || row.owner || 'Unassigned')} · ${fmt(row.followUp)}</p></div>${lineButton('Follow up', 'occurrence', row.id)}</div>`).join('')
      : empty('No delegated follow-ups due.'))}
    ${panel('Time blocks', weekDays(start).map((date) => {
      const blocks = blocksOn(state, date);
      return blocks.length ? `<details data-open="blocks-${date}"><summary>${fmt(date)}</summary>${blocks.map((block) =>
        `<div class="row"><div><strong>${esc(block.title)}</strong><p class="minutes">${esc(block.startTime)}–${esc(block.endTime)}${block.protected ? ' · Protected' : ''}</p></div></div>`).join('')}</details>` : '';
    }).join('') || empty('No time blocks configured.'), linkTo('#plan', 'Manage in Plan'))}
    </div></div>`;
}

function recordRow(record, action, meta = '') {
  return `<div class="row"><div><strong>${esc(record.title)}</strong>${meta ? '<p class="minutes">' + esc(meta) + '</p>' : ''}
    ${paragraphs(record.notes)}</div>${lineButton('Edit', action, record.id)}</div>`;
}

function planView() {
  const current = cycleFor(state, currentDate);
  const cycles = list(state.cycles).sort((a, b) => a.start.localeCompare(b.start));
  const cycleCard = (cycle) => {
    const goals = cycleGoals(state, cycle.id);
    const milestones = list(state.tactics).filter((tactic) => goals.some((goal) => goal.id === tactic.goalId)
      && (isTask(tactic) ? tactic.kind === 'milestone' : tactic.frequency === 'once' && tactic.measure === 'lead'));
    const done = milestones.filter(milestoneDone).length;
    const review = state.cycleReviews[cycle.id];
    return `<details data-open="cycle-${esc(cycle.id)}"${attr('open', cycle.id === current?.id)}>
      <summary>${esc(cycle.title)} <span class="minutes">· ${esc(range(cycle.start, cycle.end))}</span></summary>
      <p class="minutes">${cycle.kind === 'standard' ? '12-week cycle' : 'Custom sprint'}${goals.length ? ' · ' + done + '/' + milestones.length + ' milestones completed' : ' · Planning shell'}</p>
      ${paragraphs(cycle.notes)}${milestones.length ? '<progress aria-label="Milestone progress" value="' + done + '" max="' + milestones.length + '"></progress>' : ''}
      ${goalRows(cycle)}${review?.outcome ? '<p class="summary-note"><strong>Cycle review</strong>\n' + esc(review.outcome) + '</p>' : ''}
      <div class="flex gap">${lineButton('Edit cycle', 'cycle', cycle.id)}${lineButton('Add goal', 'new-goal', cycle.id)}
      ${lineButton('Open projects', 'open-cycle', cycle.id)}${lineButton('Cycle review', 'cycle-review', cycle.id)}${lineButton('Export cycle', 'export-cycle', cycle.id)}</div></details>`;
  };
  const collections = (key, title, action, description) => panel(title,
    (description ? '<p class="muted">' + esc(description) + '</p>' : '') + (list(state[key]).map((record) => recordRow(record, action, [record.status, record.date && fmt(record.date, true)].filter(Boolean).join(' · '))).join('')
      || empty('No items yet.')), lineButton('Add', action));
  const annualTitle = state.annual.year ? state.annual.year + ' annual plan' : 'Annual plan';
  const objectives = list(state.objectives).sort((a, b) => a.order - b.order);
  const schedule = list(state.schedules).sort((a, b) => (a.scenario + (a.day ?? 0) + a.startTime).localeCompare(b.scenario + (b.day ?? 0) + b.startTime));
  return pageHead('Strategic plan', current?.title ?? 'Between execution cycles')
    + panel('North Star' + (state.northStar.year ? ' · ' + state.northStar.year : ''), paragraphs(state.northStar.text) || empty('Add a long-term vision.'), lineButton('Edit', 'north-star'), 'tint')
    + panel(annualTitle, paragraphs(state.annual.theme) + '<h3 class="gap">Primary objectives</h3>'
      + (objectives.map((item) => recordRow(item, 'objective')).join('') || empty('Add an annual objective.'))
      + lineButton('Add objective', 'objective'), lineButton('Edit theme', 'annual'))
    + panel('Supporting annual commitments',
      '<p class="muted">Financial aspirations are targets and depend on financial capacity.</p>'
      + (list(state.commitments).map((item) => recordRow(item, 'commitment', item.status)).join('') || empty('No supporting commitments.')), lineButton('Add', 'commitment'))
    + panel('Execution cycles', cycles.map(cycleCard).join('') || empty('Add a cycle to start planning.'), lineButton('Add cycle', 'cycle'))
    + panel('Execution target', '<p>' + (state.settings.target ?? TARGET) + '% weekly completion</p>', lineButton('Edit target', 'target'))
    + collections('initiatives', 'Supporting initiatives', 'initiative', 'Initiatives stay outside the weekly score. Deferred ideas and funding decisions can live here.')
    + collections('constraints', 'Financial constraints', 'constraint', 'Figures and proposed commitments are editable planning inputs.')
    + panel('Capacity and schedules', `<p><strong>Scenario ${state.settings.activeScenario}</strong> </p>
      <p class="muted">Available blocks set capacity. Protected blocks take precedence. Times marked provisional can be adjusted.</p>
      <div class="flex gap">${lineButton('Change scenario', 'scenario')}${lineButton('Add time block', 'block')}</div>`
      + ['A', 'B', 'both'].map((scenario) => `<details data-open="scenario-${scenario}"><summary>${scenario === 'both' ? 'Shared and protected blocks' : 'Scenario ' + scenario}</summary>${schedule
        .filter((block) => block.scenario === scenario).map((block) => recordRow(block, 'block',
          [block.date ? fmt(block.date, true) : DAY_NAMES[block.day - 1], block.startTime + '–' + block.endTime, block.protected ? 'Protected' : 'Available', block.cadence === 'biweekly' ? 'Every other week' : '', block.provisional ? 'Provisional' : ''].filter(Boolean).join(' · '))).join('') || empty('No blocks.')}</details>`).join(''));
}

function safeURL(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; }
}

function externalLink(value, title) {
  const url = safeURL(value);
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>` : '';
}

function templateCard(tactic, allOccurrences) {
  if (isTask(tactic)) return taskRow(tactic);
  const sessions = list(state.sessions).filter((session) => session.tacticId === tactic.id);
  const occurrences = allOccurrences.get(tactic.id) ?? [];
  const completed = occurrences.filter((row) => row.status === 'done').length;
  const dependency = state.tactics[tactic.dependencyId];
  return `<details data-open="tactic-${esc(tactic.id)}"><summary>${esc(tactic.title)}</summary>
    <p class="minutes">${esc([FREQ[tactic.frequency], tactic.measure === 'lag' ? 'Lag measure / unscored' : completed + '/' + score(occurrences).scheduled + ' completed',
      tactic.date && fmt(tactic.date, true), PRIORITIES[tactic.priority], tactic.owner, tactic.stop && 'Retires ' + fmt(tactic.stop, true)].filter(Boolean).join(' · '))}</p>
    ${tactic.next ? '<p><strong>Next</strong> · ' + esc(tactic.next) + '</p>' : ''}
    ${tactic.criteria ? '<p><strong>Completion</strong> · ' + esc(tactic.criteria) + '</p>' : ''}
    ${tactic.external ? '<p><strong>External outcome</strong> · ' + esc(tactic.external) + '</p>' : ''}
    ${dependency ? '<p><strong>Depends on</strong> · ' + esc(dependency.title) + '</p>' : ''}
    ${paragraphs(tactic.notes)}${externalLink(tactic.link, 'Open related document')}
    ${sessions.length ? '<div class="inset"><h3>Work sessions · ' + sessions.filter((session) => session.done).length + '/' + sessions.length + '</h3>' + sessions.map(sessionRow).join('') + '</div>' : ''}
    <div class="flex gap">${lineButton('Edit tactic', 'tactic', tactic.id)}${lineButton('Add work session', 'new-session', tactic.id)}
    ${tactic.measure === 'lag' ? lineButton('Record metric', 'new-metric', tactic.id) : ''}</div></details>`;
}

function projectsView() {
  const cycles = list(state.cycles).sort((a, b) => a.start.localeCompare(b.start));
  const cycle = state.cycles[projectCycleId] ?? cycleFor(state, selectedDate) ?? futureCycles()[0] ?? cycles.at(-1);
  if (!cycle) return pageHead('Projects', '') + panel('Projects', empty('Create a cycle in Plan first.'), linkTo('#plan', 'Open Plan'));
  const goals = cycleGoals(state, cycle.id);
  const ids = new Set(goals.map(({ id }) => id));
  const projects = list(state.projects).filter((project) => ids.has(project.goalId));
  const tactics = list(state.tactics).filter((tactic) => ids.has(tactic.goalId));
  const allOccurrences = new Map();
  for (const row of occurrencesBetween(state, cycle.start, cycle.end)) {
    if (!allOccurrences.has(row.tacticId)) allOccurrences.set(row.tacticId, []);
    allOccurrences.get(row.tacticId).push(row);
  }
  const fields = `<label class="sr-only" for="project-cycle">Project cycle</label><select id="project-cycle">${cycles.map((item) =>
    `<option value="${esc(item.id)}"${attr('selected', item.id === cycle.id)}>${esc(item.title)}</option>`).join('')}</select>`;
  return pageHead('Projects', cycle.title, fields)
    + goals.map((goal) => {
      const own = projects.filter((project) => project.goalId === goal.id);
      const withoutProject = tactics.filter((tactic) => tactic.goalId === goal.id && !tactic.projectId);
      return panel(goal.title, paragraphs(goal.notes) + paragraphs(goal.targets)
        + (state.objectives[goal.objectiveId] ? '<p class="minutes">' + esc(state.objectives[goal.objectiveId].title) + '</p>' : '')
        + '<div class="flex gap">' + lineButton('Add project', 'new-project', goal.id) + lineButton('Add tactic', 'new-tactic', goal.id) + '</div>'
        + own.map((project) => {
          const milestones = tactics.filter((tactic) => tactic.projectId === project.id);
          return `<details data-open="project-${esc(project.id)}" id="project-${esc(project.id)}"><summary>${esc(project.title)} <span class="minutes">· ${milestones.filter(milestoneDone).length}/${milestones.length}</span></summary>
            <p class="minutes">${esc(STATUSES[project.status] ?? project.status)}</p>
            ${projectFocus(project) ? '<p><strong>Next</strong> · ' + esc(projectFocus(project)) + '</p>' : ''}
            ${project.criteria ? '<p><strong>Completion</strong> · ' + esc(project.criteria) + '</p>' : ''}
            ${project.dependencies ? '<p><strong>Dependencies</strong> · ' + esc(project.dependencies) + '</p>' : ''}
            ${paragraphs(project.notes)}${externalLink(project.link, 'Open related document')}
            <div class="flex gap">${lineButton('Edit project', 'project', project.id)}${lineButton('Add milestone', 'new-milestone', project.id)}
            ${lineButton('Add scored tactic', 'project-tactic', project.id)}</div>
            <div class="inset">${milestones.map((tactic) => templateCard(tactic, allOccurrences)).join('') || empty('No milestones yet.')}</div></details>`;
        }).join('') + withoutProject.map((tactic) => templateCard(tactic, allOccurrences)).join(''), lineButton('Edit goal', 'goal', goal.id));
    }).join('')
    + (!goals.length ? panel('Cycle goals', empty('Add a goal before creating tactics and projects.'), lineButton('Add goal', 'new-goal', cycle.id)) : '');
}

function legacyRows() {
  const rows = new Map();
  for (const archive of list(state.legacy)) {
    try {
      const entries = JSON.parse(archive.raw[LEGACY_KEYS[0]]) ?? {};
      const items = JSON.parse(archive.raw[LEGACY_KEYS[1]]) ?? [];
      const titles = LEGACY_IDS.map((_, index) => items[index]?.title || LEGACY_ITEMS[index]);
      for (const [date, entry] of Object.entries(entries)) {
        if (!isDate(date) || !entry || typeof entry !== 'object') continue;
        const checks = LEGACY_IDS.map((key) => Boolean(entry.items?.[key]));
        if (!checks.some(Boolean) && !entry.win?.trim() && !entry.friction?.trim()) continue;
        const row = { date, entry, titles, checks, percent: Math.round(checks.filter(Boolean).length * 100 / LEGACY_IDS.length) };
        rows.set(JSON.stringify([date, entry, titles]), row);
      }
    } catch { /* The exact source is retained in the backup, even when it cannot be rendered. */ }
  }
  return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function taskRow(task) {
  const detail = [TASK_STATUSES[task.status], task.kind === 'milestone' ? 'Milestone' : '', task.dueDate && fmt(task.dueDate, true),
    task.workstream, task.owner, task.priority === 'must' && PRIORITIES.must].filter(Boolean).join(' · ');
  return `<div class="row"><div><strong class="${task.status === 'complete' ? 'done-title' : ''}">${esc(task.title)}</strong>
    <p class="minutes">${esc(detail)}</p></div>${lineButton('Details', 'task', task.id)}</div>`;
}

function tasksView() {
  const tasks = list(state.tactics).filter(isTask).sort((a, b) => priorityRank(a) - priorityRank(b)
    || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.title.localeCompare(b.title));
  const open = tasks.filter((task) => task.status !== 'complete');
  return pageHead('Tasks', 'Strategic commitments and milestones', lineButton('Add task', 'task'))
    + panel('Outstanding', open.map(taskRow).join('') || empty('No outstanding strategic tasks.'))
    + panel('Completed', tasks.filter((task) => task.status === 'complete').map(taskRow).join('') || empty('No completed strategic tasks.'))
    + panel('Task transfer', '<div class="flex gap">' + lineButton('Export task snapshot', 'task-export')
      + lineButton('Preview task updates', 'task-import') + '</div>');
}

const taskDocument = (...operations) => ({ format: CHANGE_FORMAT, version: 1, operations });
const taskContext = (source) => ({ at: new Date().toISOString(), today: currentDate, source, actor: user?.id ?? 'local-owner' });

function saveTaskDocument(document, source) {
  refreshDate();
  commit((data) => {
    const result = applyTaskChanges(data, document, taskContext(source));
    data.tactics = result.state.tactics;
    data.occurrences = result.state.occurrences;
  });
}

function taskEditor(key, projectId = '') {
  const old = key ? state.tactics[key] : null;
  if (key && !isTask(old)) throw Error('This task is unavailable.');
  const project = state.projects[projectId];
  const record = old ? { ...old, dependencyList: old.dependencies.join(', ') } : {
    kind: project ? 'milestone' : 'task', goalId: project?.goalId ?? '', projectId, owner: 'Me', priority: 'should',
    status: 'not_started',
  };
  const history = old ? taskHistory(old) : [];
  const details = old ? '<p class="minutes">' + esc(old.id + (old.completedAt ? ' · Completed ' + new Date(old.completedAt).toLocaleString() : '')) + '</p>'
    + (history.length ? '<details><summary>Change history</summary><ul>' + [...history].reverse().map((event) => '<li>' + esc([
      new Date(event.at).toLocaleString(), event.source, event.action, event.operation?.reason,
      Object.keys(event.changes ?? {}).join(', '),
    ].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>' : '') : '';
  const goalOptions = list(state.goals).map((goal) => [goal.id, goal.title + ' · ' + state.cycles[goal.cycleId].title]);
  openEditor(old ? old.title : 'New strategic task', record, [
    requiredTitle, choice('kind', 'Type', [['task', 'Task'], ['milestone', 'Milestone']]),
    choice('status', 'Status', simpleOptions(TASK_STATUSES).filter(([status]) => status !== 'complete' || old?.status === 'complete')),
    choice('goalId', 'Cycle goal', [['', 'None'], ...goalOptions]),
    choice('objectiveId', 'Annual objective', fromList(list(state.objectives))),
    choice('projectId', 'Project', fromList(list(state.projects))),
    field('workstream', 'Workstream'), field('owner', 'Owner'),
    choice('priority', 'Priority', simpleOptions(PRIORITIES)), dateField('dueDate', 'Due date'),
    minutesField('minutes', 'Estimated minutes'), textarea('criteria', 'Completion criteria'),
    textarea('blocker', 'Blocker'), notesField, field('external', 'External source reference'),
    field('dependencyList', 'Task IDs this depends on', 'text', { hint: 'Separate task IDs with commas. Find each ID in its detail view.' }),
  ], (values) => {
    const { dependencyList, ...fields } = values;
    fields.dependencies = dependencyList.split(/[\s,]+/).filter(Boolean);
    fields.minutes ||= 0;
    if (fields.status === 'complete') delete fields.status;
    if (old && Object.keys(fields).every((name) => equal(fields[name], old[name]))) return;
    const operation = { operationId: id(), action: old ? 'update' : 'create', taskId: key || id(), fields };
    if (old) operation.expectedVersion = taskVersion(old);
    saveTaskDocument(taskDocument(operation), 'browser');
  }, { details, actions: old && old.status !== 'complete' ? lineButton('Record completion', 'task-complete', old.id) : '' });
}

function completeTask(key) {
  const old = state.tactics[key];
  if (!isTask(old) || old.status === 'complete') throw Error('This task is unavailable for completion.');
  openEditor('Complete ' + old.title, {}, [field('reason', 'Completion evidence', 'textarea', { required: true, maxlength: 1000 })], ({ reason }) => {
    saveTaskDocument(taskDocument({ operationId: id(), expectedVersion: taskVersion(old), taskId: key, action: 'complete', reason }), 'browser');
  }, { details: paragraphs(old.criteria), save: 'Confirm completion' });
}

async function previewTaskFile(file) {
  if (file.size > 128 * 1024) throw Error('Task update files may contain up to 128 KB.');
  const document = JSON.parse(await file.text());
  const preview = applyTaskChanges(state, document, taskContext('import'));
  const operationByTask = new Map(document.operations.map((operation) => [operation.taskId, operation]));
  const details = '<ul>' + preview.items.map(({ action, replayed, before, after }) => {
    const operation = operationByTask.get(after.id);
    const diff = replayed ? 'Already applied' : Object.keys(after).filter((name) => !['version', 'id', 'completedAt', 'completedOn'].includes(name)
      && !equal(before?.[name], after[name]) && (before || after[name])).map((name) => {
      const from = before?.[name];
      const label = ({ dueDate: 'Due date', goalId: 'Cycle goal', objectiveId: 'Annual objective', projectId: 'Project',
        completedAt: 'Completed at', external: 'External reference', minutes: 'Estimated minutes' })[name] ?? name;
      const value = (item) => name === 'status' ? TASK_STATUSES[item] ?? item : Array.isArray(item) ? item.join(', ') : item;
      if (name === 'notes' && operation.note && !Object.hasOwn(operation.fields ?? {}, 'notes')) return 'Append note: ' + operation.note;
      return label + ': ' + (before ? (value(from) || '—') + ' → ' : '') + (value(after[name]) || '—');
    }).join('\n');
    return '<li><strong>' + esc(after.title + ' · ' + action + (after.scored ? ' · scored tactic' : '')) + '</strong>'
      + paragraphs([diff, !replayed && operation.reason].filter(Boolean).join('\n')) + '</li>';
  }).join('') + '</ul>';
  openEditor('Review task updates', {}, [], () => {
    if (preview.changed) saveTaskDocument(document, 'import');
  }, { details, save: preview.changed ? 'Apply ' + preview.changed + (preview.changed === 1 ? ' change' : ' changes') : 'Done' });
}

function recordsView() {
  const scores = allScores(state, currentDate).filter((item) => item.start < weekStart(currentDate)).reverse();
  const legacy = legacyRows();
  const metrics = list(state.metrics).sort((a, b) => b.date.localeCompare(a.date));
  return pageHead('Records', 'Scores, measures and backups', lineButton(browserOnly ? 'Save now' : 'Sync now', 'retry'))
    + panel('Weekly execution history', scores.length ? `<div class="table-wrap"><table><thead><tr><th>Week of</th><th>Cycle</th><th>Completed / scheduled</th><th>Score</th><th>Excluded</th></tr></thead>
    <tbody>${scores.map((item) => `<tr><td><button type="button" class="quiet" data-action="open-week" data-key="${item.start}">${fmt(item.start, true)}</button></td>
    <td>${esc(item.cycle)} · ${item.week}</td><td>${item.completed} / ${item.scheduled}</td><td>${item.percent === null ? '—' : item.percent + '%'}</td><td>${item.excluded}</td></tr>`).join('')}</tbody></table></div>`
      : empty('Completed weeks will appear here.'), lineButton('Export score CSV', 'score-csv'))
    + panel('Lag measures and baselines', '<p class="muted">Log an observation when measured. These entries do not affect execution scores.</p>'
      + (metrics.map((metric) => recordRow(metric, 'metric', [fmt(metric.date, true), metric.value, metric.unit].filter(Boolean).join(' · '))).join('')
      || empty('Track labs, measured VO₂ max, body composition, strength, financial results or another outcome.')), lineButton('Add measurement', 'metric'))
    + panel('Historical daily checklist', (legacy.length ? legacy.slice(0, 35).map(({ date, entry, titles, checks, percent }, index) =>
      `<details data-open="legacy-${index}"><summary>${fmt(date, true)} · ${percent}%</summary><ul>${titles.map((title, i) =>
        `<li>${checks[i] ? '✓ ' : '○ '}${esc(title)}</li>`).join('')}</ul>
      ${entry.win ? '<h3>Win</h3>' + paragraphs(entry.win) : ''}${entry.friction ? '<h3>Friction</h3>' + paragraphs(entry.friction) : ''}</details>`).join('')
      + (legacy.length > 35 ? '<p class="minutes">Showing the latest 35 entries. The backup includes every archived record.</p>' : '')
      : empty('No legacy history has been imported from this or another device.'))
      + '<div class="flex gap">' + linkTo('./legacy.html', 'Open original tracker') + lineButton('Import legacy archive', 'import') + '</div>')
    + panel('Daily habits', list(state.habits).map((item) => recordRow(item, 'habit', item.retired ? 'Retired' : '')).join('') || empty('No habits configured.'),
      lineButton('Add habit', 'habit'))
    + (cloudMode ? panel('Migrate browser records', '<p class="muted">Make a backup of this browser’s guest vault and checklist, then import it into this private account. Repeat for every device that has records.</p>',
      lineButton('Back up browser records', 'migrate')) : '')
    + panel('Backups and transfer', '<p class="muted">Backup files contain your private plan, check-ins and archived history. Store them privately.</p>'
      + '<div class="flex gap">' + lineButton('Export full backup', 'export') + lineButton('Import backup', 'import')
      + (sync.backups().length ? lineButton('Export browser drafts', 'export-drafts') : '') + '</div>');
}

function field(name, label, type = 'text', options = {}) {
  return { name, label, type, ...options };
}

const textarea = (name, label) => field(name, label, 'textarea');
const choice = (name, label, options, required = false) => field(name, label, 'select', { options, required });
const checkbox = (name, label) => field(name, label, 'checkbox');
const requiredTitle = field('title', 'Name', 'text', { required: true, maxlength: 180 });
const notesField = textarea('notes', 'Notes or evidence');
const fromList = (records) => [['', 'None'], ...selectRecords(records)];
const dateField = (name, label, options = {}) => field(name, label, 'date', options);
const minutesField = (name, label) => field(name, label, 'number', { min: 0, max: 1440 });
const checkChoice = (name, label, options) => field(name, label, 'checks', { options });

function fieldHTML(config, value) {
  const { name, label, type } = config;
  const inputId = 'f-' + name;
  const attributes = ['required', 'min', 'max', 'maxlength', 'placeholder', 'autocomplete'].map((item) => config[item] === undefined ? ''
    : item === 'required' ? attr(item, config[item]) : ' ' + item + '="' + esc(config[item]) + '"').join('');
  const extra = config.hint ? '<small>' + esc(config.hint) + '</small>' : '';
  if (type === 'checkbox') return `<label class="field check-field"><input type="checkbox" name="${name}"${attr('checked', value)}>${esc(label)}</label>${extra}`;
  if (type === 'checks') return `<fieldset class="field"><legend>${esc(label)}</legend><div>${config.options.map(([key, title]) =>
    `<label class="check-field"><input type="checkbox" name="${name}" value="${esc(key)}"${attr('checked', value?.includes(key))}>${esc(title)}</label>`).join('')}</div>${extra}</fieldset>`;
  const input = type === 'textarea'
    ? `<textarea id="${inputId}" name="${name}" rows="2"${attributes}>${esc(value)}</textarea>`
    : type === 'select' ? `<select id="${inputId}" name="${name}"${attributes}>${config.options.map(([key, title]) =>
      `<option value="${esc(key)}"${attr('selected', String(key) === String(value))}>${esc(title)}</option>`).join('')}</select>`
      : `<input id="${inputId}" name="${name}" type="${type}" value="${esc(value)}"${attributes}>`;
  return `<div class="field" data-field="${name}"><label for="${inputId}">${esc(label)}</label>${input}${extra}</div>`;
}

function openEditor(title, record, fields, submit, options = {}) {
  editor.innerHTML = `<div class="editor-header"><h2 id="editor-title">${esc(title)}</h2>
    <button type="button" aria-label="Close editor" data-action="close">Close</button></div>
    ${options.details ?? ''}<form id="editor-form"><div class="form-fields">${fields.map((config) => fieldHTML(config, record[config.name])).join('')}</div>
    <p class="error gap" id="form-error" role="alert"></p>
    <div class="form-actions"><button class="primary">${esc(options.save ?? 'Save')}</button>${options.actions ?? ''}</div></form>`;
  const form = editor.querySelector('form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector('.primary');
    if (submitButton.disabled) return;
    const formData = new FormData(form);
    const values = {};
    for (const config of fields) {
      const { type, name } = config;
      const input = formData.get(name) ?? '';
      const raw = type === 'password' ? input : input.trim();
      values[name] = type === 'checkbox' ? formData.has(name) : type === 'number' ? (raw === '' ? '' : Number(raw))
        : type === 'checks' ? formData.getAll(name).map(Number) : raw;
      if (config.required && !raw && type !== 'number') {
        form.querySelector('#form-error').textContent = config.label + ' is required.';
        return;
      }
    }
    try {
      submitButton.disabled = true;
      await submit(values);
      if (form.isConnected && dialog.open) dialog.close();
    } catch (error) {
      form.querySelector('#form-error').textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  };
  if (options.onchange) {
    form.onchange = () => options.onchange(form);
    form.onchange();
  }
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function saveRecord(group, recordId, fields) {
  commit((data) => { data[group][recordId] = { ...(data[group][recordId] ?? {}), id: recordId, ...fields }; });
}

function editRecord(group, recordId, title, fields, defaults = {}, validate, options = {}) {
  const key = recordId || id();
  const record = state[group][key] ?? defaults;
  openEditor(title, record, fields, (values) => {
    validate?.(values, record);
    saveRecord(group, key, values);
  }, options);
}

function editSingleton(key, title, fields) {
  openEditor(title, state[key], fields, (values) => commit((data) => { data[key] = { ...data[key], ...values }; }));
}

function formRowVisibility(form, name, shown) {
  const row = form.querySelector('[data-field="' + name + '"]');
  if (row) row.hidden = !shown;
}

function rowById(key) {
  if (state.occurrences[key]) return state.occurrences[key];
  const date = key.slice(-10);
  return isDate(date) ? occurrencesBetween(state, date, date).find((row) => row.id === key) : null;
}

function occurrenceEditor(key) {
  const row = rowById(key);
  if (!row) throw Error('This occurrence is unavailable.');
  const template = state.tactics[row.tacticId];
  const future = list(state.goals).filter((goal) => state.cycles[goal.cycleId]?.start > state.cycles[row.cycleId].end);
  const final = ['rescheduled', 'carry'].includes(row.status);
  const audit = row.audit?.length ? '<details><summary>Change history</summary><ul>' + row.audit.map((item) =>
    '<li>' + esc([new Date(item.at).toLocaleString(), STATUSES[item.type] ?? item.type, item.reason].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>' : '';
  const details = `<div class="stack"><p><strong>${esc(row.title)}</strong></p><p class="minutes">${esc(fmt(row.date, true) + ' · ' + trace(row))}</p>
    ${row.criteria ? '<p><strong>Completion</strong> · ' + esc(row.criteria) + '</p>' : ''}
    ${row.external ? '<p><strong>External outcome</strong> · ' + esc(row.external) + '</p>' : ''}
    ${row.toDate ? '<p>' + esc(STATUSES[row.status] + ' to ' + fmt(row.toDate, true)) + '</p>' : ''}
    ${row.retainMiss ? '<p class="flag">The original date remains in the score.</p>' : ''}
    ${template?.dependencyId ? '<p><strong>Depends on</strong> · ' + esc(state.tactics[template.dependencyId]?.title) + '</p>' : ''}
    ${audit}</div>`;
  const options = final ? [[row.status, STATUSES[row.status]]] : simpleOptions(STATUSES).filter(([value]) =>
    (value !== 'carry' || future.length) && (!['carry', 'rescheduled'].includes(value) || row.status !== 'done'));
  const fields = [
    choice('status', 'Status', options), field('owner', 'Owner'), choice('priority', 'Priority', simpleOptions(PRIORITIES)),
    minutesField('minutes', 'Estimated minutes'), minutesField('actual', 'Actual minutes'), field('next', 'Next action'),
    textarea('blocker', 'Blocker'),
    textarea('criteria', 'Personal completion criteria'), notesField, textarea('outcomeNotes', 'External outcome or update'),
    choice('externalStatus', 'External outcome status', [['', 'Unspecified'], ['waiting', 'Waiting'], ['received', 'Received'], ['closed', 'Closed']]),
    field('externalOwner', 'External owner'), field('reason', 'Reason for changing the commitment'), dateField('followUp', 'Follow-up date'),
    checkbox('followedUp', 'Follow-up completed'), dateField('destination', 'New date'),
    choice('newGoal', 'Goal in the later cycle', fromList(future)),
  ];
  openEditor('Tactic details', row, fields, (values) => {
    const { destination, newGoal, ...changes } = values;
    commit((data) => {
      const live = rowById(key);
      if (!live || taskVersion(live) !== taskVersion(row)) throw Error('This occurrence changed. Reopen its details.');
      if (changes.status === 'done' && row.date >= currentDate && isProtectedDay(data, row.date)) throw Error('Choose an available date for this commitment.');
      if (changes.status === 'rescheduled' && !final) {
        if (destination && isProtectedDay(data, destination)) throw Error('Choose a date that is not protected.');
        reschedule(data, row, destination, changes.reason, currentDate);
      } else if (changes.status === 'carry' && !final) {
        if (destination && isProtectedDay(data, destination)) throw Error('Choose a date that is not protected.');
        carryForward(data, row, newGoal, destination, changes.reason, currentDate);
      } else {
        if (changes.status === 'blocked' && !changes.blocker) throw Error('Enter a blocker.');
        changes.retainMiss = changes.status === row.status ? Boolean(row.retainMiss)
          : ['delegated', 'deferred'].includes(changes.status) && row.date < currentDate;
        updateOccurrence(data, row, changes, currentDate);
      }
    });
  }, { details, onchange(form) {
    const value = form.elements.status.value;
    formRowVisibility(form, 'destination', !final && ['rescheduled', 'carry'].includes(value));
    formRowVisibility(form, 'newGoal', !final && value === 'carry');
    const hasFollowUp = value === 'delegated' || Boolean(row.external);
    for (const name of ['followUp', 'outcomeNotes', 'externalStatus', 'externalOwner']) formRowVisibility(form, name, hasFollowUp);
    formRowVisibility(form, 'reason', !['pending', 'done'].includes(value));
    formRowVisibility(form, 'blocker', value === 'blocked');
    const follow = form.elements.followedUp.closest('label');
    if (follow) follow.hidden = !hasFollowUp;
  }, actions: template ? lineButton('Edit recurring plan', 'tactic', template.id) : '' });
}

function cycleEditor(key) {
  const start = futureCycles().at(-1)?.end ?? currentDate;
  editRecord('cycles', key, key ? 'Edit cycle' : 'New cycle', [
    requiredTitle, choice('kind', 'Cycle length', [['standard', 'Standard · 12 weeks'], ['sprint', 'Custom sprint']]),
    dateField('start', 'Start date', { required: true }), dateField('end', 'End date', { required: true }), notesField,
  ], { kind: 'standard', start: addDays(start, 1), end: addDays(start, 84) }, (values, original) => {
    if (original.id && list(state.occurrences).some((row) => row.cycleId === original.id)
        && (values.start !== original.start || values.end < original.end)) {
      throw Error('The start and elapsed dates of a cycle with scheduled history must be retained. To move a tactic, reschedule its occurrence.');
    }
  }, { onchange(form) {
    const startInput = form.elements.start;
    const handle = (event) => {
      if (event?.target === startInput && isDate(startInput.value) && form.elements.kind.value === 'standard') form.elements.end.value = addDays(startInput.value, 83);
    };
    if (!form.dataset.bound) { form.dataset.bound = 'true'; startInput.addEventListener('change', handle); }
  } });
}

function goalEditor(key, cycleId) {
  const existing = state.goals[key];
  const cycles = existing ? [state.cycles[existing.cycleId]] : list(state.cycles);
  editRecord('goals', key, key ? 'Edit cycle goal' : 'New cycle goal', [
    requiredTitle, choice('cycleId', 'Cycle', selectRecords(cycles), true),
    choice('objectiveId', 'Annual objective', fromList(list(state.objectives).sort((a, b) => a.order - b.order))),
    textarea('notes', 'Outcome'), textarea('targets', 'Editable targets and measures'),
  ], { cycleId });
}

function projectEditor(key, goalId) {
  const existing = state.projects[key];
  const ownCycle = state.goals[existing?.goalId ?? goalId]?.cycleId;
  const goals = existing ? [state.goals[existing.goalId]] : cycleGoals(state, ownCycle);
  editRecord('projects', key, key ? 'Edit project' : 'New project', [
    requiredTitle, choice('goalId', 'Cycle goal', selectRecords(goals), true), field('next', 'Specific next action'),
    textarea('criteria', 'Completion criteria'), field('link', 'External document or app link', 'url'),
    textarea('dependencies', 'Dependencies'), choice('status', 'Status', [['active', 'Active'], ['delegated', 'Delegated'], ['deferred', 'Deferred'], ['done', 'Completed']]),
    notesField,
  ], { goalId, status: 'active' }, (values) => {
    if (values.link && !safeURL(values.link)) throw Error('Use an HTTP or HTTPS link.');
  });
}

function tacticEditor(key, { goalId = '', projectId = '', inboxId = '' } = {}) {
  const old = state.tactics[key];
  if (old) goalId = old.goalId;
  if (projectId) goalId = state.projects[projectId].goalId;
  const goal = state.goals[goalId];
  const cycle = state.cycles[goal?.cycleId] ?? cycleFor(state, selectedDate);
  if (!cycle) throw Error('Select an active execution date before planning this captured task.');
  const availableGoals = old ? [goal] : cycleGoals(state, cycle.id);
  if (!availableGoals.length) throw Error('Add a cycle goal first.');
  const firstDate = [cycle.start, currentDate, selectedDate < cycle.end ? selectedDate : cycle.start].sort().at(-1);
  const keyToSave = key || id();
  const fields = [
    requiredTitle, choice('goalId', 'Cycle goal', selectRecords(availableGoals), true),
    choice('projectId', 'Project', fromList(list(state.projects).filter((item) => availableGoals.some((goal) => goal.id === item.goalId)))),
    choice('measure', 'Measure', [['lead', 'Lead measure · scored action'], ['lag', 'Lag measure · unscored outcome']]),
    choice('frequency', 'Cadence', simpleOptions(FREQ)), dateField('date', 'Due date', { min: cycle.start, max: cycle.end }),
    textarea('customDates', 'Custom dates (YYYY-MM-DD, separated by spaces or commas)'),
    checkChoice('days', 'Scheduled weekdays', DAY_NAMES.map((name, index) => [index + 1, name])),
    choice('ordinal', 'Monthly occurrence', [[1, 'First'], [2, 'Second'], [3, 'Third'], [4, 'Fourth'], [-1, 'Last']]),
    choice('priority', 'Priority', simpleOptions(PRIORITIES)), minutesField('minutes', 'Estimated minutes per occurrence'),
    field('owner', 'Owner'), field('next', 'Specific next action'), textarea('criteria', 'Personal completion criteria'),
    field('external', 'External outcome tracked separately'), checkbox('provisional', 'Provisional until agreed'),
    choice('dependencyId', 'Dependency', fromList(list(state.tactics).filter((item) => item.id !== key && !isTask(item)))),
    field('link', 'External document or app link', 'url'), notesField,
    checkbox('retire', 'Stop future occurrences after this week'),
  ];
  const day = selectedDate;
  const captured = dayOf(day).inbox?.[inboxId];
  const existing = old ? { ...old, customDates: old.dates?.join(', '), retire: Boolean(old.stop) } : {
    title: captured?.title ?? '', goalId: goalId || availableGoals[0].id, projectId, date: firstDate <= cycle.end ? firstDate : cycle.end,
    measure: 'lead', frequency: 'once', priority: 'should', minutes: 30, owner: 'Me', days: [], ordinal: 1,
  };
  openEditor(key ? 'Edit tactic' : 'New tactic', existing, fields, (values) => {
    const { customDates, retire, ...data } = values;
    const fixedDate = data.frequency === 'once';
    const dateList = data.frequency === 'custom';
    data.dates = dateList ? [...new Set(customDates.split(/[\s,]+/).filter(Boolean))].sort() : [];
    data.ordinal = Number(data.ordinal);
    if (data.measure === 'lead') {
      for (const date of fixedDate ? [data.date] : data.dates) {
        if (!isDate(date) || !inRange(date, cycle.start, cycle.end)) throw Error('Use valid dates within the selected cycle.');
      }
      if (dateList && !data.dates.length) throw Error('Enter at least one date.');
      if (['weekly', 'monthly', 'biweekly'].includes(data.frequency) && !data.days.length) throw Error('Choose at least one weekday.');
    }
    if (data.link && !safeURL(data.link)) throw Error('Use an HTTP or HTTPS link.');
    if (data.projectId && state.projects[data.projectId]?.goalId !== data.goalId) throw Error('Choose a project belonging to this goal.');
    let dependency = data.dependencyId;
    const seen = new Set([keyToSave]);
    while (dependency) {
      if (seen.has(dependency)) throw Error('Remove the circular dependency.');
      seen.add(dependency);
      dependency = state.tactics[dependency]?.dependencyId;
    }
    const schedulingFields = ['date', 'dates', 'days', 'frequency', 'ordinal', 'measure'];
    const changedSchedule = old && schedulingFields.some((name) => !equal(data[name] ?? '', old[name] ?? (name === 'dates' ? [] : name === 'ordinal' ? 1 : '')));
    const nextWeek = addDays(weekStart(currentDate), 7);
    const hasHistory = old && list(state.occurrences).some((row) => row.tacticId === key);
    if (data.measure === 'lead' && !old && fixedDate && data.date < currentDate) throw Error('Use today or a future date for a new commitment.');
    if (hasHistory && changedSchedule && fixedDate && data.date < nextWeek && data.date !== old.date) {
      throw Error('Use the occurrence’s Reschedule action to change a one-time date in the current week.');
    }
    if (hasHistory && fixedDate && old.frequency === 'once' && data.date !== old.date) {
      throw Error('Reschedule the original one-time occurrence from its details so the old and new dates stay linked.');
    }
    data.effective = hasHistory ? (changedSchedule || (old.stop && !retire) ? nextWeek : old.effective)
      : old?.effective ?? (currentDate < cycle.start ? cycle.start : currentDate);
    data.stop = retire ? old?.stop || nextWeek : '';
    data.planVersion = id();
    commit((next) => {
      next.tactics[keyToSave] = { ...old, ...data, id: keyToSave };
      if (captured) next.days[day].inbox[inboxId] = { ...captured, done: true, tacticId: keyToSave };
    });
  }, { details: old ? '<p class="muted gap">Scheduled occurrences keep their saved details. Edit an individual occurrence from Today or Week to update that commitment.</p>' : '',
    onchange(form) {
      const frequency = form.elements.frequency.value;
      const lead = form.elements.measure.value === 'lead';
      for (const [name, shown] of [['frequency', lead], ['date', lead && frequency === 'once'], ['customDates', lead && frequency === 'custom'],
        ['ordinal', lead && frequency === 'monthly']]) formRowVisibility(form, name, shown);
      form.elements.days[0].closest('fieldset').hidden = !lead || !['weekly', 'biweekly', 'monthly'].includes(frequency);
    },
  });
}

function sessionEditor(key, tacticId) {
  const record = state.sessions[key];
  const tactic = state.tactics[record?.tacticId ?? tacticId];
  const cycle = state.cycles[state.goals[tactic.goalId].cycleId];
  const defaults = { tacticId, minutes: 30, date: '' };
  const keyToSave = key || id();
  openEditor(key ? 'Edit work session' : 'New work session', record ?? defaults, [
    requiredTitle, dateField('date', 'Scheduled date', { min: cycle.start, max: cycle.end }),
    minutesField('minutes', 'Estimated minutes'), minutesField('actual', 'Actual minutes'), field('next', 'Specific next action'),
    textarea('criteria', 'Completion criteria'), notesField, field('link', 'External document or app link', 'url'), checkbox('done', 'Completed'),
  ], (values) => {
    if (values.date && values.date >= currentDate && isProtectedDay(state, values.date)) throw Error('Choose a date that is not protected.');
    if (values.link && !safeURL(values.link)) throw Error('Use an HTTP or HTTPS link.');
    saveRecord('sessions', keyToSave, { ...values, tacticId: tactic.id, updatedAt: new Date().toISOString() });
  }, { details: '<p class="muted">' + esc(tactic.title) + '</p>' + externalLink(record?.link, 'Open related document') });
}

function blockEditor(key) {
  const record = state.schedules[key];
  editRecord('schedules', key, key ? 'Edit time block' : 'New time block', [
    requiredTitle, choice('scenario', 'Applies to', [['both', 'Both scenarios'], ['A', 'Scenario A'], ['B', 'Scenario B']]),
    choice('cadence', 'Repeats', [['weekly', 'Weekly'], ['biweekly', 'Every other week'], ['once', 'One-time date']]),
    choice('day', 'Weekday', DAY_NAMES.map((name, index) => [index + 1, name])),
    dateField('anchor', 'First eligible date'), dateField('date', 'One-time date'),
    field('startTime', 'Start (24-hour time)', 'text', { required: true, placeholder: '09:00' }),
    field('endTime', 'End (24-hour time, 24:00 for midnight)', 'text', { required: true, placeholder: '17:00' }),
    checkbox('protected', 'Protected time'), checkbox('provisional', 'Provisional'), checkbox('disabled', 'Disable this block'),
  ], { scenario: 'both', cadence: record?.date ? 'once' : 'weekly', day: 1, startTime: '09:00', endTime: '10:00' }, (values) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.startTime)
        || !/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(values.endTime) || values.startTime >= values.endTime) {
      throw Error('Use a valid time range, for example 09:00 to 10:00.');
    }
    values.day = Number(values.day);
    if (values.cadence === 'once') {
      if (!isDate(values.date)) throw Error('Choose a date for this time block.');
      values.anchor = '';
    } else {
      values.date = '';
      if (values.cadence === 'biweekly' && !isDate(values.anchor)) throw Error('Choose the first date for an every-other-week block.');
    }
  }, { onchange(form) {
    const repeat = form.elements.cadence.value !== 'once';
    formRowVisibility(form, 'day', repeat);
    formRowVisibility(form, 'anchor', repeat);
    formRowVisibility(form, 'date', !repeat);
  } });
}

function scenarioEditor() {
  const initiative = state.settings.fundingInitiative ?? 'the initiative';
  const practice = state.settings.practiceName ?? 'the practice';
  openEditor('Schedule scenario', state.settings, [
    choice('activeScenario', 'Active scenario', [['A', 'A · Funding pending'], ['B', 'B · Funding secured']]),
    checkbox('fundingApproved', 'I confirm ' + initiative + ' is funded and explicitly approve the transition.'),
    checkbox('practiceCapacityConfirmed', 'I confirm ' + practice + ' can financially support the transition.'),
  ], (values) => {
    if (values.activeScenario === 'B' && (!values.fundingApproved || !values.practiceCapacityConfirmed)) {
      throw Error('Confirm both conditions before activating Scenario B.');
    }
    if (values.activeScenario === 'A') {
      values.fundingApproved = false;
      values.practiceCapacityConfirmed = false;
    }
    commit((data) => { data.settings = { ...data.settings, ...values }; });
  });
}

function editDaily(type) {
  const date = selectedDate;
  const day = dayOf(date);
  const isPriorities = type === 'priorities';
  const priorities = day.priorities ?? [];
  const defaults = isPriorities ? Object.fromEntries([1, 2, 3].map((n, i) => ['priority' + n, priorities[i] ?? ''])) : day;
  const fields = isPriorities ? [1, 2, 3].map((n) => field('priority' + n, 'Priority ' + n, 'text', { maxlength: 180 })) : [textarea('reflection', 'Reflection')];
  openEditor(isPriorities ? 'Today’s priorities' : 'Short reflection', defaults, fields, (values) => commit((data) => {
    const row = dayOf(date, data);
    data.days[date] = { ...row, ...(isPriorities ? { priorities: [values.priority1, values.priority2, values.priority3] } : values) };
  }));
}

function cycleReviewEditor(key) {
  const cycle = state.cycles[key];
  const rows = occurrencesBetween(state, cycle.start, cycle.end).filter((row) => row.cycleId === key && row.date <= currentDate);
  const stats = score(rows);
  editRecord('cycleReviews', key, 'Cycle review', [
    textarea('outcome', 'What outcomes changed, and what evidence shows it?'), textarea('learned', 'What did I learn?'),
    textarea('unfinished', 'What will I carry forward, delegate or defer?'), textarea('next', 'What should change next cycle?'),
  ], {}, null, { details: '<p class="muted gap">' + esc(cycle.title + ' · ' + stats.completed + '/' + stats.scheduled + ' completed to date') + '</p>' });
}

function metricEditor(key, tacticId = '') {
  const tactics = list(state.tactics).filter((tactic) => tactic.measure === 'lag' || tactic.id === tacticId);
  const tactic = state.tactics[tacticId];
  editRecord('metrics', key, key ? 'Edit measurement' : 'Record a measurement', [
    requiredTitle, dateField('date', 'Measurement date', { required: true }),
    field('value', 'Measured value', 'text', { required: true }), field('unit', 'Units'),
    choice('tacticId', 'Related measure', fromList(tactics)), choice('goalId', 'Related goal', fromList(list(state.goals))), notesField,
  ], { date: currentDate, tacticId, goalId: tactic?.goalId ?? '', title: tactic?.title ?? '' });
}

function downloadable(name, body, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function backup() {
  return { format: 'execution-tracker-backup', exportedAt: new Date().toISOString(), state, ...(user ? { profile: { email: user.email, displayName: user.user_metadata?.display_name ?? '' } } : {}), weeklyScores: allScores(state, currentDate), legacyScores: legacyRows() };
}

function safeCSV(value) {
  const text = String(value ?? '');
  return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
}

function exportCycle(key) {
  const cycle = state.cycles[key];
  const goals = cycleGoals(state, key);
  const goalIds = new Set(goals.map((goal) => goal.id));
  const tactics = list(state.tactics).filter((tactic) => goalIds.has(tactic.goalId));
  const tacticIds = new Set(tactics.map((tactic) => tactic.id));
  downloadable('execution-cycle-' + cycle.start + '.json', JSON.stringify({
    format: 'execution-tracker-cycle', cycle, goals, tactics,
    projects: list(state.projects).filter((project) => goalIds.has(project.goalId)),
    sessions: list(state.sessions).filter((session) => tacticIds.has(session.tacticId)),
    occurrences: occurrencesBetween(state, cycle.start, cycle.end).filter((row) => row.cycleId === key),
    weeklyScores: allScores(state, currentDate).filter((item) => item.cycleId === key),
    weeklyReviews: list(state.weeklyReviews).filter((review) => review.id <= cycle.end && addDays(review.id, 6) >= cycle.start),
    cycleReview: state.cycleReviews[key] ?? null,
  }, null, 2));
}

async function importBackup(file) {
  if (file.size > 16 * 1024 * 1024) throw Error('The selected file is too large.');
  const parsed = JSON.parse(await file.text());
  if (parsed?.format === 'execution-tracker-legacy' || LEGACY_KEYS.some((key) => Object.hasOwn(parsed ?? {}, key))) {
    if (cloudMode) {
      const archive = await legacyArchive(parsed.raw ?? parsed);
      if (!archive) throw Error('The archive has no records.');
      previewImport(createState({ legacy: { [archive.id]: archive } }));
      return 'Review the import before applying it.';
    }
    if (!await archiveLegacy(parsed.raw ?? parsed)) throw Error('This legacy snapshot was already imported or contains no records.');
    return 'Legacy archive imported.';
  }
  const isServerSnapshot = Number.isSafeInteger(parsed?.revision) && parsed.revision >= 0 && parsed.state;
  const isPlan = !parsed?.schema && parsed?.northStar && parsed?.annual && parsed?.cycles && parsed?.tactics;
  if (!isPlan && !isServerSnapshot && parsed?.format !== 'execution-tracker-backup') {
    throw Error('Select the private plan, a full tracker backup, or a legacy JSON archive.');
  }
  if (isPlan && !cloudMode && list(state.cycles).length) throw Error('A plan is already loaded. Existing records were preserved.');
  const incoming = validateState(isPlan ? createState(parsed) : parsed.state);
  if (cloudMode) {
    previewImport(incoming);
    return 'Review the import before applying it.';
  }
  commit((data) => {
    for (const group of MAPS) {
      for (const [key, value] of Object.entries(incoming[group])) {
        if (Object.hasOwn(data[group], key) && !equal(data[group][key], value)) {
          throw Error('The backup overlaps with different live records. Use the documented server restore process for a full restore.');
        }
        data[group][key] ??= value;
      }
    }
    for (const key of ['northStar', 'annual', 'settings']) {
      if (equal(incoming[key], data[key])) continue;
      const emptyPlan = key === 'settings'
        ? !list(state.cycles).length && equal(data.settings, createState().settings)
        : !Object.values(data[key]).some(Boolean);
      if (emptyPlan) data[key] = incoming[key];
      else throw Error('The backup has different plan or schedule settings. Use the documented server restore process.');
    }
  });
  return isPlan ? 'Private plan imported.' : 'Backup imported.';
}

function previewImport(incoming) {
  const initial = mergeImport(state, incoming);
  openEditor('Import into this account', { choice: '' }, initial.conflicts.length ? [
    choice('choice', 'When the same record differs', [['', 'Choose a copy'], ['cloud', 'Keep the cloud record'], ['import', 'Use the imported record']], true),
  ] : [], (values) => {
    const latest = mergeImport(state, incoming);
    if (latest.conflicts.some((label) => !initial.conflicts.includes(label))) {
      throw Error('The cloud copy changed. Reopen the import to review the overlap.');
    }
    const { state: merged } = mergeImport(state, incoming, values.choice ?? 'cloud');
    commit((data) => { Object.assign(data, merged); });
    void verifyImport(state);
  }, { details: '<p class="muted">' + esc(user.email) + ' · ' + initial.conflicts.length
    + ' overlapping records with different contents. Backups and the original browser records remain available.</p>'
    + lineButton('Export current workspace', 'export') });
}

async function verifyImport(expected) {
  try {
    await sync.sync();
    if (sync.pending() && !sync.conflict()) await sync.sync();
    const saved = await cloudTransport();
    if (equal(expected, saved.state)) {
      notice.innerHTML = '<p class="notice" role="status">Import verified against your cloud workspace.</p>';
    } else {
      notice.innerHTML = '<p class="notice" role="status">Cloud verification is pending. Use Sync now and check the imported records or retry the same backup.</p>';
    }
  } catch (error) {
    displayError(error);
  }
}

function migrateBrowser() {
  let encrypted;
  try { encrypted = vaultExists(); }
  catch (error) { displayError(error); return; }
  openEditor('Back up this browser', {}, encrypted ? [
    field('passphrase', 'Existing vault passphrase', 'password', { required: true, autocomplete: 'off' }),
  ] : [], async ({ passphrase }) => {
    const incoming = await readExistingVault(passphrase) ?? createState();
    const archive = await legacyArchive(browserLegacy());
    if (archive && !incoming.legacy[archive.id]) incoming.legacy[archive.id] = archive;
    if (equal(incoming, createState())) throw Error('No guest records were found in this browser.');
    downloadable('execution-tracker-migration-' + currentDate + '.json', JSON.stringify({
      format: 'execution-tracker-backup', exportedAt: new Date().toISOString(), state: incoming,
      weeklyScores: allScores(incoming, currentDate),
    }, null, 2));
    notice.innerHTML = '<p class="notice">Save the downloaded backup in a private location, then use Import backup on the Records tab.</p>';
  }, { details: '<p class="muted">This downloads a readable backup of the guest records. The vault and checklist remain on this device.</p>' });
}

function example() {
  const start = currentDate;
  openEditor('Add a fictional example', {}, [], () => {
    if (list(state.cycles).length) throw Error('An example requires a workspace without cycles.');
    const cycleId = id();
    const objectiveId = id();
    const goalId = id();
    const tacticId = id();
    commit((data) => {
      if (!data.northStar.text) data.northStar = { year: Number(start.slice(0, 4)) + 3, text: 'Run welcoming neighborhood repair workshops.' };
      data.objectives[objectiveId] = { id: objectiveId, title: 'Start a community repair club', order: 1 };
      data.cycles[cycleId] = { id: cycleId, title: 'Pilot a repair workshop', start, end: addDays(start, 83), kind: 'standard' };
      data.goals[goalId] = { id: goalId, cycleId, objectiveId, title: 'Host two workshop sessions', targets: 'Lag measure: two sessions held.' };
      data.tactics[tacticId] = { id: tacticId, goalId, title: 'Contact two potential volunteers', measure: 'lead', frequency: 'weekly',
        days: [weekDays(start).indexOf(start) + 1], effective: start, minutes: 25, priority: 'must' };
    });
  }, { details: '<p class="muted">Add an editable 12-week cycle, objective, goal and weekly tactic based on a fictional repair club.</p>' });
}

async function signOut() {
  await sync.sync();
  if (sync.pending()) throw Error('Finish syncing or resolve conflicts before signing out. Browser drafts can be exported in Records.');
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

const actions = {
  migrate: migrateBrowser,
  example,
  target() {
    openEditor('Weekly execution target', { target: state.settings.target ?? TARGET }, [
      field('target', 'Target percentage', 'number', { min: 1, max: 100, required: true }),
    ], ({ target }) => commit((data) => { data.settings.target = target; }));
  },
  account() {
    openEditor('Your account', { displayName: user.user_metadata?.display_name ?? '' }, [field('displayName', 'Display name')], async ({ displayName }) => {
      const result = await client.auth.updateUser({ data: { display_name: displayName } });
      if (result.error) throw result.error;
      user = result.data.user;
    }, { details: '<p>' + esc(user.email) + '</p><div class="flex gap">'
      + lineButton('Connected apps', 'oauth-grants') + lineButton('Sign out of this device', 'sign-out')
      + lineButton('Delete account…', 'delete-account') + '</div>' });
  },
  'oauth-grants'() {
    void client.auth.oauth.listGrants().then(({ data, error }) => {
      if (error) throw error;
      const grants = data ?? [];
      openEditor('Connected apps', {}, [], () => {}, { save: 'Done', details: grants.length
        ? grants.map((grant) => '<div class="row"><strong>' + esc(grant.client.name || 'Connected app') + '</strong>'
          + lineButton('Revoke access', 'oauth-revoke', grant.client.id) + '</div>').join('')
        : empty('No connected apps.') });
    }).catch(displayError);
  },
  'oauth-revoke'(key) {
    openEditor('Revoke connected app access', {}, [], async () => {
      const { error } = await client.auth.oauth.revokeGrant({ clientId: key });
      if (error) throw error;
      notice.innerHTML = '<p class="notice" role="status">App access was revoked.</p>';
    }, { details: '<p>The app will have to request read access again.</p>', save: 'Confirm revocation' });
  },
  'sign-out'() { void signOut().catch(displayError); },
  'delete-account'() {
    dialog.close();
    openEditor('Permanently delete account', {}, [
      field('password', 'Current password', 'password', { required: true, autocomplete: 'current-password' }),
      checkbox('confirmation', 'Delete my cloud workspace and account permanently'),
    ], async ({ password, confirmation }) => {
      if (!confirmation) throw Error('Confirm that you want to delete your account and cloud workspace.');
      const result = await client.functions.invoke('delete-tracker-account', { body: { password } });
      if (result.error) {
        const problem = await result.error.context?.json?.().catch(() => null);
        throw Error(problem?.message ?? result.error.message);
      }
      sync.stop({ eraseDrafts: true });
      // Deletion revokes the account, so clear the local session even if server logout fails.
      await client.auth.signOut({ scope: 'local' });
      localStorage.removeItem('execution-tracker-auth-' + document.body.dataset.cloudUrl);
      location.replace('./');
    }, { details: '<p class="muted">Export a backup first if you want to keep your records.</p>' + (state ? lineButton('Export full backup', 'export') : '') });
  },
  retry() { void sync.sync(); },
  close() { dialog.close(); },
  'date-shift'(key) { selectedDate = addDays(selectedDate, Number(key)); render(); },
  'date-today'() { refreshDate(); selectedDate = currentDate; render(); },
  'open-week'(key) { selectedDate = key; location.hash = 'week'; setTab(); window.scrollTo(0, 0); },
  'open-cycle'(key) { projectCycleId = key; location.hash = 'projects'; setTab(); window.scrollTo(0, 0); },
  'open-project'(key) {
    actions['open-cycle'](state.goals[state.projects[key].goalId].cycleId);
    requestAnimationFrame(() => {
      const target = document.getElementById('project-' + key);
      if (target) {
        target.open = true;
        target.scrollIntoView({ block: 'center' });
      }
    });
  },
  priorities() { editDaily('priorities'); },
  reflection() { editDaily('reflection'); },
  occurrence: occurrenceEditor,
  cycle: cycleEditor,
  goal: goalEditor,
  'new-goal'(key) { goalEditor('', key); },
  project: projectEditor,
  'new-project'(key) { projectEditor('', key); },
  tactic: tacticEditor,
  'new-tactic'(key) { tacticEditor('', { goalId: key }); },
  'new-milestone'(key) { taskEditor('', key); },
  'project-tactic'(key) { tacticEditor('', { projectId: key }); },
  task: taskEditor,
  'task-complete': completeTask,
  'task-export'() { downloadable('execution-tracker-tasks-' + currentDate + '.json', JSON.stringify(taskExport(state, currentDate), null, 2)); },
  'task-import'() { document.querySelector('#task-import-file').click(); },
  promote(key) {
    const existing = dayOf(selectedDate).inbox?.[key]?.tacticId;
    if (existing) tacticEditor(existing);
    else tacticEditor('', { inboxId: key });
  },
  session: sessionEditor,
  'new-session'(key) { sessionEditor('', key); },
  metric: metricEditor,
  'new-metric'(key) { metricEditor('', key); },
  block: blockEditor,
  scenario: scenarioEditor,
  'cycle-review': cycleReviewEditor,
  'weekly-review'(key) {
    editRecord('weeklyReviews', key, 'Weekly review · ' + fmt(key, true), QUESTIONS.map(([name, prompt]) => textarea(name, prompt)));
  },
  'north-star'() { editSingleton('northStar', 'North Star', [field('year', 'Horizon year', 'number', { min: 1900, max: 9999 }), textarea('text', 'Long-term vision')]); },
  annual() { editSingleton('annual', 'Annual plan', [field('year', 'Plan year', 'number', { min: 1900, max: 9999 }), textarea('theme', 'Annual theme')]); },
  objective(key) {
    editRecord('objectives', key, 'Annual objective', [requiredTitle, textarea('notes', 'Objective description'),
      field('order', 'Priority order', 'number', { min: 1, required: true })], { order: list(state.objectives).length + 1 });
  },
  commitment(key) {
    editRecord('commitments', key, 'Supporting commitment', [requiredTitle, notesField,
      choice('status', 'Status', [['active', 'Active'], ['provisional', 'Provisional'], ['done', 'Completed'], ['deferred', 'Deferred']])], { status: 'provisional' });
  },
  initiative(key) {
    editRecord('initiatives', key, 'Supporting initiative', [requiredTitle, notesField, dateField('date', 'Decision deadline'),
      choice('status', 'Status', [['active', 'Active'], ['deferred', 'Deferred'], ['done', 'Completed']])], { status: 'active' });
  },
  constraint(key) { editRecord('constraints', key, 'Financial constraint', [requiredTitle, notesField]); },
  habit(key) { editRecord('habits', key, 'Daily habit', [requiredTitle, notesField, checkbox('retired', 'Retire habit')]); },
  export() { downloadable('execution-tracker-backup-' + currentDate + '.json', JSON.stringify(backup(), null, 2)); },
  'export-cycle': exportCycle,
  'export-drafts'() { downloadable('execution-tracker-browser-drafts-' + currentDate + '.json', JSON.stringify(sync.backups(), null, 2)); },
  'score-csv'() {
    const header = ['Cycle', 'Week', 'Week starts', 'Week ends', 'Completed', 'Scheduled', 'Excluded', 'Execution %', 'Target %'];
    const rows = allScores(state, currentDate).map((line) => [line.cycle, line.week, line.start, line.end, line.completed, line.scheduled, line.excluded, line.percent, line.target]);
    downloadable('execution-weekly-scores.csv', [header, ...rows].map((row) => row.map(safeCSV).join(',')).join('\r\n'), 'text/csv');
  },
  import() { document.querySelector('#import-file').click(); },
  conflict() {
    const problem = sync.conflict();
    if (!problem) return;
    openEditor('Resolve sync conflict', { source: '' }, [
      choice('source', problem.wholeCopy ? 'Keep this entire workspace' : 'Use this copy for the conflicting records', [['', 'Choose a copy'], ['server', browserOnly ? 'Latest saved browser copy' : 'Latest server copy'], ['local', 'This browser’s copy']], true),
    ], ({ source }) => {
      sync.resolve(source === 'local');
    }, { details: '<p class="muted gap">' + esc(problem.wholeCopy ? 'The combined plan breaks scheduling or record links. Export a backup and choose a complete workspace copy.'
      : problem.labels.length + ' conflicting records. Edits to other records are kept from both copies.') + '</p>' });
  },
};

function displayError(error) {
  if (dialog.open) editor.querySelector('#form-error').textContent = error.message;
  else {
    notice.innerHTML = '<p class="notice flag" role="alert">' + esc(error.message) + '</p>';
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  const action = button?.dataset.action;
  if (!action || !Object.hasOwn(actions, action)) return;
  try { actions[action](button.dataset.key ?? ''); } catch (error) { displayError(error); }
});

document.querySelector('#import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try { notice.innerHTML = '<p class="notice" role="status">' + esc(await importBackup(file)) + '</p>'; }
  catch (error) { displayError(error); }
});

document.querySelector('#task-import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try { await previewTaskFile(file); } catch (error) { displayError(error); }
});

main.addEventListener('submit', (event) => {
  if (event.target.id !== 'capture-form') return;
  event.preventDefault();
  const value = new FormData(event.target).get('capture').trim();
  if (!value) return;
  try {
    const key = id();
    commit((data) => {
      const day = dayOf(selectedDate, data);
      data.days[selectedDate] = { ...day, inbox: { ...day.inbox, [key]: { id: key, title: value, done: false } } };
    });
    main.querySelector('#capture')?.focus();
  } catch (error) { displayError(error); }
});

main.addEventListener('change', (event) => {
  const target = event.target;
  if (target.id === 'view-date' && isDate(target.value)) { selectedDate = target.value; render(); return; }
  if (target.id === 'project-cycle') { projectCycleId = target.value; render(); return; }
  const { toggle, key } = target.dataset;
  if (!toggle) return;
  try {
    const done = target.checked;
    commit((data) => {
      if (toggle === 'tactic') {
        const row = rowById(key);
        if (!row || (done && row.date >= currentDate && isProtectedDay(data, row.date))) throw Error('This commitment needs an available date.');
        updateOccurrence(data, row, { status: done ? 'done' : 'pending', reason: '' }, currentDate);
      } else if (toggle === 'session') {
        data.sessions[key] = { ...data.sessions[key], done, completedOn: done ? currentDate : '', updatedAt: new Date().toISOString() };
      } else {
        const day = dayOf(selectedDate, data);
        if (toggle === 'habit') day.habits[key] = done;
        else day.inbox[key] = { ...day.inbox[key], done };
        data.days[selectedDate] = day;
      }
    });
  } catch (error) {
    target.checked = !target.checked;
    displayError(error);
  }
});

tab = Object.hasOwn(SECTIONS, location.hash.slice(1)) ? location.hash.slice(1) : 'today';
async function start() {
  if (document.body.hasAttribute('data-built')) {
    const base = new URL('./', location.href);
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const refresh = document.createElement('button');
        refresh.textContent = 'Update ready · reload after saving';
        refresh.onclick = () => location.reload();
        status.after(refresh);
      }, { once: true });
    }
    navigator.serviceWorker?.register(new URL('sw.js', base)).catch(() => {});
  }
  if (!cloudMode) {
    sync = (browserOnly ? connectBrowser : connect)(callbacks);
    sync.start();
    return;
  }
  const [{ cloudClient, workspaceTransport }, { renderAuth }] = await Promise.all([import('./cloud.mjs'), import('./auth-ui.mjs')]);
  const { cloudUrl, cloudKey, publicSignup } = document.body.dataset;
  const authorizationId = new URLSearchParams(location.search).get('authorization_id');
  client = cloudClient(cloudUrl, cloudKey);
  const { data } = await client.auth.getSession();
  user = data.session?.user;
  main.setAttribute('aria-busy', 'false');
  if (!user?.email_confirmed_at) {
    document.querySelector('.workspace-nav').hidden = true;
    status.textContent = 'Cloud workspace';
    showAuth = true;
    renderAuth(main, client, { publicSignup: !authorizationId && publicSignup === 'true',
      returnTo: authorizationId ? './?authorization_id=' + encodeURIComponent(authorizationId) : './' });
    return;
  }
  if (authorizationId) {
    document.querySelector('.workspace-nav').hidden = true;
    status.textContent = 'ChatGPT connection';
    const { showMcpConsent } = await import('./mcp-consent.mjs');
    await showMcpConsent(main, client, authorizationId);
    return;
  }
  document.querySelector('#account-button').hidden = false;
  const owner = user.id;
  cloudTransport = workspaceTransport(client, owner);
  sync = connect({ ...callbacks, scope: cloudUrl + ':' + owner, transport: cloudTransport });
  client.auth.onAuthStateChange((_event, session) => {
    if (session?.user?.id === owner) return;
    sync.stop();
    state = null;
    if (dialog.open) dialog.close();
    main.replaceChildren();
    notice.replaceChildren();
    location.replace('./');
  });
  sync.start();
}
void start().catch((error) => { main.textContent = 'Could not start the tracker. Reload to retry. ' + error.message; });
