const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Madrid'}).format(new Date());
let db, user, items = {}, view = 'inicio', status = '', busy = false;

const store = () => 'mylife:' + user.id;
const save = () => localStorage.setItem(store(), JSON.stringify(items));
const get = (id, d = {}) => items[id] && !items[id].deleted ? items[id].data : d;
const all = kind => Object.values(items).filter(r => r.kind === kind && !r.deleted);
function put(id, kind, data, deleted = false) {
  items[id] = {id, kind, data, deleted, updated_at: new Date().toISOString(), pending: true};
  save(); render(); sync();
}

async function sync() {
  if (busy || !user) return;
  busy = true;
  try {
    const out = Object.values(items).filter(r => r.pending);
    if (out.length) {
      const {error} = await db.from('records').upsert(out.map(({pending, ...r}) => ({...r, user_id: user.id})));
      if (error) throw error;
      out.forEach(r => { if (items[r.id] === r) delete r.pending; });
    }
    for (let from = 0; ; from += 1000) {
      const {data, error} = await db.from('records').select('id,kind,data,deleted,updated_at').order('id').range(from, from + 999);
      if (error) throw error;
      data.forEach(r => { if (!items[r.id]?.pending) items[r.id] = r; });
      if (data.length < 1000) break;
    }
    save(); status = 'Sincronizado';
  } catch (e) { status = 'Sin sincronizar: se reintentará'; }
  busy = false;
  if (!document.activeElement.matches('input,select,textarea')) render();
  if (status === 'Sincronizado' && Object.values(items).some(r => r.pending)) sync();
}

const taskLi = t => `<li class="${t.data.done ? 'done' : ''}">
  <button data-a="done" data-id="${t.id}" aria-label="Completar o deshacer">${t.data.done ? '✓' : '○'}</button>
  <span>${esc(t.data.title)} <small>${esc(t.data.date)}</small></span>
  <button data-a="top" data-id="${t.id}" aria-label="Marcar como prioridad" aria-pressed="${!!t.data.top}">${t.data.top ? '★' : '☆'}</button>
  <button data-a="del" data-id="${t.id}" aria-label="Eliminar">✕</button></li>`;

const PHASES = ['Apuntes','Flashcard','1.er subrayado','2.º subrayado','Estudiado','Test','Repaso'];
const SUBJECTS = [['Periodoncia II','#8fae96'],['Prótesis II','#d99a9e'],['PTD II','#a79bd0'],['Ortodoncia II','#7fa9c4'],['Odontopediatría','#c9a978']];
let sub = null, filter = '';
const topicsOf = id => all('topic').filter(t => t.data.sub === id).sort((a, b) => a.data.name.localeCompare(b.data.name, 'es', {numeric:true}));
const prep = ts => ts.length ? Math.round(ts.reduce((n, t) => n + PHASES.slice(0, 4).filter(p => t.data.phases[p]).length, 0) / (ts.length * 4) * 100) + ' %' : 'sin temas';

function study() {
  const s = sub && items[sub];
  if (!s || s.deleted) {
    const list = all('subject').sort((a, b) => a.data.name.localeCompare(b.data.name, 'es'));
    return `<section class="wide"><h2>Mis asignaturas</h2>${list.length ? '' : '<button class="main" data-a="seed">Empezar con mis asignaturas</button>'}
      <form id="newsub" class="row"><input class="grow" name="name" required placeholder="Nueva asignatura" aria-label="Nueva asignatura"><button class="main">Añadir</button></form></section>` +
      list.map(x => { const ts = topicsOf(x.id); return `<section style="border-top:8px solid ${esc(x.data.color)}"><h2>${esc(x.data.name)}</h2>
        <p>${ts.length} temas, ${ts.filter(t => t.data.phases.Estudiado).length} estudiados<br>Material preparado: ${prep(ts)}</p>
        <button data-a="open" data-id="${x.id}">Ver temas</button></section>`; }).join('');
  }
  const ts = topicsOf(s.id), rated = ts.filter(t => t.data.level);
  const shown = ts.filter(t => !filter || !t.data.phases[filter]);
  return `<section class="wide" style="border-top:8px solid ${esc(s.data.color)}"><div class="row"><button data-a="back">Volver</button><h2 class="grow">${esc(s.data.name)}</h2></div>
    <div class="row"><button data-a="rename" data-id="${s.id}">Renombrar</button><label>Color <input type="color" id="color" value="${esc(s.data.color)}"></label><button data-a="delsub" data-id="${s.id}">Eliminar</button></div>
    <p>Material preparado: ${prep(ts)}. Dominio medio: ${rated.length ? (rated.reduce((n, t) => n + t.data.level, 0) / rated.length).toFixed(1) + ' de 5' : 'sin valorar'}.<br>
    <small>${PHASES.map(p => `${p}: ${ts.filter(t => t.data.phases[p]).length}/${ts.length}`).join(', ')}</small></p>
    <form id="newtopic" class="row"><input class="grow" name="name" required placeholder="Nombre del tema (ej. 1. Diagnóstico)" aria-label="Nombre del tema"><input class="grow" name="pages" type="number" min="0" placeholder="Páginas" aria-label="Páginas"><button class="main">Añadir tema</button></form>
    <label class="row">Mostrar <select id="filter"><option value="">todos los temas</option>${PHASES.map(p => `<option value="${p}" ${filter === p ? 'selected' : ''}>pendientes de: ${p}</option>`).join('')}</select></label></section>` +
    `<section class="wide"><div class="tabla"><table><thead><tr><th>Tema</th><th>Págs.</th>${PHASES.map(p => `<th>${p}</th>`).join('')}<th>Dominio</th><th></th></tr></thead><tbody>` +
    shown.map(t => `<tr><th><button data-a="rename" data-id="${t.id}" title="Renombrar">${esc(t.data.name)}</button></th><td>${esc(t.data.pages)}</td>
      ${PHASES.map(p => { const d = t.data.phases[p]; return `<td><button class="${d ? 'main' : ''}" aria-pressed="${!!d}" aria-label="${p}" data-a="phase" data-id="${t.id}" data-p="${p}">${d ? `✓<small>${d.slice(8)}/${d.slice(5, 7)}</small>` : ''}</button></td>`; }).join('')}
      <td><select data-level="${t.id}" aria-label="Dominio"><option value="0">–</option>${[1,2,3,4,5].map(n => `<option ${t.data.level === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
      <td><button data-a="deltopic" data-id="${t.id}" aria-label="Eliminar tema">✕</button></td></tr>`).join('') +
    `</tbody></table></div></section>`;
}

let psub = '', ptopic = '', audio, closing = false;
const days = d => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
const exams = () => all('exam').sort((a, b) => a.data.date.localeCompare(b.data.date));
const subName = id => get(id).name || 'Sin asignatura';
const opts = (list, sel, empty) => `<option value="">${empty}</option>` + list.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.data.name)}</option>`).join('');
const hours = logs => { const m = logs.reduce((a, l) => a + l.data.min, 0); return `${Math.floor(m / 60)} h ${m % 60} min`; };
const remaining = t => t.end ? Math.max(0, t.end - Date.now()) : t.left || 0;
const clock = ms => { const n = Math.ceil(ms / 1000); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };

function examView() {
  return `<section class="wide"><h2>Nuevo examen</h2><form id="newexam" class="row">
    <select name="sub" required aria-label="Asignatura">${opts(all('subject'), '', 'Asignatura')}</select><input class="grow" type="date" name="date" required aria-label="Fecha"><input type="time" name="time" aria-label="Hora" style="width:auto">
    <input class="grow" name="place" placeholder="Lugar" aria-label="Lugar"><select name="type" aria-label="Tipo">${['Test','Desarrollo','Oral','Práctico','Otro'].map(x => `<option>${x}</option>`).join('')}</select>
    <input class="grow" type="number" step="0.1" min="0" max="10" name="target" placeholder="Nota objetivo" aria-label="Nota objetivo"><button class="main">Añadir examen</button></form></section>` +
    (exams().map(x => { const e = x.data, n = days(e.date), ts = topicsOf(e.sub), left = ts.filter(t => !t.data.phases.Estudiado), pages = left.reduce((a, t) => a + (+t.data.pages || 0), 0);
      return `<section><h2>${esc(subName(e.sub))}</h2><p><b>${n > 1 ? `Faltan ${n} días` : n === 1 ? 'Es mañana' : n === 0 ? 'Es hoy' : 'Ya pasado'}</b><br>${e.date.split('-').reverse().join('/')} ${esc(e.time)} ${esc(e.place)} (${esc(e.type)})${e.target ? '. Objetivo: ' + esc(e.target) : ''}</p>
      <p>${ts.length ? `${left.length} temas y ${pages} páginas por estudiar. ${n > 0 && left.length ? `Unos ${Math.ceil(left.length / n)} temas o ${Math.ceil(pages / n)} páginas al día.` : ''}` : 'Añade temas a la asignatura para ver el ritmo diario.'}</p>
      <div class="row"><input class="grow" type="number" step="0.01" min="0" max="10" data-grade="${x.id}" value="${esc(e.grade)}" placeholder="Nota obtenida" aria-label="Nota obtenida"><button data-a="delexam" data-id="${x.id}">Eliminar</button></div></section>`; }).join(''));
}

function pomoView() {
  const t = get('timer'), cfg = get('pomo', {focus:25, rest:5}), running = !!t.end, paused = !t.end && t.phase === 'focus';
  const logs = all('log'), d = today(), week = logs.filter(l => { const n = days(l.data.date); return n <= 0 && n > -7; });
  const idle = !t.phase;
  return `<section class="wide" style="text-align:center"><h2>${t.phase === 'break' ? 'Descanso' : 'Concentración'}</h2>
    <div class="clock">${clock(idle ? cfg.focus * 60000 : remaining(t))}</div>
    <div class="row" style="justify-content:center">${idle ? '<button class="main" data-a="pstart">Empezar</button>' : `<button class="main" data-a="${running ? 'ppause' : 'presume'}">${running ? 'Pausar' : 'Seguir'}</button>
      ${running || paused ? (t.phase === 'focus' ? '<button data-a="pend">Terminar y guardar</button>' : '') : ''}<button data-a="pcancel">${t.phase === 'break' ? 'Saltar descanso' : 'Descartar'}</button>`}</div></section>
    <section><h2>Qué voy a estudiar</h2><div class="row"><select class="grow" id="psub" aria-label="Asignatura">${opts(all('subject'), psub, 'Asignatura')}</select>
      <select class="grow" id="ptopic" aria-label="Tema">${opts(topicsOf(psub), ptopic, 'Tema')}</select></div>
      <div class="row"><label>Estudio (min) <input type="number" min="1" max="180" id="pfocus" value="${cfg.focus}"></label><label>Descanso (min) <input type="number" min="1" max="60" id="prest" value="${cfg.rest}"></label></div>
      <p><small>¿Has estudiado sin el temporizador? Apunta aquí los minutos para que sumen.</small></p><form id="manual" class="row"><input class="grow" type="number" min="1" name="min" required placeholder="Minutos estudiados" aria-label="Minutos estudiados sin temporizador"><button>Sumar</button></form></section>
    <section><h2>Horas de estudio</h2><p>Hoy: ${hours(logs.filter(l => l.data.date === d))} (${logs.filter(l => l.data.date === d && l.data.pomo).length} pomodoros)<br>Últimos 7 días: ${hours(week)}<br>Total: ${hours(logs)}</p>
      <ul>${all('subject').map(x => `<li><span>${esc(x.data.name)}</span>${hours(logs.filter(l => l.data.sub === x.id))}</li>`).join('')}</ul></section>`;
}

const addLog = (id, min, pomo, sub, topic) => put(id, 'log', {date: today(), min, pomo, sub, topic});
function beep() {
  if (!audio) return;
  [523.25, 659.25, 783.99].forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * .35;
    o.frequency.value = f; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.18, at + .05); g.gain.exponentialRampToValueAtTime(.001, at + 1.6);
    o.start(at); o.stop(at + 1.7);
  });
}
function finish(min) {
  const t = get('timer'), cfg = get('pomo', {focus:25, rest:5});
  if (min) addLog('log:' + t.start, min, min >= t.mins, t.sub, t.topic);
  put('timer', 'timer', {phase:'break', left: cfg.rest * 60000});
}
setInterval(() => {
  if (!user || closing) return;
  const t = get('timer'), ms = remaining(t);
  document.querySelectorAll('.clock').forEach(c => { if (t.phase) c.textContent = clock(ms); });
  document.querySelectorAll('.clock2').forEach(c => c.textContent = clock(ms));
  if (!t.end || ms > 0) return;
  closing = true;
  beep();
  try { if (Notification.permission === 'granted') new Notification(t.phase === 'focus' ? 'Pomodoro terminado' : 'Fin del descanso'); } catch {}
  if (t.phase === 'focus') finish(Date.now() - t.end < 300000 || confirm('El temporizador terminó hace rato. ¿Cuento la sesión como estudiada?') ? t.mins : 0);
  else put('timer', 'timer', {});
  closing = false;
}, 1000);

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, t = get('timer'), cfg = get('pomo', {focus:25, rest:5});
  if (a === 'examenes' || a === 'pomodoro') { view = a; render(); scrollTo(0, 0); }
  if (a === 'delexam' && confirm('¿Eliminar este examen?')) put(b.dataset.id, 'exam', items[b.dataset.id].data, true);
  if (a === 'pstart' || a === 'presume') {
    audio ||= new AudioContext(); audio.resume();
    if (window.Notification?.permission === 'default') Notification.requestPermission();
    navigator.wakeLock?.request('screen').catch(() => {});
  }
  if (a === 'pstart') put('timer', 'timer', {phase:'focus', mins: cfg.focus, end: Date.now() + cfg.focus * 60000, start: Date.now(), sub: psub, topic: ptopic});
  if (a === 'ppause') put('timer', 'timer', {...t, end: null, left: remaining(t)});
  if (a === 'presume') put('timer', 'timer', {...t, end: Date.now() + t.left});
  if (a === 'pend') finish(Math.floor((t.mins * 60000 - remaining(t)) / 60000));
  if (a === 'pcancel') put('timer', 'timer', {});
});
app.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'psub') { psub = el.value; ptopic = ''; render(); }
  if (el.id === 'ptopic') ptopic = el.value;
  if ((el.id === 'pfocus' || el.id === 'prest') && el.value > 0) put('pomo', 'pomo', {...get('pomo', {focus:25, rest:5}), [el.id === 'pfocus' ? 'focus' : 'rest']: +el.value});
  if (el.dataset.grade && el.validity.valid) put(el.dataset.grade, 'exam', {...items[el.dataset.grade].data, grade: el.value});
});
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'newexam') put(crypto.randomUUID(), 'exam', f);
  if (e.target.id === 'manual') addLog(crypto.randomUUID(), +f.min, false, psub, ptopic);
});

let month = '', day = '';
const HABITS = [['agua','Beber 2 litros de agua'],['pasos','Caminar 10.000 pasos'],['estudio','Estudiar o algo de clase'],['ducha','Ducharme'],['cuarto','Habitación recogida'],['deporte','Hacer deporte'],['leer','Leer'],['versiculo','Leer un versículo'],['acto','Hacer un buen acto'],['colada','Hacer la colada (semanal)']];
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const weekday = d => (new Date(d).getUTCDay() + 6) % 7;
const es = d => d.split('-').reverse().join('/');
function done(h, d) {
  const cfg = get('settings', {water:2000, steps:10000});
  if (get(`check:${h.id}:${d}`).ok) return true;
  if (h.id === 'habit:agua') return all('water').filter(w => w.data.date === d).reduce((a, w) => a + w.data.ml, 0) >= cfg.water;
  if (h.id === 'habit:pasos') return (get('steps:' + d).n || 0) >= cfg.steps;
  if (h.id === 'habit:estudio') return all('log').some(l => l.data.date === d) || all('clinical').some(l => l.data.date === d);
  if (h.id === 'habit:leer') return all('reading').some(l => l.data.date === d && ((+l.data.pages || 0) > 0 || (+l.data.min || 0) > 0));
  if (h.id === 'habit:deporte') return [...all('run'), ...all('gym')].some(x => x.data.date === d);
  if (h.id === 'habit:versiculo' || h.id === 'habit:acto') return all('diary').some(x => x.data.date === d && x.data.type === (h.id === 'habit:acto' ? 'acto' : 'biblia'));
  return false;
}
function streak(h) {
  let d = done(h, today()) ? today() : addDays(today(), -1), n = 0;
  while (n < 3650 && done(h, d)) { n++; d = addDays(d, -1); }
  return n;
}

function habitView() {
  const list = all('habit').sort((a, b) => a.data.order - b.data.order), mon = addDays(today(), -weekday(today()));
  const week = Array.from({length:7}, (_, i) => addDays(mon, i));
  const hoy = `<section class="wide"><h2>Hoy</h2><small>Toca lo que ya hayas hecho.</small>${list.length ? '' : '<div class="row"><button class="main" data-a="hseed">Empezar con mis hábitos</button></div>'}
    <ul>${list.map(h => `<li class="${done(h, today()) ? 'done' : ''}"><button class="${done(h, today()) ? 'main' : ''}" aria-pressed="${done(h, today())}" aria-label="${esc(h.data.name)}" data-a="check" data-id="${h.id}" data-d="${today()}">${done(h, today()) ? '✓' : '○'}</button><span>${esc(h.data.name)}</span></li>`).join('')}</ul></section>`;
  return hoy + `<section class="wide"><h2>Mi semana</h2><small>Resumen de lunes a domingo. Puedes marcar días anteriores.</small>
    <div class="tabla"><table><thead><tr><th>Hábito</th>${['L','M','X','J','V','S','D'].map((l, i) => `<th>${l}<br>${+week[i].slice(8)}</th>`).join('')}<th>Semana</th><th></th></tr></thead><tbody>
    ${list.map(h => { const n = week.filter(d => done(h, d)).length, w = h.data.weekly; return `<tr><th>${esc(h.data.name)}<br><small>${w ? 'una vez por semana' : 'racha: ' + streak(h)}</small></th>
      ${week.map(d => `<td><button class="${done(h, d) ? 'main' : ''}" aria-pressed="${done(h, d)}" aria-label="${es(d)}" data-a="check" data-id="${h.id}" data-d="${d}" ${d > today() ? 'disabled' : ''}>${done(h, d) ? '✓' : ''}</button></td>`).join('')}
      <td>${w ? (n ? 'Hecha' : 'Pendiente') : n + '/7'}</td><td><button data-a="delhabit" data-id="${h.id}" aria-label="Eliminar hábito">✕</button></td></tr>`; }).join('')}</tbody></table></div>
    <form id="newhabit" class="row"><input class="grow" name="name" required placeholder="Nuevo hábito" aria-label="Nuevo hábito"><label><input type="checkbox" name="weekly" style="width:auto"> Semanal</label><button class="main">Añadir</button></form>
    <small>Agua, pasos, estudio, deporte, lectura, Biblia y buenos actos se actualizan con sus registros vinculados.</small></section>`;
}

const entries = d => [
  ...all('event').filter(x => x.data.date === d).map(x => ({id: x.id, text: x.data.title, time: x.data.time, tag: x.data.cat})),
  ...all('exam').filter(x => x.data.date === d).map(x => ({text: 'Examen: ' + subName(x.data.sub), time: x.data.time, tag: 'Examen'})),
  ...all('race').filter(x => x.data.date === d).map(x => ({text: x.data.name, tag: 'Carrera'})),
  ...all('run').filter(x => x.data.date === d).map(x => ({text: 'Running ' + x.data.km + ' km', tag: 'Deporte'})),
  ...all('task').filter(x => x.data.date === d).map(x => ({text: (x.data.done ? '✓ ' : '') + x.data.title, tag: 'Tarea'}))
].sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

function calView() {
  day ||= today(); month ||= day.slice(0, 7);
  const first = month + '-01', start = addDays(first, -weekday(first));
  const cells = Array.from({length:42}, (_, i) => addDays(start, i));
  const name = new Intl.DateTimeFormat('es-ES', {month:'long', year:'numeric', timeZone:'UTC'}).format(new Date(first));
  return `<section class="wide"><div class="row"><button data-a="mprev" aria-label="Mes anterior">‹</button><h2 class="grow" style="text-align:center">${name}</h2><button data-a="mnext" aria-label="Mes siguiente">›</button></div>
    <div class="cal">${['L','M','X','J','V','S','D'].map(l => `<b>${l}</b>`).join('')}${cells.map(d => { const e = entries(d); return `<button data-a="day" data-d="${d}" class="${d === day ? 'sel' : ''} ${d.startsWith(month) ? '' : 'out'} ${d === today() ? 'now' : ''}" aria-label="${es(d)}, ${e.length} elementos">${+d.slice(8)}${e.slice(0, 2).map(x => `<small class="${x.tag === 'Examen' ? 'ex' : ''}">${esc(x.text)}</small>`).join('')}${e.length > 2 ? `<small>+${e.length - 2}</small>` : ''}</button>`; }).join('')}</div></section>
    <section class="wide"><h2>${es(day)}</h2><ul>${entries(day).map(x => `<li><span>${esc(x.time)} ${esc(x.text)} <small>${esc(x.tag)}</small></span>${x.id ? `<button data-a="delevent" data-id="${x.id}" aria-label="Eliminar evento">✕</button>` : ''}</li>`).join('') || '<li><small>Nada programado.</small></li>'}</ul>
    <form id="newevent" class="row"><input class="grow" name="title" required placeholder="Nuevo evento" aria-label="Nuevo evento"><input type="time" name="time" aria-label="Hora" style="width:auto"><select name="cat" aria-label="Categoría">${['Clase','Prácticas','Estudio','Deporte','Cita','Plan personal','Cumpleaños','Otro'].map(c => `<option>${c}</option>`).join('')}</select><button class="main">Añadir</button></form></section>`;
}

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id, d = b.dataset.d;
  if (a === 'habitos' || a === 'calendario') { view = a; render(); scrollTo(0, 0); }
  if (a === 'hseed') HABITS.forEach(([k, name], i) => put('habit:' + k, 'habit', {name, order: i, weekly: k === 'colada'}));
  if (a === 'check') put(`check:${id}:${d}`, 'check', {ok: !get(`check:${id}:${d}`).ok});
  if (a === 'delhabit' && confirm('¿Eliminar este hábito?')) put(id, 'habit', items[id].data, true);
  if (a === 'delevent' && confirm('¿Eliminar este evento?')) put(id, 'event', items[id].data, true);
  if (a === 'day') { day = d; month = d.slice(0, 7); render(); }
  if (a === 'mprev' || a === 'mnext') { month = addDays(month + '-15', a === 'mprev' ? -30 : 30).slice(0, 7); day = month + '-01'; render(); }
});
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'newhabit') put(crypto.randomUUID(), 'habit', {name: f.name, weekly: !!f.weekly, order: Date.now()});
  if (e.target.id === 'newevent') put(crypto.randomUUID(), 'event', {...f, date: day});
});

let gymEx = '';
const byDate = kind => all(kind).sort((a, b) => b.data.date.localeCompare(a.data.date));
const km = list => list.reduce((a, r) => a + r.data.km, 0).toFixed(1).replace('.', ',') + ' km';
const pace = (min, k) => { const t = Math.round(min * 60 / k); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min/km`; };
const del = (id, label = 'Eliminar') => `<button data-a="delsport" data-id="${id}" aria-label="${label}">✕</button>`;

function sportView() {
  const runs = byDate('run'), sets = byDate('gym'), t = today(), mon = addDays(t, -weekday(t));
  const since = d => runs.filter(r => r.data.date >= d && r.data.date <= t);
  const marks = [['1 km', 1], ['5 km', 5], ['10 km', 10], ['Media maratón', 21.1], ['Maratón', 42.2]].map(([n, k]) => {
    const best = runs.filter(r => Math.abs(r.data.km - k) < .01).sort((a, b) => a.data.min - b.data.min)[0];
    return `<li><span>${n}</span>${best ? clock(best.data.min * 60000) : 'sin marca'}</li>`; }).join('');
  const names = [...new Set(sets.map(x => x.data.ex))].sort();
  const last = sets.find(x => x.data.ex === gymEx && x.data.date < t);
  const mine = sets.filter(x => x.data.date === t);
  return `<section class="wide"><h2>Resumen</h2><p>Esta semana: ${km(since(mon))}. Este mes: ${km(since(t.slice(0, 7)))}. Este año: ${km(since(t.slice(0, 4)))}.<br>Carreras o rodajes: ${runs.length}. Días de gimnasio: ${new Set(sets.map(x => x.data.date)).size}.</p></section>
  <section><h2>Registrar running</h2><form id="newrun" class="row"><input class="grow" type="date" name="date" value="${t}" max="${t}" required aria-label="Fecha">
    <input class="grow" type="number" step="0.01" min="0.1" name="km" required placeholder="Kilómetros" aria-label="Kilómetros"><input class="grow" type="number" step="0.01" min="1" name="min" required placeholder="Minutos (27,5 = 27:30)" aria-label="Minutos">
    <select name="type" aria-label="Tipo">${['Rodaje suave','Tirada larga','Series','Fartlek','Ritmo','Carrera','Recuperación','Otro'].map(x => `<option>${x}</option>`).join('')}</select><input class="grow" name="note" placeholder="Sensaciones" aria-label="Sensaciones"><button class="main">Guardar</button></form>
    <ul>${runs.slice(0, 8).map(r => `<li><span>${es(r.data.date)} ${String(r.data.km).replace('.', ',')} km, ${pace(r.data.min, r.data.km)} <small>${esc(r.data.type)} ${esc(r.data.note)}</small></span>${del(r.id)}</li>`).join('')}</ul></section>
  <section><h2>Gimnasio de hoy</h2><div class="row">${all('routine').map(r => `<button data-a="routine" data-id="${r.id}">${esc(r.data.name)}</button>${del(r.id, 'Eliminar rutina')}`).join('')}</div>
    ${(all('routine').find(r => r.data.name === routineName)?.data.ex || []).map(x => `<button data-a="pick" data-x="${esc(x)}">${mine.some(m => m.data.ex === x) ? '✓ ' : ''}${esc(x)}</button>`).join(' ')}
    <form id="newgym" class="row"><input class="grow" id="gymex" name="ex" list="exs" required placeholder="Ejercicio" aria-label="Ejercicio" value="${esc(gymEx)}"><datalist id="exs">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <input class="grow" name="sets" required placeholder="Series: 10x40, 8x45 (reps x kg)" aria-label="Series"><button class="main">Añadir</button></form>
    ${last ? `<small>La última vez (${es(last.data.date)}): ${esc(last.data.sets)}</small>` : ''}
    <ul>${mine.map(x => `<li><span>${esc(x.data.ex)} <small>${esc(x.data.sets)}</small></span>${del(x.id)}</li>`).join('')}</ul>
    ${mine.length ? '<button data-a="saveroutine">Guardar lo de hoy como rutina</button>' : ''}
    <ul>${sets.filter(x => x.data.date < t).slice(0, 8).map(x => `<li><span>${es(x.data.date)} ${esc(x.data.ex)} <small>${esc(x.data.sets)}</small></span>${del(x.id)}</li>`).join('')}</ul></section>
  <section><h2>Marcas personales</h2><ul>${marks}<li><span>Mayor distancia</span>${runs.length ? Math.max(...runs.map(r => r.data.km)) + ' km' : 'sin marca'}</li></ul></section>
  <section><h2>Próximas carreras</h2><form id="newrace" class="row"><input class="grow" name="name" required placeholder="Nombre" aria-label="Nombre"><input class="grow" type="date" name="date" required aria-label="Fecha"><input class="grow" name="goal" placeholder="Distancia y objetivo" aria-label="Distancia y objetivo"><button class="main">Añadir</button></form>
    <ul>${all('race').sort((a, b) => a.data.date.localeCompare(b.data.date)).map(r => `<li><span>${esc(r.data.name)} <small>${es(r.data.date)} ${esc(r.data.goal)}${days(r.data.date) >= 0 ? `, faltan ${days(r.data.date)} días` : ''}</small></span>${del(r.id)}</li>`).join('')}</ul></section>`;
}
let routineName = '';

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, r = items[b.dataset.id];
  if (a === 'deporte') { view = a; render(); scrollTo(0, 0); }
  if (a === 'delsport' && confirm('¿Eliminar?')) put(r.id, r.kind, r.data, true);
  if (a === 'routine') { routineName = r.data.name; render(); }
  if (a === 'pick') { gymEx = b.dataset.x; render(); }
  if (a === 'saveroutine') { const name = prompt('Nombre de la rutina (ej. Tren inferior)')?.trim(); if (name) put(crypto.randomUUID(), 'routine', {name, ex: [...new Set(all('gym').filter(x => x.data.date === today()).map(x => x.data.ex))]}); }
});
app.addEventListener('change', e => { if (e.target.id === 'gymex') { gymEx = e.target.value.trim(); } });
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'newrun') put(crypto.randomUUID(), 'run', {...f, km: +f.km, min: +f.min});
  if (e.target.id === 'newgym') { gymEx = ''; put(crypto.randomUUID(), 'gym', {date: today(), ex: f.ex.trim(), sets: f.sets}); }
  if (e.target.id === 'newrace') put(crypto.randomUUID(), 'race', f);
});

const GOALS = [
  ['Conducir con soltura y seguridad', ['Conducir regularmente','Practicar aparcamiento','Conducir sola cuando sea apropiado','Practicar trayectos nuevos','Ganar confianza','Mejorar la conducción por ciudad','Mejorar la conducción por carretera']],
  ['Cumplir mis objetivos deportivos', ['Mantener la constancia','Mejorar la resistencia','Mejorar mis marcas de running','Ganar fuerza','Ir al gimnasio regularmente','Participar en carreras','Respetar los descansos']],
  ['Aprobar mis exámenes', ['Preparar los apuntes','Estudiar los temas','Realizar flashcards','Completar repasos','Realizar tests','Cumplir la planificación','Aprobar las asignaturas']],
  ['Aprender en mis prácticas clínicas', ['Ganar autonomía','Mejorar mis habilidades clínicas','Resolver dudas','Registrar lo aprendido','Mejorar mi confianza','Aprender de mis errores','Identificar procedimientos que practicar']],
  ['Crecimiento personal y espiritual', ['Leer regularmente','Reflexionar sobre la Biblia','Realizar buenos actos','Mejorar mi disciplina','Ser más organizada','Mantener hábitos saludables','Disfrutar del proceso']]];

function goalView() {
  const list = all('goal').sort((a, b) => a.data.order - b.data.order);
  return `<section class="wide"><h2>Mi visión de 2027</h2>${list.length ? '' : '<button class="main" data-a="gseed">Empezar con mis objetivos</button>'}
    <form id="newgoal" class="row"><input class="grow" name="name" required placeholder="Nuevo objetivo" aria-label="Nuevo objetivo"><input class="grow" type="date" name="date" aria-label="Fecha límite (opcional)"><button class="main">Añadir</button></form></section>` +
    list.map(g => { const st = g.data.steps, n = st.filter(x => x.ok).length; return `<section><h2>${esc(g.data.name)}</h2>
      <progress max="${st.length || 1}" value="${n}"></progress><small>${st.length ? `${n} de ${st.length} pasos` : 'Añade pasos para ver el avance'}${g.data.date ? `. Fecha límite: ${es(g.data.date)}` : ''}</small>
      ${personalGoalInfo(g)}
      <ul>${st.map((x, i) => `<li class="${x.ok ? 'done' : ''}"><button data-a="gtick" data-id="${g.id}" data-i="${i}" aria-pressed="${x.ok}" aria-label="Completar o deshacer">${x.ok ? '✓' : '○'}</button><span>${esc(x.t)}</span><button data-a="gdelstep" data-id="${g.id}" data-i="${i}" aria-label="Eliminar paso">✕</button></li>`).join('')}</ul>
      <form data-goal="${g.id}" class="row"><input class="grow" name="t" required placeholder="Nuevo paso para lograrlo" aria-label="Nuevo paso"><button>Añadir</button></form>
      <textarea data-note="${g.id}" rows="2" placeholder="Por qué me importa y cómo voy" aria-label="Motivación y notas">${esc(g.data.note)}</textarea>
      <div class="row"><button data-a="gname" data-id="${g.id}">Renombrar</button><button data-a="gdel" data-id="${g.id}">Eliminar</button></div></section>`; }).join('');
}

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, g = items[b.dataset.id], i = +b.dataset.i;
  if (a === 'objetivos') { view = a; render(); scrollTo(0, 0); }
  if (a === 'gseed') GOALS.forEach(([name, st], k) => put('goal:' + k, 'goal', {name, order: k, steps: st.map(t => ({t, ok: false}))}));
  if (a === 'gtick') put(g.id, 'goal', {...g.data, steps: g.data.steps.map((x, k) => k === i ? {...x, ok: !x.ok} : x)});
  if (a === 'gdelstep' && confirm('¿Eliminar este paso?')) put(g.id, 'goal', {...g.data, steps: g.data.steps.filter((x, k) => k !== i)});
  if (a === 'gname') { const name = prompt('Nuevo nombre', g.data.name)?.trim(); if (name) put(g.id, 'goal', {...g.data, name}); }
  if (a === 'gdel' && confirm('¿Eliminar este objetivo?')) put(g.id, 'goal', g.data, true);
});
app.addEventListener('change', e => { const id = e.target.dataset.note; if (id) put(id, 'goal', {...items[id].data, note: e.target.value}); });
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target)), id = e.target.dataset.goal;
  if (id) put(id, 'goal', {...items[id].data, steps: [...items[id].data.steps, {t: f.t, ok: false}]});
  if (e.target.id === 'newgoal') put(crypto.randomUUID(), 'goal', {...f, order: Date.now(), steps: []});
});

let dtab = 'personal', dsearch = '';
const DIARY = {
  personal: ['Diario', ['Título','Qué ha ocurrido hoy','Qué he aprendido','Qué agradezco','Qué me preocupa','Qué he hecho bien','Qué quiero mejorar','Qué espero de mañana']],
  biblia: ['Biblia', ['Referencia','Versículo','Cómo lo interpreto','Qué me enseña','Cómo puedo aplicarlo','Reflexión','Tema']],
  acto: ['Buenos actos', ['Qué he hecho','Qué me ha motivado','Qué he aprendido','Cómo me he sentido']]};

function diaryView() {
  const fields = DIARY[dtab][1];
  const list = byDate('diary').filter(x => x.data.type === dtab && JSON.stringify(x.data.f).toLowerCase().includes(dsearch.toLowerCase()));
  return `<section class="wide"><h2>Escribir · ${esc(DIARY[dtab][0])}</h2><small>Rellena solo lo que quieras.</small><form id="newdiary">
      <input type="date" name="date" value="${today()}" max="${today()}" required aria-label="Fecha">
      ${fields.map((l, i) => `<textarea name="f${i}" rows="${i && dtab !== 'acto' ? 2 : 1}" placeholder="${l}" aria-label="${l}" ${dtab === 'acto' && !i ? 'required' : ''}></textarea>`).join('')}
      <div class="row"><button class="main">Guardar</button></div></form></section>
    <section class="wide"><h2>Anteriores</h2><input id="dsearch" type="search" placeholder="Buscar y pulsar Enter" aria-label="Buscar" value="${esc(dsearch)}">
      <ul>${list.map(x => `<li><span><small>${es(x.data.date)}</small><br>${fields.map((l, i) => x.data.f[i] ? `<b>${l}:</b> ${esc(x.data.f[i])}<br>` : '').join('')}</span>
      <button data-a="dfav" data-id="${x.id}" aria-pressed="${!!x.data.fav}" aria-label="Favorita">${x.data.fav ? '★' : '☆'}</button><button data-a="ddel" data-id="${x.id}" aria-label="Eliminar">✕</button></li>`).join('') || '<li><small>Nada todavía.</small></li>'}</ul></section>`;
}

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, x = items[b.dataset.id];
  if (a === 'diario') { view = a; render(); scrollTo(0, 0); }
  if (a === 'dtab') { dtab = b.dataset.k; dsearch = ''; render(); }
  if (a === 'dfav') put(x.id, 'diary', {...x.data, fav: !x.data.fav});
  if (a === 'ddel' && confirm('¿Eliminar esta entrada?')) put(x.id, 'diary', x.data, true);
});
app.addEventListener('change', e => { if (e.target.id === 'dsearch') { dsearch = e.target.value; render(); } });
app.addEventListener('submit', e => {
  if (e.target.id !== 'newdiary') return;
  const v = Object.fromEntries(new FormData(e.target)), f = DIARY[dtab][1].map((l, i) => v['f' + i].trim());
  if (f.some(Boolean)) put(crypto.randomUUID(), 'diary', {type: dtab, date: v.date, f});
});

// Vida personal: registros independientes que reutilizan records y put().
const PERSONAL_TABS = [['personal','Diario'],['biblia','Biblia'],['acto','Buenos actos'],['lecturas','Lecturas'],['clinica','Prácticas clínicas'],['conduccion','Conducción']];
let personalTab = 'personal', personalEdit = {}, bookFilter = 'todos', practiceFilter = '', driveFilter = '';
const BOOK_STATES = ['Quiero leer','Leyendo','Pausado','Terminado','Abandonado'];
const SPECIALTIES = ['Periodoncia','Prótesis','Endodoncia','Odontología restauradora','Ortodoncia','Odontopediatría','Cirugía oral','Patología médica bucal','Otra'];
const COMPETENCE = ['Observado','Realizado con ayuda','Realizado con supervisión','Realizado con mayor autonomía','Necesito seguir practicando'];
const DRIVE_TYPES = ['Ciudad','Carretera','Autovía / autopista','Mixto','Otro'];
const DRIVE_SKILLS = ['Aparcamiento','Rotondas','Incorporaciones','Cambio de carril','Conducción por ciudad','Carretera','Autovía / autopista','Trayecto nuevo','Conducción nocturna','Maniobras'];
const currentYear = () => today().slice(0, 4);
const inYear = x => typeof x === 'string' && x.startsWith(currentYear() + '-');
const inMonth = x => typeof x === 'string' && x.startsWith(today().slice(0, 7) + '-');
const sum = (rs, key) => rs.reduce((acc,r) => acc + (Number(r.data[key]) || 0), 0);
const decimalES = n => new Intl.NumberFormat('es-ES', {maximumFractionDigits:2}).format(n);
const pText = (f, name, label, required = false) => `<label>${label}<input name="${name}" value="${esc(f[name])}" ${required ? 'required' : ''} maxlength="250"></label>`;
const pArea = (f, name, label, rows = 2) => `<label>${label}<textarea name="${name}" rows="${rows}" maxlength="10000">${esc(f[name])}</textarea></label>`;
const pNum = (f, name, label, min = 0, max = 100000, step = 1, required = false) => `<label>${label}<input type="number" name="${name}" min="${min}" max="${max}" step="${step}" value="${esc(f[name])}" ${required ? 'required' : ''}></label>`;
const pDate = (f, name, label, required = false, pastOnly = true) => `<label>${label}<input type="date" name="${name}" value="${esc(f[name])}" ${pastOnly ? `max="${today()}"` : ''} ${required ? 'required' : ''}></label>`;
const pSelect = (f, name, label, options, required = false, placeholder = 'Sin especificar') => `<label>${label}<select name="${name}" ${required ? 'required' : ''}>${placeholder ? `<option value="">${esc(placeholder)}</option>` : ''}${options.map(x => `<option value="${esc(x)}" ${f[name] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
const pLine = (label, value) => (value === '' || value === undefined || value === null) ? '' : `<div><b>${label}:</b> ${esc(value)}</div>`;
const pEditing = kind => {const r = items[personalEdit[kind]]; return r && !r.deleted && r.kind === kind ? r : null;};
const pFormEnd = (kind, edit) => `<div class="row"><button class="main" type="submit">${edit ? 'Guardar cambios' : 'Guardar'}</button>${edit ? `<button type="button" data-a="p-cancel" data-kind="${kind}">Cancelar edición</button>` : ''}</div>`;
const pButtons = r => `<button type="button" data-a="p-edit" data-id="${esc(r.id)}">Editar</button><button type="button" data-a="p-delete" data-id="${esc(r.id)}" aria-label="Eliminar registro">✕</button>`;
const pEmpty = text => `<p><small>${esc(text)}</small></p>`;
const pDateOK = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') && Number.isFinite(Date.parse(date)) && new Date(Date.parse(date)).toISOString().slice(0,10) === date && date <= today();
const pFinite = (value,min,max,integer=false) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max && (!integer || Number.isInteger(Number(value)));
const pOptional = (value,min,max,integer=false) => value === '' || pFinite(value,min,max,integer);
const pConf = f => pSelect({...f, confidence: String(f.confidence ?? '')}, 'confidence','Confianza (1 a 5)', ['1','2','3','4','5']);
const pSave = (kind, data) => {const id = pEditing(kind)?.id || crypto.randomUUID(); delete personalEdit[kind]; put(id, kind, data);};
const orderedBooks = () => all('book').sort((a,b) => a.data.title.localeCompare(b.data.title,'es'));
const readsFor = book => all('reading').filter(x => x.data.book === book);
const readProgress = (book, exclude = null) => (+book.data.base || 0) + sum(readsFor(book.id).filter(r => r.id !== exclude),'pages');
const activeReading = rs => rs.filter(x => (+x.data.pages || 0) > 0 || (+x.data.min || 0) > 0);
const timeText = min => `${Math.floor(min / 60)} h ${min % 60} min`;
const bookName = r => get(r.data.book).title || r.data.bookTitle || 'Libro';
const readingGoal = (label, actual, target) => `<p>${esc(label)}: <b>${decimalES(actual)}</b>${target > 0 ? ` / ${decimalES(target)}<br><progress max="${target}" value="${Math.min(actual,target)}" aria-label="${esc(label)}"></progress>` : ''}</p>`;
function readingsView() {
  const books = orderedBooks(), reads = byDate('reading'), thisMonth = reads.filter(r => inMonth(r.data.date)), thisYear = reads.filter(r => inYear(r.data.date));
  const finished = books.filter(b => b.data.status === 'Terminado' && inYear(b.data.finish));
  const targets = get('reading-config',{books:0, pages:0, minutes:0});
  const be = pEditing('book'), re = pEditing('reading');
  const b = be?.data || {status:'Quiero leer', base:0}, r = re?.data || {date:today(), book:books.find(x=>x.data.status==='Leyendo')?.id || ''};
  const statuses = ['todos',...BOOK_STATES];
  return `<section class="wide"><h2>Mis lecturas</h2><p><b>${finished.length}</b> libros terminados este año · <b>${decimalES(sum(thisMonth,'pages'))}</b> páginas este mes · <b>${timeText(sum(thisMonth,'min'))}</b> de lectura este mes</p>
      <p>${activeReading(thisYear).length ? `${new Set(activeReading(thisYear).map(x=>x.data.date)).size} días con lectura registrada en ${currentYear()}.` : 'Todavía no hay sesiones de lectura este año.'}</p></section>
    <section><h2>Objetivos de lectura de ${currentYear()}</h2>${readingGoal('Libros terminados',finished.length,+targets.books||0)}${readingGoal('Páginas leídas',sum(thisYear,'pages'),+targets.pages||0)}${readingGoal('Minutos de lectura',sum(thisYear,'min'),+targets.minutes||0)}
      <form id="personal-reading-goals">${pNum(targets,'books','Libros al año',0,1000)}${pNum(targets,'pages','Páginas al año',0,1000000)}${pNum(targets,'minutes','Minutos al año',0,525600)}<small>Deja 0 si no quieres fijar ese objetivo.</small><div class="row"><button class="main">Guardar objetivos</button></div></form></section>
    <section id="personal-reading-form"><h2>${re ? 'Editar sesión de lectura' : 'Registrar lectura'}</h2>${books.length ? `<form id="personal-reading">
      <label>Libro<select name="book" required><option value="">Elige un libro</option>${books.map(x=>`<option value="${esc(x.id)}" ${r.book===x.id?'selected':''}>${esc(x.data.title)}</option>`).join('')}</select></label>
      ${pDate(r,'date','Fecha',true)}${pNum(r,'pages','Páginas leídas en esta sesión',0,10000)}${pNum(r,'min','Minutos de lectura',0,1440)}${pArea(r,'note','Notas de la lectura')}${pFormEnd('reading',re)}</form><small>Con introducir páginas o minutos puedes registrar la sesión. Se marcará automáticamente el hábito Leer.</small>`:pEmpty('Añade primero un libro a tu biblioteca.')}</section>
    <section class="wide" id="personal-book-form"><h2>${be ? 'Editar libro' : 'Añadir libro'}</h2><form id="personal-book">
      <div class="row"><div class="grow">${pText(b,'title','Título',true)}</div><div class="grow">${pText(b,'author','Autor')}</div></div><div class="row"><div class="grow">${pText(b,'genre','Género')}</div><div class="grow">${pSelect(b,'status','Estado',BOOK_STATES,true,'')}</div></div>
      <div class="row"><div class="grow">${pNum(b,'total','Páginas totales (opcional)',1,100000)}</div><div class="grow">${pNum(b,'base','Páginas leídas antes de registrar sesiones',0,100000)}</div></div><small>El progreso suma esas páginas iniciales y todas las sesiones registradas. No anotes otra vez páginas que ya has registrado.</small>
      <div class="row"><div class="grow">${pDate(b,'start','Fecha de inicio')}</div><div class="grow">${pDate(b,'finish','Fecha de finalización')}</div><div class="grow">${pNum(b,'rating','Valoración (1–5)',1,5,0.5)}</div></div>
      <details><summary>Notas y frases favoritas</summary>${pArea(b,'notes','Notas y opinión')}${pArea(b,'quotes','Frases favoritas o referencias')}${pArea(b,'lessons','Enseñanzas')}</details>${pFormEnd('book',be)}</form></section>
    <section class="wide"><h2>Mi biblioteca</h2><label>Mostrar <select id="personal-book-filter">${statuses.map(x=>`<option value="${esc(x)}" ${bookFilter===x?'selected':''}>${x==='todos'?'Todos':esc(x)}</option>`).join('')}</select></label>
      ${books.filter(x=>bookFilter==='todos'||x.data.status===bookFilter).map(x=>{const v=x.data, p=readProgress(x); return `<article style="border-bottom:1px solid currentColor;padding:12px 0"><h3>${esc(v.title)}</h3><p>${esc(v.author)}${v.genre?' · '+esc(v.genre):''} · ${esc(v.status)}${v.rating?' · '+decimalES(+v.rating)+'/5':''}</p><p><b>${decimalES(p)}</b>${v.total?' de '+decimalES(+v.total):''} páginas${v.total?' · '+Math.round(p/+v.total*100)+'%':''}</p>${v.total?`<progress max="${+v.total}" value="${Math.min(p,+v.total)}" aria-label="Progreso del libro"></progress><small>${Math.max(0,+v.total-p)} páginas restantes</small>`:''}${pLine('Inicio',v.start?es(v.start):'')}${pLine('Finalizado',v.finish?es(v.finish):'')}
      ${v.notes||v.quotes||v.lessons?`<details><summary>Ver notas</summary>${pLine('Notas',v.notes)}${pLine('Frases',v.quotes)}${pLine('Enseñanzas',v.lessons)}</details>`:''}<div class="row">${pButtons(x)}${v.status!=='Terminado'?`<button data-a="p-finish-book" data-id="${esc(x.id)}">Marcar terminado</button>`:''}</div></article>`;}).join('') || pEmpty('No hay libros en esta vista.')}</section>
    <section class="wide"><h2>Historial de lectura</h2>${reads.length?`<ul>${reads.map(x=>`<li><span><b>${esc(bookName(x))}</b><br><small>${es(x.data.date)} · ${decimalES(+x.data.pages||0)} páginas · ${decimalES(+x.data.min||0)} min</small>${x.data.note?`<br>${esc(x.data.note)}`:''}</span>${pButtons(x)}</li>`).join('')}</ul>`:pEmpty('Aún no has registrado sesiones.')}</section>`;
}
function clinicView() {
  const list = byDate('clinical'), year = list.filter(x=>inYear(x.data.date)), edit = pEditing('clinical'), f = edit?.data || {date:today()};
  const groups = new Map();
  list.forEach(x=>{const a=x.data, k=`${a.specialty.toLocaleLowerCase('es')} | ${a.procedure.trim().toLocaleLowerCase('es')}`;if(!groups.has(k))groups.set(k,{latest:x,count:0}); groups.get(k).count++;});
  const labels = [['activities','Actividades realizadas'],['techniques','Técnicas practicadas'],['materials','Materiales utilizados'],['learned','Qué he aprendido'],['difficulty','Qué me ha resultado difícil'],['errors','Errores que quiero evitar'],['doubt','Dudas pendientes'],['review','Qué necesito repasar'],['improve','Qué quiero mejorar'],['note','Observaciones']];
  const offered = [...new Set([...SPECIALTIES,...list.map(x=>x.data.specialty), f.specialty].filter(Boolean))];
  return `<section class="wide"><h2>Mis prácticas clínicas</h2><p><b>${year.length}</b> registros este año · <b>${new Set(year.map(x=>x.data.date)).size}</b> días de prácticas · <b>${groups.size}</b> competencias registradas en total.</p><small>Diario de aprendizaje, no historia clínica. No anotes nombres, iniciales, fotografías, citas, números de historia ni información que identifique a pacientes. Registra solo técnicas y aprendizajes generales.</small></section>
  <section class="wide" id="personal-clinical-form"><h2>${edit?'Editar práctica':'Registrar práctica'}</h2><form id="personal-clinical">${pDate(f,'date','Fecha',true)}
    <label>Asignatura<select name="sub">${opts(all('subject'),f.sub,'Sin asignatura')}</select></label><div class="row"><div class="grow">${pSelect(f,'specialty','Especialidad',offered,true,'Elige una especialidad')}</div><div class="grow">${pText(f,'procedure','Procedimiento o competencia (sin datos de pacientes)',true)}</div></div>
    ${pText(f,'otherSpecialty','Si has elegido Otra, escribe la especialidad (opcional)')}${pSelect(f,'autonomy','Nivel de autonomía',COMPETENCE)}${pConf(f)}
    ${pArea(f,'learned','Qué he aprendido',3)}${pArea(f,'difficulty','Qué me ha resultado difícil')}${pArea(f,'doubt','Dudas pendientes')}
    <details><summary>Completar más información</summary>${labels.filter(([k])=>!['learned','difficulty','doubt'].includes(k)).map(([k,l])=>pArea(f,k,l)).join('')}</details>${pFormEnd('clinical',edit)}</form></section>
  <section class="wide"><h2>Competencias clínicas</h2>${groups.size?`<div class="tabla"><table><thead><tr><th>Especialidad / procedimiento</th><th>Registros</th><th>Última valoración</th></tr></thead><tbody>${[...groups.values()].map(g=>`<tr><th>${esc(g.latest.data.specialty)}<br><small>${esc(g.latest.data.procedure)}</small></th><td>${g.count}</td><td>${esc(g.latest.data.autonomy||'Sin valorar')}<br><small>${es(g.latest.data.date)}</small></td></tr>`).join('')}</tbody></table></div>`:pEmpty('Aquí verás las técnicas que vas practicando y tu última valoración de cada una.')}</section>
  <section class="wide"><h2>Historial de prácticas</h2><label>Filtrar por especialidad<select id="personal-practice-filter"><option value="">Todas</option>${offered.map(k=>`<option ${practiceFilter===k?'selected':''}>${esc(k)}</option>`).join('')}</select></label>
    ${list.filter(x=>!practiceFilter||x.data.specialty===practiceFilter).map(x=>{const v=x.data, linked=items['clinical-doubt:'+x.id];return `<article style="border-bottom:1px solid currentColor;padding:12px 0"><h3>${esc(v.procedure)}</h3><p>${es(v.date)} · ${esc(v.specialty)}${v.sub?' · '+esc(subName(v.sub)):''}</p>${pLine('Autonomía',v.autonomy)}${pLine('Confianza',v.confidence?`${v.confidence}/5`:'')}${labels.map(([k,l])=>pLine(l,v[k])).join('')}<div class="row">${pButtons(x)}${v.doubt?linked&&!linked.deleted?'<small>Duda añadida a tareas.</small>':`<button data-a="p-clinic-task" data-id="${esc(x.id)}">Añadir duda a tareas</button>`:''}</div></article>`;}).join('')||pEmpty('No hay prácticas en esta vista.')}</section>`;
}
function drivingView() {
  const list=byDate('driving'), year=list.filter(x=>inYear(x.data.date)), month=list.filter(x=>inMonth(x.data.date));
  const rated=year.filter(x=>+x.data.confidence>=1), latest=rated[0], e=pEditing('driving'), f=e?.data||{date:today(), skills:[]};
  const ratedSkills=DRIVE_SKILLS.map(k=>[k,year.filter(x=>x.data.skills?.includes(k)).length]).filter(x=>x[1]);
  return `<section class="wide"><h2>Conducir con soltura y seguridad</h2><p><b>${new Set(year.map(x=>x.data.date)).size}</b> días conduciendo este año · <b>${timeText(sum(year,'min'))}</b> · <b>${decimalES(sum(year,'km'))} km</b> registrados.</p><p>Este mes: ${month.length} trayectos · ${timeText(sum(month,'min'))}. Última confianza registrada este año: ${latest?`${latest.data.confidence}/5 (${es(latest.data.date)})`:'sin valorar'}.</p><small>Registra cada trayecto únicamente después de aparcar, nunca mientras conduces.</small></section>
    <section id="personal-driving-form"><h2>${e?'Editar trayecto':'Registrar trayecto'}</h2><form id="personal-driving">${pDate(f,'date','Fecha',true)}${pNum(f,'min','Duración (minutos)',1,1440,1,true)}${pNum(f,'km','Distancia aproximada (km)',0,2000,0.1)}${pSelect(f,'route','Tipo de trayecto',DRIVE_TYPES,true,'Elige el tipo')}${pSelect(f,'company','¿Iba sola o acompañada?',['Sola','Acompañada'])}${pConf(f)}<details ${e?'open':''}><summary>Situaciones practicadas</summary>${DRIVE_SKILLS.map(k=>`<label class="row"><input type="checkbox" name="skill" style="width:auto" value="${esc(k)}" ${f.skills?.includes(k)?'checked':''}> ${esc(k)}</label>`).join('')}</details>${pArea(f,'difficulty','Dificultades')}${pArea(f,'learned','Qué he aprendido')}${pArea(f,'improve','Qué quiero mejorar')}${pFormEnd('driving',e)}</form></section>
    <section><h2>Situaciones practicadas este año</h2>${ratedSkills.length?`<ul>${ratedSkills.map(([k,n])=>`<li><span>${esc(k)}</span><b>${n}</b></li>`).join('')}</ul>`:pEmpty('Las situaciones aparecerán cuando registres trayectos.')}
      <h2>Evolución de confianza</h2>${rated.length?`<ul>${rated.slice(0,12).map(x=>`<li><span>${es(x.data.date)}<br><progress max="5" value="${+x.data.confidence}" aria-label="Confianza ${x.data.confidence} de 5"></progress></span><b>${x.data.confidence}/5</b></li>`).join('')}</ul>`:pEmpty('Valora tu confianza tras un trayecto para ver la evolución.')}</section>
    <section class="wide"><h2>Historial de conducción</h2><label>Tipo de trayecto<select id="personal-drive-filter"><option value="">Todos</option>${DRIVE_TYPES.map(k=>`<option ${driveFilter===k?'selected':''}>${esc(k)}</option>`).join('')}</select></label>
      ${list.filter(x=>!driveFilter||x.data.route===driveFilter).map(x=>{const v=x.data;return `<article style="border-bottom:1px solid currentColor;padding:12px 0"><h3>${es(v.date)} · ${esc(v.route)}</h3><p>${+v.min} min${v.km!==''&&v.km!==undefined?` · ${decimalES(+v.km)} km`:''}${v.company?' · '+esc(v.company):''}</p>${pLine('Confianza',v.confidence?`${v.confidence}/5`:'')}${pLine('Práctica',(v.skills||[]).join(', '))}${pLine('Dificultades',v.difficulty)}${pLine('Aprendizaje',v.learned)}${pLine('Para mejorar',v.improve)}<div class="row">${pButtons(x)}</div></article>`;}).join('')||pEmpty('No hay trayectos en esta vista.')}</section>`;
}
function personalView() {
  const content = personalTab==='lecturas'?readingsView():personalTab==='clinica'?clinicView():personalTab==='conduccion'?drivingView():diaryView();
  return `<section class="wide"><h2>Vida personal</h2><div class="row">${PERSONAL_TABS.map(([k,n])=>`<button class="${personalTab===k?'main':''}" data-a="p-tab" data-k="${k}" aria-pressed="${personalTab===k}">${n}</button>`).join('')}</div></section>`+content;
}
function showPersonal(k) {
  if(!PERSONAL_TABS.some(x=>x[0]===k))return;
  if(personalTab!==k && Object.keys(personalEdit).length && !confirm('¿Salir de la edición sin guardar cambios?'))return;
  if(personalTab!==k)personalEdit={};
  personalTab=k; view='diario'; if(DIARY[k]){dtab=k;dsearch='';} render();scrollTo(0,0);
}
function personalGoalInfo(g) {
  if(g.id==='goal:0')return `<p><small>${new Set(all('driving').filter(x=>inYear(x.data.date)).map(x=>x.data.date)).size} días conduciendo este año (registro real).</small></p><button data-a="p-open" data-k="conduccion">Ver registro de conducción</button>`;
  if(g.id==='goal:3')return `<p><small>${all('clinical').filter(x=>inYear(x.data.date)).length} prácticas registradas este año (registro real).</small></p><button data-a="p-open" data-k="clinica">Ver prácticas clínicas</button>`;
  if(g.id==='goal:4')return `<p><small>${all('book').filter(x=>x.data.status==='Terminado'&&inYear(x.data.finish)).length} libros terminados este año (registro real).</small></p><button data-a="p-open" data-k="lecturas">Ver lecturas</button>`;
  return '';
}
app.addEventListener('click',e=>{
  const b=e.target.closest('[data-a]'); if(!b)return;
  const a=b.dataset.a,r=items[b.dataset.id];
  if(a==='p-tab'||a==='p-open'){showPersonal(b.dataset.k);return;}
  if(a==='p-cancel'){delete personalEdit[b.dataset.kind];render();return;}
  if(a==='p-edit'&&r&&!r.deleted){personalEdit[r.kind]=r.id;render();$(`#personal-${r.kind}-form`)?.scrollIntoView({block:'start',behavior:'smooth'});return;}
  if(a==='p-delete'&&r&&!r.deleted){
    if(r.kind==='book'&&readsFor(r.id).length)return alert('Este libro tiene sesiones de lectura. Puedes cambiar su estado a Abandonado o eliminar primero sus sesiones si realmente no quieres conservarlas.');
    if(confirm('¿Eliminar este registro?')){delete personalEdit[r.kind];put(r.id,r.kind,r.data,true);}return;
  }
  if(a==='p-finish-book'&&r?.kind==='book'&&!r.deleted){if(confirm('¿Marcar el libro como terminado hoy? Puedes cambiar la fecha desde Editar.'))put(r.id,'book',{...r.data,status:'Terminado',finish:today()});return;}
  if(a==='p-clinic-task'&&r?.kind==='clinical'&&!r.deleted&&r.data.doubt){const id='clinical-doubt:'+r.id;if(!items[id]||items[id].deleted){put(id,'task',{title:`Resolver duda de ${r.data.procedure}: ${r.data.doubt}`,date:'',sub:r.data.sub,sourceClinical:r.id,done:false});}return;}
});
app.addEventListener('change',e=>{const el=e.target;if(el.id==='personal-book-filter'){bookFilter=el.value;render();}if(el.id==='personal-practice-filter'){practiceFilter=el.value;render();}if(el.id==='personal-drive-filter'){driveFilter=el.value;render();}});
app.addEventListener('submit',e=>{
  const form=e.target;if(!form.id?.startsWith('personal-'))return;e.preventDefault();
  const fd=new FormData(form),f=Object.fromEntries(fd);Object.keys(f).forEach(k=>{if(typeof f[k]==='string')f[k]=f[k].trim();});
  if(form.id==='personal-reading-goals'){
    if(!pOptional(f.books,0,1000,true)||!pOptional(f.pages,0,1000000,true)||!pOptional(f.minutes,0,525600,true))return alert('Revisa los objetivos numéricos.');
    put('reading-config','reading-config',{books:+f.books||0,pages:+f.pages||0,minutes:+f.minutes||0});return;
  }
  if(form.id==='personal-book'){
    if(!f.title||!BOOK_STATES.includes(f.status)||!pOptional(f.total,1,100000,true)||!pOptional(f.base,0,100000,true)||!pOptional(f.rating,1,5))return alert('Revisa el título, estado, páginas y valoración.');
    if((f.start&&!pDateOK(f.start))||(f.finish&&!pDateOK(f.finish))||(f.start&&f.finish&&f.finish<f.start))return alert('Comprueba las fechas del libro.');
    const edit=pEditing('book'), progress=(+f.base||0)+(edit?sum(readsFor(edit.id),'pages'):0);
    if(f.total&&progress>+f.total)return alert('Las páginas ya leídas superan el número total del libro. Revisa las páginas iniciales o las sesiones.');
    if(f.status==='Terminado'){f.finish||=today();}else f.finish='';
    pSave('book',{...f,total:f.total?+f.total:'',base:+f.base||0,rating:f.rating?+f.rating:''});return;
  }
  if(form.id==='personal-reading'){
    const book=items[f.book],page=+f.pages||0,min=+f.min||0,edit=pEditing('reading');
    if(!book||book.deleted||book.kind!=='book'||!pDateOK(f.date)||!pOptional(f.pages,0,10000,true)||!pOptional(f.min,0,1440,true)||(!page&&!min))return alert('Elige un libro y una fecha válida, e introduce páginas o minutos de lectura.');
    if(book.data.total&&readProgress(book,edit?.id)+page>+book.data.total)return alert('La sesión superaría las páginas totales. Revisa las páginas o edita el total del libro. Si estás releyendo, puedes registrar los minutos sin sumar páginas.');
    pSave('reading',{...f,bookTitle:book.data.title,pages:page,min});return;
  }
  if(form.id==='personal-clinical'){
    if(!pDateOK(f.date)||!f.specialty||!f.procedure||!(f.autonomy===''||COMPETENCE.includes(f.autonomy))||!pOptional(f.confidence,1,5,true))return alert('Añade una fecha, especialidad y procedimiento válidos.');
    if(f.specialty==='Otra'&&f.otherSpecialty)f.specialty=f.otherSpecialty;delete f.otherSpecialty;
    pSave('clinical',{...f,confidence:f.confidence?+f.confidence:''});return;
  }
  if(form.id==='personal-driving'){
    if(!pDateOK(f.date)||!DRIVE_TYPES.includes(f.route)||!pFinite(f.min,1,1440,true)||!pOptional(f.km,0,2000)||!pOptional(f.confidence,1,5,true))return alert('Comprueba la fecha, duración y distancia.');
    pSave('driving',{...f,min:+f.min,km:f.km===''?'':+f.km,confidence:f.confidence?+f.confidence:'',skills:fd.getAll('skill').filter(k=>DRIVE_SKILLS.includes(k))});
  }
});

function render() {
  if (!user) return;
  const cfg = get('settings', {name:'Natalia', app:'My Life', water:2000, steps:10000, dark:false});
  document.documentElement.dataset.theme = cfg.dark ? 'dark' : '';
  document.title = cfg.app;
  const d = today(), h = +new Intl.DateTimeFormat('es', {hour:'numeric', hourCycle:'h23', timeZone:'Europe/Madrid'}).format(new Date());
  const ml = all('water').filter(w => w.data.date === d).reduce((a, w) => a + w.data.ml, 0);
  const steps = get('steps:' + d).n ?? '';
  const tasks = all('task').filter(t => !t.data.done || t.data.doneOn === d).sort((a, b) => (a.data.date || '9').localeCompare(b.data.date || '9'));
  const top = tasks.filter(t => t.data.top);
  const pend = Object.values(items).filter(r => r.pending).length;
  const full = Math.min(8, Math.floor(ml / cfg.water * 8));
  const home = `
  <header class="wide"><h1>${h < 6 || h >= 21 ? 'Buenas noches' : h < 14 ? 'Buenos días' : 'Buenas tardes'}, ${esc(cfg.name)}</h1>
    <div>${new Intl.DateTimeFormat('es-ES', {dateStyle:'full', timeZone:'Europe/Madrid'}).format(new Date())}</div>
    ${exams().find(x => days(x.data.date) >= 0) ? (x => `<div>Próximo examen: ${esc(subName(x.data.sub))}, en ${days(x.data.date)} días</div>`)(exams().find(x => days(x.data.date) >= 0)) : ''}
    <div class="row"><input id="intent" aria-label="Intención del día" placeholder="Mi intención para hoy" value="${esc(get('int:' + d).text)}"></div></header>
  <section class="wide"><h2>Hoy en el calendario</h2><ul>${entries(d).map(x => `<li><span>${esc(x.time)} ${esc(x.text)} <small>${esc(x.tag)}</small></span></li>`).join('') || '<li><small>Nada programado.</small></li>'}</ul></section>
  <section><h2>Lo más importante de hoy</h2><small>Elige hasta tres tareas tocando su ☆.</small><ul>${top.map(taskLi).join('') || '<li><small>Todavía no has elegido ninguna.</small></li>'}</ul></section>
  <section><h2>Tareas</h2><small>Escribe lo que tienes que hacer. ○ la completa.</small><form id="add" class="row"><input class="grow" name="title" required placeholder="Nueva tarea" aria-label="Nueva tarea"><input class="grow" type="date" name="date" aria-label="Fecha (opcional)"><button class="main">Añadir</button></form>
    <ul>${tasks.filter(t => !t.data.top).map(taskLi).join('')}</ul></section>
  <section><h2>Agua</h2><div class="glasses" aria-hidden="true">${Array.from({length:8}, (_, i) => `<i class="${i < full ? 'full' : ''}"></i>`).join('')}</div>
    <p>${ml} de ${cfg.water} ml</p><div class="row"><button class="main" data-a="water" data-ml="250">+250 ml</button><button class="main" data-a="water" data-ml="500">+500 ml</button><button data-a="unwater">Deshacer</button></div></section>
  <section><h2>Pasos</h2><progress max="${cfg.steps}" value="${steps || 0}"></progress><p>${steps === '' ? 'Sin registrar' : steps + ' pasos'} (objetivo ${cfg.steps})</p>
    <input id="steps" type="number" min="0" inputmode="numeric" aria-label="Pasos de hoy" placeholder="Pasos de hoy" value="${steps}"></section>`;
  const settings = `
  <section class="wide"><h2>Ajustes</h2><form id="cfg">
    <label>Tu nombre<input name="name" value="${esc(cfg.name)}" required></label>
    <label>Nombre de la app<input name="app" value="${esc(cfg.app)}" required></label>
    <label>Objetivo de agua (ml)<input name="water" type="number" min="250" value="${cfg.water}" required></label>
    <label>Objetivo de pasos<input name="steps" type="number" min="1" value="${cfg.steps}" required></label>
    <label class="row"><input type="checkbox" name="dark" style="width:auto" ${cfg.dark ? 'checked' : ''}> Modo oscuro</label>
    <div class="row"><button class="main">Guardar cambios</button><button type="button" data-a="export">Exportar copia (JSON)</button><button type="button" data-a="out">Cerrar sesión</button></div></form></section>`;
  const left = $('.tabla')?.scrollLeft || 0;
  app.innerHTML = `<main>${view === 'inicio' ? home : view === 'estudio' ? study() : view === 'examenes' ? examView() : view === 'pomodoro' ? pomoView() : view === 'habitos' ? habitView() : view === 'calendario' ? calView() : view === 'deporte' ? sportView() : view === 'objetivos' ? goalView() : view === 'diario' ? personalView() : settings}<small class="wide" role="status">${pend ? pend + ' cambios pendientes. ' : ''}${status}</small></main>
  ${view !== 'pomodoro' && get('timer').phase ? `<button class="mini main" data-a="pomodoro" aria-label="Ver temporizador">⏱ <span class="clock2">${clock(remaining(get('timer')))}</span></button>` : ''}
  <nav><button data-a="inicio" class="${view === 'inicio' ? 'main' : ''}">Mi día</button><button data-a="estudio" class="${view === 'estudio' ? 'main' : ''}">Estudio</button><button data-a="examenes" class="${view === 'examenes' ? 'main' : ''}">Exámenes</button><button data-a="pomodoro" class="${view === 'pomodoro' ? 'main' : ''}">Pomodoro</button><button data-a="habitos" class="${view === 'habitos' ? 'main' : ''}">Hábitos</button><button data-a="calendario" class="${view === 'calendario' ? 'main' : ''}">Calendario</button><button data-a="deporte" class="${view === 'deporte' ? 'main' : ''}">Deporte</button><button data-a="objetivos" class="${view === 'objetivos' ? 'main' : ''}">Objetivos</button><button data-a="diario" class="${view === 'diario' ? 'main' : ''}">Personal</button><button data-a="ajustes" class="${view === 'ajustes' ? 'main' : ''}">Ajustes</button></nav>`;
  if ($('.tabla')) $('.tabla').scrollLeft = left;
}

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, r = items[b.dataset.id];
  if (a === 'inicio' || a === 'ajustes' || a === 'estudio') { view = a; sub = null; render(); }
  if (a === 'seed') SUBJECTS.forEach(([name, color], i) => put('subject:' + i, 'subject', {name, color}));
  if (a === 'open' || a === 'back') { sub = a === 'open' ? r.id : null; filter = ''; render(); scrollTo(0, 0); }
  if (a === 'rename') { const name = prompt('Nuevo nombre', r.data.name)?.trim(); if (name) put(r.id, r.kind, {...r.data, name}); }
  if (a === 'delsub' && confirm('¿Eliminar la asignatura y todos sus temas?')) { topicsOf(r.id).forEach(t => put(t.id, 'topic', t.data, true)); sub = null; put(r.id, 'subject', r.data, true); }
  if (a === 'deltopic' && confirm('¿Eliminar este tema?')) put(r.id, 'topic', r.data, true);
  if (a === 'phase') { const phases = {...r.data.phases}, p = b.dataset.p; if (phases[p]) delete phases[p]; else phases[p] = today(); put(r.id, 'topic', {...r.data, phases}); }
  if (a === 'level') put(r.id, 'topic', {...r.data, level: r.data.level === +b.dataset.n ? 0 : +b.dataset.n});
  if (a === 'water') put(crypto.randomUUID(), 'water', {date: today(), ml: +b.dataset.ml});
  if (a === 'unwater') {
    const last = all('water').filter(w => w.data.date === today()).sort((x, y) => x.updated_at.localeCompare(y.updated_at)).pop();
    if (last) put(last.id, 'water', last.data, true);
  }
  if (a === 'done') put(r.id, 'task', {...r.data, done: !r.data.done, doneOn: today()});
  if (a === 'top') {
    if (!r.data.top && all('task').filter(t => t.data.top && !t.data.done).length >= 3) return alert('Ya tienes tres prioridades.');
    put(r.id, 'task', {...r.data, top: !r.data.top});
  }
  if (a === 'del' && confirm('¿Eliminar esta tarea?')) put(r.id, 'task', r.data, true);
  if (a === 'export') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(Object.values(items), null, 2)], {type:'application/json'}));
    link.download = `copia-${today()}.json`; link.click();
  }
  if (a === 'out') {
    if (Object.values(items).some(x => x.pending)) return alert('Hay cambios sin sincronizar. Conéctate antes de salir.');
    localStorage.removeItem(store()); await db.auth.signOut(); location.reload();
  }
});
app.addEventListener('change', e => {
  const lv = e.target.dataset.level;
  if (lv) put(lv, 'topic', {...items[lv].data, level: +e.target.value});
  if (e.target.id === 'filter') { filter = e.target.value; render(); }
  if (e.target.id === 'color') put(sub, 'subject', {...items[sub].data, color: e.target.value});
  if (e.target.id === 'intent') put('int:' + today(), 'intent', {text: e.target.value});
  if (e.target.id === 'steps' && e.target.validity.valid)
    put('steps:' + today(), 'steps', {n: +e.target.value}, e.target.value === '');
});
app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'newsub') put(crypto.randomUUID(), 'subject', {name: f.name, color: '#8fae96'});
  if (e.target.id === 'newtopic') put(crypto.randomUUID(), 'topic', {sub, name: f.name, pages: f.pages, phases: {}});
  if (e.target.id === 'add') put(crypto.randomUUID(), 'task', f);
  if (e.target.id === 'cfg') { view = 'inicio'; put('settings', 'settings', {...f, water:+f.water, steps:+f.steps, dark:!!f.dark}); }
  if (e.target.id === 'login') {
    const {error} = await db.auth.signInWithPassword(f);
    if (error) $('#msg').textContent = 'No se ha podido entrar. Revisa correo, contraseña y conexión.';
  }
});

function login() {
  app.innerHTML = `<form id="login" class="login"><h1>My Life</h1><input name="email" type="email" required placeholder="Correo" aria-label="Correo"><input name="password" type="password" required placeholder="Contraseña" aria-label="Contraseña"><button class="main">Entrar</button><button type="button" id="reset">He olvidado mi contraseña</button><small id="msg" role="status"></small></form>`;
  $('#reset').onclick = async () => {
    const email = $('[name=email]').value;
    if (!email) return $('#msg').textContent = 'Escribe antes tu correo.';
    const {error} = await db.auth.resetPasswordForEmail(email, {redirectTo: location.href.split('#')[0]});
    $('#msg').textContent = error ? 'No se ha podido enviar.' : 'Revisa tu correo.';
  };
}

if (!window.supabase || CONFIG.url.startsWith('PEGA')) app.textContent = 'Falta configurar config.js (ver README) o no hay conexión.';
else {
  db = supabase.createClient(CONFIG.url, CONFIG.key);
  db.auth.onAuthStateChange((ev, session) => setTimeout(async () => {
    if (ev === 'PASSWORD_RECOVERY') {
      const password = prompt('Nueva contraseña (mínimo 8 caracteres)');
      if (password) { const {error} = await db.auth.updateUser({password}); alert(error ? error.message : 'Contraseña cambiada'); }
    }
    if (!session) { user = null; return login(); }
    if (user?.id === session.user.id) return;
    user = session.user;
    items = JSON.parse(localStorage.getItem(store()) || '{}');
    render(); sync();
  }));
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(sync, 60000);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
