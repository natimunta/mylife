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
  if (!document.activeElement.matches('input')) render();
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
    return `<section class="wide"><h2>Mis asignaturas</h2>${list.length ? '' : '<button class="main" data-a="seed">Crear mis 5 asignaturas</button>'}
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
    <div class="row"><input id="intent" aria-label="Intención del día" placeholder="Mi intención para hoy" value="${esc(get('int:' + d).text)}"></div></header>
  <section><h2>Agua</h2><div class="glasses" aria-hidden="true">${Array.from({length:8}, (_, i) => `<i class="${i < full ? 'full' : ''}"></i>`).join('')}</div>
    <p>${ml} de ${cfg.water} ml</p><div class="row"><button class="main" data-a="water" data-ml="250">+250 ml</button><button class="main" data-a="water" data-ml="500">+500 ml</button><button data-a="unwater">Deshacer</button></div></section>
  <section><h2>Pasos</h2><progress max="${cfg.steps}" value="${steps || 0}"></progress><p>${steps === '' ? 'Sin registrar' : steps + ' pasos'} (objetivo ${cfg.steps})</p>
    <input id="steps" type="number" min="0" inputmode="numeric" aria-label="Pasos de hoy" placeholder="Pasos de hoy" value="${steps}"></section>
  <section><h2>Mis tres prioridades</h2><ul>${top.map(taskLi).join('') || '<li><small>Toca ☆ en una tarea para elegirla.</small></li>'}</ul></section>
  <section><h2>Tareas</h2><form id="add" class="row"><input class="grow" name="title" required placeholder="Nueva tarea" aria-label="Nueva tarea"><input class="grow" type="date" name="date" aria-label="Fecha (opcional)"><button class="main">Añadir</button></form>
    <ul>${tasks.filter(t => !t.data.top).map(taskLi).join('')}</ul></section>`;
  const settings = `
  <section class="wide"><h2>Ajustes</h2><form id="cfg">
    <label>Tu nombre<input name="name" value="${esc(cfg.name)}" required></label>
    <label>Nombre de la app<input name="app" value="${esc(cfg.app)}" required></label>
    <label>Objetivo de agua (ml)<input name="water" type="number" min="250" value="${cfg.water}" required></label>
    <label>Objetivo de pasos<input name="steps" type="number" min="1" value="${cfg.steps}" required></label>
    <label class="row"><input type="checkbox" name="dark" style="width:auto" ${cfg.dark ? 'checked' : ''}> Modo oscuro</label>
    <div class="row"><button class="main">Guardar cambios</button><button type="button" data-a="export">Exportar copia (JSON)</button><button type="button" data-a="out">Cerrar sesión</button></div></form></section>`;
  const left = $('.tabla')?.scrollLeft || 0;
  app.innerHTML = `<main>${view === 'inicio' ? home : view === 'estudio' ? study() : settings}<small class="wide" role="status">${pend ? pend + ' cambios pendientes. ' : ''}${status}</small></main>
  <nav><button data-a="inicio" class="${view === 'inicio' ? 'main' : ''}">Mi día</button><button data-a="estudio" class="${view === 'estudio' ? 'main' : ''}">Estudio</button><button data-a="ajustes" class="${view === 'ajustes' ? 'main' : ''}">Ajustes</button></nav>`;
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
