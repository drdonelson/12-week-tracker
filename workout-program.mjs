import { weekDays, weekNumber } from './model.mjs';

import { demos } from './workout-media.mjs';
// ID | name | joints | start cue | finish cue | alternative | rest seconds (strength)
const catalog = `breath|90/90 breathing|ribs|Rest calves on a bench|Exhale slowly, let ribs settle|seated
seated|Seated breathing reset|ribs|Sit tall with hands on lower ribs|Feel ribs narrow on the exhale|breath
bench|Bench thoracic extension|spine|Kneel with elbows supported|Lower chest without arching back|book
book|Open-book rotation|spine|Lie sideways, stack knees|Sweep top arm open gently|cat
slide|Wall slide + serratus reach|shoulders|Forearms on wall, ribs down|Slide up and reach gently|car
pec|Doorway pec stretch|shoulders|Support forearm on frame|Step forward until mild tension|book
car|Shoulder CARs|shoulders|Stand tall, arm low|Trace a slow comfortable circle|slide
band|Band external rotation|shoulders|Tuck elbows by sides|Separate hands without shrugging|pullapart
pullapart|Low band pull-apart|shoulders|Start with slack at chest|Open arms with soft elbows|band
lat|Supported lat stretch|shoulders|Hands on stable rail|Hinge back and breathe|bench
land|Half-kneeling landmine press|shoulders|Pad knee, bar at shoulder|Press diagonally within easy range|incline|105
incline|Neutral incline DB press|shoulders|Palms facing, back supported|Press above chest smoothly|floor|105
row|Neutral chest-supported row|shoulders|Chest on incline, arms loose|Pull elbows toward hips|cable|105
floor|Neutral DB floor press|shoulders|Palms facing, elbows on floor|Press straight up gently|incline|90
cable|Half-kneeling cable row + reach|shoulders|Pad knee and reach forward|Pull elbow back, keep hips still|row|75
raise|Cable lateral raise|shoulders|Light cable by thigh|Lift sideways in painless arc|band|60
bike|Zone 2 bike|hips knees|Stay seated, light resistance|Pedal at conversational effort|recumbent
recumbent|Recumbent bike|hips knees|Support your back on the seat|Pedal smoothly at the prescribed effort|bike
hard|Bike work|hips knees|Settle into seated cadence|Build smoothly to target effort|recumbent
easy|Bike recovery|hips knees|Reduce resistance|Spin easily and breathe|recumbent
hang|Supported dead hang|shoulders|Keep feet on support|Unload slightly only if pain-free|lat
spread|Toe spreads|feet|Sit with heels grounded|Fan toes without curling|piano
piano|Toe piano|feet|Sit with toes resting|Lift big then smaller toes|spread
arch|Short-foot hold|feet|Ground heel and toe bases|Draw ball toward heel without curling|spread
circle|Ankle circles|ankles|Sit and float one foot|Circle slowly both directions|rock
rock|Knee-to-wall rocks|ankles|Face wall in split stance|Guide knee forward, heel down|circle
calf|Bilateral calf isometric|ankles|Hold support, feet parallel|Raise heels slightly and hold|soleus
soleus|Bent-knee soleus hold|ankles|Sit with knee bent|Lift one heel slightly and hold|calf
hip|90/90 hip switches|hips|Sit supported with knees bent|Roll both knees to opposite side|four
lift|90/90 internal rotation lift-off|hips|Sit in supported 90/90|Float rear foot, knee grounded|hip
four|Figure-four hip rotation|hips|Lie back, cross ankle over thigh|Draw thigh in gently|hip
tibia|Seated tibial rotation|knees|Sit with thigh quiet|Pivot forefoot around heel|circle
deep|Heels-elevated deep squat hold|hips ankles|Use wedge and hand support|Settle at a comfortable depth|four
couch|Couch stretch|hips|Pad knee, rear foot supported|Tuck pelvis and rise gently|four
box|Heels-elevated goblet box squat|hips knees|Hold weight close, heels on wedge|Lower slowly to box|leg|105
rdl|Light DB Romanian deadlift|hips|Soften knees, weights close|Push hips back with long spine|through|105
split|Short split squat hold|knees hips|Short stance with support|Bend both knees slightly and hold|extension|75
extension|Leg extension isometric|knees|Sit with shin against pad|Straighten partway and hold|split|75
bridge|Glute bridge|hips|Lie back with knees bent|Lift hips without arching|through|75
toe|Tibialis raises|ankles|Lean against wall|Keep heels down and lift toes|circle|60
cat|Cat–cow|spine|Hands below shoulders|Alternate gentle arch and round|book
stand|Squat to stand|hips|Hold stable support|Sink comfortably then stand tall|hip
side|Heels-elevated Cossack squat|hips|Wide stance on stable wedges|Shift sideways only as tolerated|hip
trap|Light trap-bar deadlift|hips knees|Use high handles, brace|Push floor away and stand|through|120
through|Cable pull-through|hips|Rope between legs, hinge|Stand by extending hips|rdl|90
down|Neutral lat pulldown|shoulders|Use parallel handles|Draw elbows down in front|row|90
step|Low step-up|knees hips|Plant whole foot on low step|Rise slowly with support|leg|90
leg|Light leg press|knees hips|Back supported, feet flat|Push evenly, keep knees soft|extension|90
pallof|Pallof press|spine|Stand sideways to cable|Press forward without turning|band|60
curl|Light DB curl|elbows|Palms forward, elbows tucked|Curl without swinging|band|60`;
export const exercises = Object.fromEntries(
  catalog.split('\n').map((line) => {
    const [id, name, joints, a, b, sub, rest] = line.split('|');
    const category = rest
      ? 'strength'
      : ['bike', 'hard', 'easy', 'recumbent'].includes(id)
        ? 'conditioning'
        : 'mobility';
    const video = demos[id];
    return [
      id,
      {
        id,
        name,
        category,
        targetJoints: joints.split(' '),
        cues: [a, b],
        substitutions: sub ? [sub] : [],
        defaultRestSec: Number(rest || (category === 'conditioning' ? 0 : 20)),
        painNotes: 'Stop if painful.',
        media: video
          ? {
              type: 'video',
              url: 'https://www.youtube.com/watch?v=' + video[0] + (video[3] ? '&t=' + video[3] + 's' : ''),
              thumbnailUrl: 'https://i.ytimg.com/vi/' + video[0] + '/hqdefault.jpg',
              note: video[2],
              sourceName: video[1],
              altText: name + ' — ' + a + '. ' + b,
            }
          : null,
      },
    ];
  }),
);
export const titles = {
  A: 'Shoulders & upper body',
  B: 'Hips, feet & lower body',
  C: 'Full-body flow',
  D: 'Bike & mobility',
  R: 'Daily reset',
};
export function phase(week) {
  const i = week <= 2 ? 0 : week <= 4 ? 1 : week <= 6 ? 2 : week === 7 ? 3 : 4;
  return {
    name: [
      'Restore · explore easy ranges',
      'Load end range · add gentle resistance',
      'Strengthen mobility · control a wider range',
      'Transition · about 30% more lifting sets',
      'Deload · reduce lifting and retest',
    ][i],
    rir: ['4', '3', '2–3', '2–3', '4'][i],
    interval: [[5, 60, 120, '7'], [6, 120, 120, '8'], [5, 180, 150, '8–9'], [4, 240, 180, '8–9'], null][i],
  };
}
export function sequence(session, week) {
  const rows = [],
    { rir, interval } = phase(week);
  function add(id, n, target, group = '', optional = false) {
    const e = exercises[id];
    if (e.category === 'strength' && !optional) {
      const sides = id === 'split' ? 2 : 1;
      const sets = n / sides;
      n =
        sides *
        (week === 7
          ? ['raise', 'split', 'pallof'].includes(id)
            ? sets
            : Math.round(sets * 1.3)
          : week === 8
            ? Math.ceil(sets / 2)
            : sets);
    }
    const seconds = typeof target === 'number' ? target : 0;
    for (let i = 0; i < n; i++)
      rows.push({
        id,
        set: i + 1,
        target: seconds ? seconds + 's' : target,
        seconds,
        group,
        optional,
        rir: e.category === 'strength' ? (id === 'trap' && week >= 3 && week < 8 ? '3' : rir) : '—',
      });
  }
  function bilateral(id, n, s) {
    const first = rows.length;
    add(id, n * 2, s);
    rows.slice(first).forEach((r, i) => (r.target += i % 2 ? ' right' : ' left'));
  }
  function feet(s) {
    for (const id of ['spread', 'piano', 'arch']) add(id, 1, s);
  }
  if (session === 'R') {
    add('circle', 1, 60);
    feet(45);
    add('calf', 2, 30);
    add('slide', 1, 60);
    add('book', 1, 60);
    add('hip', 1, 60);
  } else if (session === 'A') {
    add('breath', 2, '5 breaths');
    add('bench', 1, '8');
    add('book', 1, '6/side');
    add('slide', 2, '8');
    bilateral('pec', 1, 45);
    add('car', 1, '3 slow/side');
    add('band', 2, '12–15');
    bilateral('lat', 1, 45);
    add('land', 3, '8–10/side', 'Upper pair');
    add('row', 3, '10–12', 'Upper pair');
    add('floor', 2, '8–12');
    add('cable', 2, '10/side');
    add('raise', 2, '12–15');
    add('bike', 1, 540);
    add('hang', 2, 30, '', true);
  } else if (session === 'B') {
    feet(40);
    add('circle', 2, '8/side');
    add('rock', 2, '8/side');
    add('calf', 3, 40);
    bilateral('soleus', 2, 30);
    add('hip', 1, '6/side');
    add('lift', 1, '6/side');
    bilateral('four', 1, 60);
    add('tibia', 1, '10/side');
    add('deep', 3, 45);
    bilateral('couch', 1, 60);
    add('box', 3, '8–10 slow');
    add('rdl', 3, '8–10');
    bilateral('split', 2, 30);
    add('bridge', 2, '10–12');
    add('toe', 2, '15–20');
    add('bike', 1, 780);
  } else if (session === 'C') {
    for (let i = 1; i <= 2; i++)
      for (const id of ['breath', 'cat', 'book', 'hip', 'stand', 'side', 'slide', 'rock', 'spread'])
        add(id, 1, 45, 'Flow ' + i);
    add('trap', 3, '6–8');
    add('land', 2, '8–12');
    add('down', 3, '10–12');
    add('step', 2, '6–8/side');
    add('pallof', 2, '10/side');
    add('breath', 1, 60);
    add('calf', 2, 30);
  } else if (session === 'D') {
    add('bike', 1, interval ? 600 : 2100);
    if (interval) {
      const [n, w, r, rpe] = interval;
      add('hard', n, w, 'Intervals');
      add('easy', n, r, 'Intervals');
      rows
        .filter((x) => x.group)
        .forEach((x) => (x.target += ' · ' + x.set + '/' + n + ' RPE ' + (x.id === 'hard' ? rpe : '2–3')));
    }
    for (const id of ['hip', 'book', 'slide', 'circle', 'arch']) add(id, 4, 45);
    add('curl', 2, '12–15', '', true);
  }
  // Repeated exercises in the two flows keep distinct set numbers.
  const counts = {};
  for (const row of rows) row.set = counts[row.id] = (counts[row.id] || 0) + 1;
  for (const group of ['Upper pair', 'Intervals']) {
    const members = rows.filter((r) => r.group === group);
    if (members.length)
      rows.splice(rows.indexOf(members[0]), members.length, ...members.sort((a, b) => a.set - b.set));
  }
  return rows;
}
export function program(settings, date) {
  const week = weekNumber({ start: settings.start || date }, date);
  return {
    week,
    ...phase(week),
    sessions: weekDays(date).map((d, i) => (settings.schedule || 'AB-C-D-')[i]),
  };
}
export function progress(log) {
  const rows = sequence(log.sessionId, log.week).map((r, i) => ({ ...r, ...log.setLogs[i] }));
  const required = rows.filter((r) => !r.optional);
  const done = required.filter((r) => r.checkedAt).length;
  return {
    rows,
    done,
    total: required.length,
    pct: Math.round((100 * done) / required.length),
    next: rows.findIndex((r) => !r.checkedAt && !log.moves[r.id]?.skip),
  };
}
export function adjustTimer(log, action, now) {
  if (action === 'stop') log.timer = null;
  else if (log.timer)
    log.timer.end = Math.max(now, Math.max(now, log.timer.end) + (action === 'plus' ? 15000 : -15000));
}
export function check(log, i, now, rest) {
  const { rows } = progress(log),
    row = rows[i];
  const checkedAt = row.checkedAt ? null : now;
  log.setLogs[i] = {
    ...log.setLogs[i],
    exerciseId: log.moves[row.id]?.swap || row.id,
    target: row.target,
    rir: row.rir,
    checkedAt,
  };
  const next = progress(log).next;
  log.timer = null;
  if (checkedAt && next >= 0) {
    if (rows[next].group === 'Intervals' && next === i + 1)
      log.timer = { index: next, end: now + rows[next].seconds * 1000 };
    else if (rest && !(row.group === 'Upper pair' && row.id === 'land' && next === i + 1))
      log.timer = { index: -1, end: now + rest * 1000 };
  }
  return next;
}
export function weekly(days, date) {
  const logs = weekDays(date)
    .flatMap((d) => Object.values(days[d]?.workout?.logs || {}))
    .filter((l) => l.finishedAt && l.sessionId !== 'R');
  const credit = {};
  let zone = 0,
    vo2 = 0;
  for (const l of logs) {
    credit[l.sessionId] = Math.max(credit[l.sessionId] || 0, l.completionPct);
    const rows = progress(l).rows;
    for (const r of rows)
      if (r.checkedAt && r.id === 'bike') zone += (Number(r.actual) > 0 ? Number(r.actual) : r.seconds) / 60;
    if (rows.some((r) => r.id === 'hard' && r.checkedAt)) vo2++;
  }
  return {
    pct: Math.round(Object.values(credit).reduce((a, b) => a + b, 0) / 4),
    zone: Math.round(zone),
    vo2,
  };
}
