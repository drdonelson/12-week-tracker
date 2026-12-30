import { weekDays, weekStart, weekday, addDays, DAY_NAMES, isDate } from './model.mjs';
import {
  exercises,
  titles,
  program,
  progress,
  weekly,
  check,
  phase,
  adjustTimer,
} from './workout-program.mjs';

const metrics = [
  'Morning heel /10',
  'Walking in thick shoes /10',
  'Pain-free wall reach (cm)',
  'Thoracic rotation L°',
  'Thoracic rotation R°',
  '90/90 L',
  '90/90 R',
  'Squat hold (s)',
  'Heel elevation (cm)',
  'Knee to wall L (cm)',
  'Knee to wall R (cm)',
  'Balance L (s)',
  'Balance R (s)',
  'Calf raises L',
  'Calf raises R',
  '10 stands (s)',
  null,
  null, // Preserve historical benchmark indexes.
  'Bike watts',
  'Bike HR',
  'Bike RPE',
];
const values = Object.values;
const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const btn = (key, label, primary = false) =>
  `<button data-gym="${key}" class="${primary ? 'primary' : ''}">${label}</button>`;
const panel = (html) => '<section class="panel stack">' + html + '</section>';
const daily = (state, date) => state.days[date]?.workout || {};
const health = (l) => (l?.finishedAt ? l.completionPct + '%' : l ? 'Resume' : 'Start');
export function healthLine(state, date, week = false) {
  const logs = values(daily(state, date).logs || {}).filter((l) => l.sessionId !== 'R' && l.finishedAt);
  const due =
    !week &&
    values(daily(state, addDays(date, -1)).logs || {}).some(
      (l) => l.finishedAt && l.sessionId !== 'R' && !l.nextHeel,
    );
  const label = week
    ? weekly(state.days, date).pct + '% of weekly plan'
    : logs.map((l) => l.sessionId + ' ' + health(l)).join(' · ') || 'Open session';
  return (
    '<a class="button gym-link" href="#workout">Health · Workout · ' +
    label.replace(/[^a-zA-Z0-9% ·]/g, '') +
    (due ? ' · Heel check due' : '') +
    '</a>'
  );
}
export function weightTrend(state, start) {
  return Array.from({ length: 8 }, (_, i) => {
    const monday = addDays(weekStart(start), i * 7);
    const old = weekDays(monday)
      .map((d) => Number(daily(state, d).weight))
      .filter((n) => n > 0 && Number.isFinite(n));
    const value = Number(daily(state, monday).weighIn?.value);
    return [
      value > 0 && Number.isFinite(value) ? value.toFixed(2) : '',
      old.length ? (old.reduce((a, b) => a + b) / old.length).toFixed(1) : '',
    ];
  });
}
function trend(data, k) {
  const nums = data
    .map((row) => row[k])
    .filter(Boolean)
    .map(Number);
  const low = Math.min(...nums),
    range = Math.max(...nums) - low || 1;
  const points = data.flatMap((row, i) =>
    row[k] ? [[i * 40 + 20, 47 - (38 * (row[k] - low)) / range, row[k]]] : [],
  );
  return (
    `<h3>${k ? 'Historical daily averages · lb' : 'Weekly measurements · lb'}</h3>` +
    (points.length
      ? `<svg viewBox="0 0 320 82" role="img" aria-label="Weekly averages: ${data.map((r) => r[k] || 'missing').join(', ')}"><polyline stroke="#155343" stroke-width="2" fill="none" points="${points.map(([x, y]) => x + ',' + y).join(' ')}"/>${points.map(([x, y, v]) => `<circle fill="#155343" cx="${x}" cy="${y}" r="4"/><text x="${x}" y="63" text-anchor="middle" font-size="11">${v}</text>`).join('')}${data.map((_, i) => `<text x="${20 + 40 * i}" y="79" text-anchor="middle" font-size="10">W${i + 1}</text>`).join('')}</svg>`
      : '<small>No entries yet.</small>')
  );
}
let lastBell;
function pulse() {
  const elapsed = document.querySelector('#gym-elapsed');
  if (elapsed)
    elapsed.textContent = clock(Math.max(0, Math.floor((Date.now() - Number(elapsed.dataset.start)) / 1000)));
  const timer = document.querySelector('#gym-clock');
  if (!timer) return;
  const end = Number(timer.dataset.end),
    remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
  timer.textContent = remaining ? clock(remaining) : 'Done';
  if (!remaining && end !== lastBell && !document.hidden) {
    lastBell = end;
    navigator.vibrate?.(180);
    timer.closest('section').querySelector('[role=status]').textContent = 'Timer finished';
  }
}
let ticker;
function startClock() {
  clearInterval(ticker);
  pulse();
  if (document.querySelector('#gym-elapsed'))
    ticker = setInterval(() => {
      if (!document.querySelector('#gym-elapsed')) clearInterval(ticker);
      else pulse();
    }, 250);
}

export function workoutView({ state, date, today, esc, save, go, root }) {
  const cfg = state.settings.workout || {},
    start = cfg.start || weekStart(today),
    plan = program({ ...cfg, start }, date);
  const { week, sessions } = plan,
    day = daily(state, date),
    logs = day.logs || {},
    active = day.active,
    log = logs[active];
  const stats = weekly(state.days, date);
  const field = (key, label, v = '', type = 'text') =>
    type === 'pain'
      ? `<button data-gym="pain" data-path="${key}" data-value="${esc(v)}">${label} · ${esc(v || '—')}</button>`
      : `<label>${label}<input aria-label="${label}" data-field="${key}" data-focus-key="gym-${key}" value="${esc(v)}" ${`type="${type}"`}></label>`;
  const update = (fn, paint = true) =>
    save((data) => {
      const record = (d) =>
        ((data.days[d] ??= { id: d, priorities: [], inbox: {}, habits: {}, reflection: '' }).workout ??= {});
      const w = record(date),
        settings = (data.settings.workout ??= { start });
      w.logs ??= {};
      fn(w, settings, w.logs[active], record);
    }, paint);
  const safety =
    '<small>General training guidance only. Since heel pain limits walking, arrange a clinical assessment before training. Use supportive shoes. Stop painful movements, skip pinching shoulder ranges and ease back if worse next morning. <a href="https://www.nhs.uk/symptoms/foot-pain/heel-pain/" target="_blank" rel="noopener">Heel guidance</a></small>';
  const current = log ? progress(log) : null;
  const movement = (id) => exercises[log.moves[id]?.swap || id];
  const rest = (id) => cfg.rest?.[movement(id).id] ?? movement(id).defaultRestSec;
  const monday = weekStart(date);
  const valid = week >= 1 && week <= 8;
  const planned = valid ? sessions[weekday(date) - 1] : '-';
  const primary = planned === '-' ? 'R' : planned;
  const format = (d) =>
    new Date(d).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  const weigh = daily(state, monday).weighIn || {};
  function overview() {
    const future = date > today;
    const action = (id, main = false) => {
      const l = logs[id];
      if (future && !l) return '';
      const text = l?.finishedAt ? 'Review · ' + health(l) : l ? 'Resume' : 'Start';
      return btn(
        'open:' + id,
        main
          ? text + (l?.finishedAt ? '' : id === 'R' ? ' daily reset' : ' workout')
          : titles[id] + ' · ' + text,
        main,
      );
    };
    const due = Object.keys(state.days).filter(
      (d) =>
        isDate(d) &&
        d < today &&
        values(daily(state, d).logs || {}).some((l) => l.finishedAt && l.sessionId !== 'R' && !l.nextHeel),
    );
    const data = weightTrend(state, start);
    let streak = 0;
    for (
      let d = day.logs?.R?.completionPct === 100 ? date : addDays(date, -1);
      daily(state, d).logs?.R?.completionPct === 100;
      d = addDays(d, -1)
    )
      streak++;
    const title = (d) => {
      const p = program({ ...cfg, start }, d),
        id = p.sessions[weekday(d) - 1];
      return id === '-' || p.week < 1 || p.week > 8 ? 'Daily reset' : id + ' — ' + titles[id];
    };
    const history = weekDays(date)
      .map((d) => {
        const w = daily(state, d);
        return btn(
          'date:' + d,
          format(d) +
            ' · ' +
            (w.skipped ? 'Skipped · ' : '') +
            (values(w.logs || {})
              .map((l) => l.sessionId + ' ' + health(l))
              .join(' · ') || '—'),
        );
      })
      .join('');
    return (
      `<nav class="gym-nav" aria-label="Workout date"><button aria-label="Previous day" data-gym="date:${addDays(date, -1)}">‹</button>${btn('date:' + today, 'Today')}<button aria-label="Next day" data-gym="date:${addDays(date, 1)}">›</button></nav>
    <section class="panel stack gym-day">
    <div class="gym-snap">${[-1, 0, 1]
      .map((offset) => {
        const d = addDays(date, offset);
        return (
          '<div ' +
          (offset ? 'aria-hidden="true"' : 'aria-live="polite"') +
          '><strong>' +
          format(d) +
          '</strong><h1>' +
          title(d) +
          '</h1></div>'
        );
      })
      .join('')}</div>
    <small>${valid ? 'Week ' + week + ' / 8 · ' + plan.name : 'Outside the training block'} · ${primary === 'R' ? '8–12' : '60'} min</small>
    ${day.skipped ? btn('skipday', 'Skipped · Undo') : future ? '<p>Scheduled for ' + format(date) + '</p>' : action(primary, true)}
    ${primary !== 'R' ? action('R') : ''}
    ${!day.skipped && !logs[primary]?.finishedAt && !future ? btn('skipday', 'Skip day') : ''}
    ${due.map((d) => field('follow:' + d, 'Heel next morning · ' + addDays(d, 1) + ' /10', '', 'pain')).join('')}
    </section>` +
      (weekStart(today) === monday && !weigh.dismissed && !weigh.value
        ? panel(
            '<div class="flex">' +
              btn('weight', 'Weekly weight · lb') +
              btn('dismiss', 'Skip this week') +
              '</div>',
          )
        : '') +
      panel(`<details data-open="extras"><summary>History & more</summary>
    <details data-open="history"><summary>Weekly history · ${stats.pct}%</summary><div class="stack">
    <small>${streak} day reset streak · ${stats.zone} min Zone 2 · ${stats.vo2} VO₂ sessions</small>
    ${history}${Object.keys(logs)
      .filter((id) => id !== primary && id !== 'R')
      .map((id) => action(id))
      .join('')}
    ${monday <= today ? btn('weight', weigh.value ? 'Edit weekly weight · ' + esc(weigh.value) + ' lb' : 'Enter weekly weight') : ''}
    ${trend(data, 0)}${data.some((r) => r[1]) ? trend(data, 1) : ''}</div></details>
    <details data-open="schedule"><summary>Schedule</summary>${field('start', 'Block starts · Monday', start, 'date')}
    <div class="gym-two">${[...'ABCD'].map((id) => `<label>${id} · ${titles[id]}<select data-field="schedule:${id}">${DAY_NAMES.map((n, i) => `<option value="${i}" ${sessions[i] === id ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div><small>Choosing an occupied day swaps sessions.</small></details>
    <details data-open="habits"><summary>Optional habits</summary>${[
      ['protein', 'Protein · ~150–170 g'],
      ['walk', 'Post-meal walk or bike · 10 min'],
      ['sleep', 'Sleep · 7–9 hours'],
    ]
      .map(
        ([id, label]) =>
          `<label class="check"><input type="checkbox" data-field="day:${id}" ${day[id] ? 'checked' : ''}>${label}</label>`,
      )
      .join('')}</details>
    <details data-open="bench"><summary>Benchmarks · weeks 1 & 8</summary><p>Use the same bike workload both times.</p><div class="gym-bench"><b>Measure</b><b>W1</b><b>W8</b>
    ${metrics.map((m, i) => (!m ? '' : '<span>' + m + '</span>' + [1, 8].map((n) => field('bench:' + n + ':' + i, '', cfg.bench?.[n]?.metrics[i] ?? '').replace('aria-label=""', 'aria-label="' + m + ' week ' + n + '"')).join(''))).join('')}</div></details>
    <details><summary>Pain rules</summary>${safety}</details></details>`)
    );
  }
  function picker(kind, key, el) {
    const r = kind === 'actual' ? current.rows[key] : null;
    const dialog = document.createElement('dialog');
    dialog.className = 'gym-sheet';
    const range = (n, step = 1) => Array.from({ length: n + 1 }, (_, i) => String(i * step));
    function select(label, options, value = '') {
      const opts = new Set(['', ...options, String(value)]);
      return `<label>${label}<select>${[...opts].map((v) => `<option value="${esc(v)}" ${v === String(value) ? 'selected' : ''}>${esc(v || '—')}</option>`).join('')}</select></label>`;
    }
    const amount = (label, value, weight = false) => {
      const [lb, fraction] = String(value ?? '').split('.');
      return (
        '<div class="gym-two">' +
        select(label, weight ? range(800) : ['Bodyweight', ...range(1200)], lb) +
        select(
          'Fraction',
          weight
            ? range(9)
                .slice(1)
                .map((n) => '.' + n)
            : ['.25', '.5', '.75'],
          fraction ? '.' + fraction : '',
        ) +
        '</div>'
      );
    };
    const timed = r?.seconds;
    const content = r
      ? (timed
          ? '<div class="gym-two">' +
            select('Minutes', range(90), r.actual ? Math.floor(r.actual / 60) : '') +
            select('Seconds', range(59), r.actual ? r.actual % 60 : '') +
            '</div>'
          : select('Reps', range(150), r.actual)) + amount('Load · lb', r.load)
      : kind === 'weight'
        ? amount('Weight · lb', weigh.value, true)
        : kind === 'rest'
          ? select('Seconds', range(180, 5), rest(key))
          : select('Pain /10', range(10), el.dataset.value);
    dialog.innerHTML = `<form method="dialog" class="stack"><h2 id="gym-title">${r ? movement(r.id).name + ' · ' + r.set : kind === 'weight' ? 'Weekly weight' : kind === 'rest' ? 'Rest' : esc(el.textContent)}</h2>${content}<div class="flex"><button value="cancel">Cancel</button><button value="clear">Clear</button><button class="primary" value="done">Done</button></div></form>`;
    dialog.setAttribute('aria-labelledby', 'gym-title');
    document.body.append(dialog);
    dialog.onclose = () => {
      const result = dialog.returnValue,
        inputs = [...dialog.querySelectorAll('select')].map((s) => (result === 'clear' ? '' : s.value));
      dialog.remove();
      if (!['clear', 'done'].includes(result)) return;
      const [whole, part] = inputs.slice(-2);
      const load =
        whole === 'Bodyweight' ? whole : whole || part ? String(Number(whole) + Number(part || 0)) : '';
      update((w, c, l, record) => {
        if (kind === 'weight')
          record(monday).weighIn = { value: Number(load) > 0 ? load : '', dismissed: !(Number(load) > 0) };
        else if (kind === 'rest') {
          c.rest ??= {};
          if (inputs[0] === '') delete c.rest[key];
          else c.rest[key] = Number(inputs[0]);
        } else if (r) {
          const row = (l.setLogs[key] ??= {});
          row.actual = timed
            ? inputs[0] || inputs[1]
              ? String(Number(inputs[0]) * 60 + Number(inputs[1]))
              : ''
            : inputs[0];
          row.load = load;
        } else {
          const [scope, id, k] = el.dataset.path.split(':');
          if (scope === 'log') l[id] = inputs[0];
          if (scope === 'move') (l.moves[id] ??= { site: 'Heel' })[k] = inputs[0];
          if (scope === 'follow')
            for (const item of values(record(id).logs))
              if (item.finishedAt && item.sessionId !== 'R') item.nextHeel = inputs[0];
        }
      });
    };
    dialog.showModal();
  }
  function summary() {
    return panel(`<header><h1>${current.pct}% complete</h1><strong>${clock(Math.floor(((log.finishedAt || log.review) - log.startedAt) / 1000))}</strong></header>
 <p>${current.done} of ${current.total} required sets · ${date}</p>
 ${log.finishedAt ? btn('close', 'Back to workouts', true) : btn('save', 'Save session', true) + btn('back', 'Continue session')}
 ${active === 'R' ? '' : '<small>Next morning heel check · ' + addDays(date, 1) + '</small>'}
 ${active !== 'R' && date < today ? field('log:nextHeel', 'Next morning heel /10', log.nextHeel, 'pain') : ''}
 ${field('log:heel', 'Morning heel /10', log.heel, 'pain')}${field('log:notes', 'Session notes', log.notes)}
 ${current.rows.map((r, i) => (r.checkedAt ? `<p>${exercises[r.exerciseId].name} · ${r.set} · ${esc(r.actual || 'Target ' + r.target)}${r.actual && r.seconds ? 's' : ''} · ${esc(r.load === 'Bodyweight' ? r.load : r.load ? r.load + ' lb' : '—')}</p>` : '')).join('')}
 ${Object.entries(log.moves)
   .map(
     ([id, m]) =>
       `<p>${exercises[m.swap || id].name} · ${esc(m.notes)} ${m.pain ? esc(m.site || 'Heel') + ' ' + esc(m.pain) + '/10' : ''}</p>`,
   )
   .join('')}`);
  }
  function run() {
    const { rows, next, pct } = current,
      t = log.timer,
      idx = t?.index,
      work = idx >= 0,
      up = rows[work ? idx + 1 : next];
    const groups = [];
    rows.forEach((r, i) => {
      const key = r.group || r.id;
      if (groups.at(-1)?.key !== key) groups.push({ key, indices: [] });
      groups.at(-1).indices.push(i);
    });
    function card(id, indices) {
      const e = movement(id),
        m = log.moves[id] || {},
        media = e.media,
        first = rows[indices[0]];
      const visual = media
        ? `<div><a class="gym-demo" target="_blank" rel="noopener noreferrer" href="${media.url}"><img alt="${esc(media.altText)}" loading="lazy" src="${media.thumbnailUrl}"><span>Watch demo ↗</span></a><small>YouTube · ${esc(media.sourceName)} · Online</small>${media.note ? '<p>' + esc(media.note) + '</p>' : ''}</div>`
        : '<small>Demo pending verification</small>';
      return `<div class="gym-info">${visual}<div><h3>${first.optional ? 'Optional · ' : ''}${e.name}</h3><strong>${indices.length} × ${first.target.replace(/ (left|right)$/, ' alternating').split(' · ')[0]}${first.rir === '—' ? '' : ' · RIR ' + first.rir}</strong><p>${e.cues.join('. ')}.</p></div></div>
 <details data-open="edit-${indices[0]}"><summary>${m.skip ? 'Skipped · ' : ''}More · Rest ${rest(id)}s${m.pain ? ' · Pain ' + esc(m.pain) + '/10' : ''}</summary>
 <div class="gym-two">${btn('rest:' + e.id, 'Rest · ' + rest(id) + 's')}${field('move:' + id + ':notes', 'Notes', m.notes)}
 <label>Pain site<select data-field="move:${id}:site">${['Heel', 'Shoulder', 'Other'].map((s) => '<option ' + (s === m.site ? 'selected' : '') + '>' + s + '</option>').join('')}</select></label>${field('move:' + id + ':pain', 'Pain /10', m.pain, 'pain')}
 ${btn('skip:' + id, m.skip ? 'Restore' : 'Skip exercise')}${exercises[id].substitutions.map((sub) => btn('swap:' + id, 'Swap · ' + exercises[m.swap ? id : sub].name)).join('')}</div></details>`;
    }
    function row(i) {
      const r = rows[i],
        name = (exercises[r.exerciseId] || movement(r.id)).name;
      if (log.moves[r.id]?.skip && !r.checkedAt) return '';
      return `<div class="gym-set ${i === next ? 'now' : ''}"><label class="check"><input type="checkbox" data-set="${i}" data-focus-key="gym-check-${i}" aria-label="${name} set ${r.set} ${r.target}" ${r.checkedAt ? 'checked' : ''}><span>${r.group ? name + ' · ' : ''}Set ${r.set} · ${r.target}</span></label>
 ${btn('actual:' + i, esc([r.actual ? r.actual + (r.seconds ? 's' : ' reps') : '', r.load === 'Bodyweight' ? r.load : r.load ? r.load + ' lb' : ''].filter(Boolean).join(' · ') || 'Log set'))}
 ${r.seconds && !r.checkedAt ? btn('time:' + i, '▶ ' + r.seconds + 's') : ''}</div>`;
    }
    return `<section class="panel gym-top"><header><div><strong>${format(date)} · ${titles[active]}</strong><br><span role="timer" aria-label="Elapsed time" id="gym-elapsed" data-start="${Number(log.startedAt)}"></span> / ${active === 'R' ? '12' : '60'} min · ${pct}%</div>${btn('finish', 'Finish', true)}</header><progress max="100" value="${pct}" aria-label="Required sets completed"></progress>
 ${
   t
     ? `<div class="gym-time"><strong role="timer" id="gym-clock" data-end="${Number(t.end)}"></strong> ${work ? movement(rows[idx].id).name + ' · ' + rows[idx].target : 'Rest'}<div role="status" class="sr-only"></div>
 <div class="flex">${btn('minus', '−15s') + btn('plus', '+15s') + btn('stop', 'Skip timer')}</div><small>Next · ${up ? movement(up.id).name + ' ' + up.target : 'Finish'}</small></div>`
     : ''
 }</section>
 ${panel(`<header><h2>Week ${log.week} · ${phase(log.week).name}</h2>${btn('close', 'Overview')}</header>${safety}<small>RIR = reps left. RPE = effort /10. Check each timed set when done. Optional sets do not affect completion.</small>${btn('jump', next < 0 ? 'Review' : 'Next · ' + movement(rows[next].id).name, true)}`)}
 ${groups
   .map(({ indices }) => {
     const group = rows[indices[0]].group,
       pair = ['Upper pair', 'Intervals'].includes(group);
     const ids = [...new Set(indices.map((i) => rows[i].id))];
     const info = (id) =>
       card(
         id,
         indices.filter((i) => rows[i].id === id),
       );
     return panel(
       (group ? '<h2>' + group + '</h2>' : '') +
         (pair
           ? ids.map(info).join('') + indices.map(row).join('')
           : ids
               .map(
                 (id) =>
                   info(id) +
                   indices
                     .filter((i) => rows[i].id === id)
                     .map(row)
                     .join(''),
               )
               .join('')),
     );
   })
   .join('')}${btn('finish', 'Finish session', true)}`;
  }
  function focusNext(i) {
    const target =
      i < 0 ? root.querySelector('[data-gym="finish"]') : root.querySelector('[data-set="' + i + '"]');
    target?.focus({ preventScroll: true });
    const row = target?.closest('.gym-set');
    if (row) {
      row.scrollIntoView({ block: 'center' });
      const overlap =
        root.querySelector('.gym-top').getBoundingClientRect().bottom - row.getBoundingClientRect().top;
      if (overlap > 0) window.scrollBy(0, -overlap - 12);
    }
  }
  root.oninput = (event) => {
    const el = event.target;
    if (!el.dataset.field) return;
    const [kind, key, k] = el.dataset.field.split(':');
    const v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number' && !el.validity.valid) {
      el.reportValidity();
      return;
    }
    if (kind === 'start' && !isDate(v)) return;
    update((w, c, l, record) => {
      switch (kind) {
        case 'start':
          c.start = weekStart(v);
          break;
        case 'schedule': {
          const a = [...sessions],
            i = a.indexOf(key);
          a[i] = a[v];
          a[v] = key;
          c.schedule = a.join('');
          break;
        }
        case 'day':
          w[key] = v;
          break;
        case 'log':
          l[key] = v;
          break;
        case 'move':
          (l.moves[key] ??= { site: 'Heel' })[k] = v;
          break;
        case 'bench':
          ((c.bench ??= {})[key] ??= { date, metrics: {} }).metrics[k] = v;
          break;
      }
    }, ['schedule', 'start'].includes(kind));
  };
  root.onclick = (event) => {
    const el = event.target.closest('[data-gym],[data-set]');
    if (!el) return;
    try {
      const [action, key] = (el.dataset.gym || 'check').split(':'),
        now = Date.now();
      if (action === 'date') return go(key);
      if (['actual', 'rest', 'weight', 'pain'].includes(action)) return picker(action, key, el);
      if (action === 'open' && date > today && !logs[key]) return;
      if (action === 'jump' && current.next >= 0) return focusNext(current.next);
      let next;
      update((w, c, l, record) => {
        switch (action) {
          case 'dismiss':
            record(monday).weighIn = { dismissed: true };
            break;
          case 'skipday':
            w.skipped = !w.skipped;
            break;
          case 'open':
            w.active = key;
            w.logs[key] ??= {
              sessionId: key,
              date,
              week: Math.max(1, Math.min(week, 8)),
              startedAt: now,
              setLogs: {},
              moves: {},
            };
            break;
          case 'close':
            delete w.active;
            break;
          case 'jump':
          case 'finish':
            l.review = now;
            l.timer = null;
            break;
          case 'back':
            delete l.review;
            break;
          case 'save':
            l.finishedAt = l.review;
            l.durationSec = Math.floor((l.review - l.startedAt) / 1000);
            l.completionPct = current.pct;
            l.done = current.done;
            l.total = current.total;
            delete w.active;
            break;
          case 'check': {
            const i = Number(el.dataset.set),
              r = current.rows[i];
            next = check(l, i, now, c.rest?.[movement(r.id).id] ?? rest(r.id));
            break;
          }
          case 'skip':
          case 'swap': {
            const m = (l.moves[key] ??= {});
            if (action === 'skip') m.skip = !m.skip;
            else m.swap = m.swap ? null : exercises[key].substitutions[0];
            l.timer = null;
            break;
          }
          case 'time':
            l.timer = { index: Number(key), end: now + current.rows[key].seconds * 1000 };
            break;
          case 'stop':
          case 'plus':
          case 'minus':
            adjustTimer(l, action, now);
            break;
        }
      });
      if (next !== undefined) focusNext(next);
      else if (action === 'open' && logs[key] && !logs[key].review) focusNext(progress(logs[key]).next);
      else if (['open', 'finish', 'save', 'close', 'jump', 'back'].includes(action)) window.scrollTo(0, 0);
    } catch (error) {
      alert(error.message);
    }
  };
  const reopening = log && !log.review && !root.querySelector('#gym');
  queueMicrotask(() => {
    if (typeof document === 'undefined') return;
    startClock();
    const strip = root.querySelector('.gym-snap');
    if (strip) {
      strip.scrollLeft = strip.clientWidth;
      let timer;
      strip.onscroll = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!strip.isConnected || !strip.clientWidth) return;
          const diff = Math.round(strip.scrollLeft / strip.clientWidth) - 1;
          if (diff) go(addDays(date, diff));
        }, 140);
      };
    }
    if (reopening && current.rows.some((r) => r.checkedAt)) focusNext(current.next);
  });
  return '<div id="gym">' + (!log ? overview() : log.review ? summary() : run()) + '</div>';
}
