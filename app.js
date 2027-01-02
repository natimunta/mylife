const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Madrid'}).format(new Date());
let db, user, items = {}, view = 'inicio', status = '', busy = false;

const BRAND_NAME="Natalia's Planner";
const CFG_DEFAULTS={name:'Natalia',app:BRAND_NAME,water:2000,steps:10000,dark:false,waterNormal:250,waterLarge:400,waterBottle:710};
const settingsOf=()=>{
  const cfg={...CFG_DEFAULTS,...get('settings',{})};
  if(/^my life$/i.test(String(cfg.app||'').trim())||!cfg.app)cfg.app=BRAND_NAME;
  return cfg;
};
// The existing index.html and configuration need not change.
function installPlannerBrand(){
  document.title=BRAND_NAME;
  if(!document.head||!document.querySelectorAll||!document.createElement)return;
  const setLink=(rel,href,attrs={})=>{
    const link=document.createElement('link');link.rel=rel;link.href=href;
    for(const [k,v] of Object.entries(attrs))link.setAttribute(k,v);
    document.head.appendChild(link);
  };
  document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="manifest"]').forEach(link=>link.remove());
  setLink('icon','favicon.ico?v=42',{type:'image/x-icon'});
  setLink('icon','planner-favicon.png?v=42',{type:'image/png',sizes:'64x64'});
  setLink('apple-touch-icon','planner-apple-touch.png?v=42',{sizes:'180x180'});
  setLink('manifest','planner.webmanifest?v=42');
}
installPlannerBrand();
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
  <button data-a="adv-task-edit" data-id="${t.id}" aria-label="Editar tarea">✎</button><button data-a="del" data-id="${t.id}" aria-label="Eliminar">✕</button></li>`;

const PHASES = ['Apuntes','Flashcard','1.er subrayado','2.º subrayado','Estudiado','Test','Repaso'];
const SUBJECTS = [['Periodoncia II','#8fae96'],['Prótesis II','#d99a9e'],['PTD II','#a79bd0'],['Ortodoncia II','#7fa9c4'],['Odontopediatría','#c9a978']];
let sub = null, filter = '';
const topicsOf = id => all('topic').filter(t => t.data.sub === id).sort((a, b) => a.data.name.localeCompare(b.data.name, 'es', {numeric:true}));
const prep = ts => ts.length ? Math.round(ts.reduce((n, t) => n + PHASES.slice(0, 4).filter(p => t.data.phases[p]).length, 0) / (ts.length * 4) * 100) + ' %' : 'sin temas';

function study() {
  const s = sub && items[sub];
  if (!s || s.deleted) {
    const list = all('subject').sort((a, b) => a.data.name.localeCompare(b.data.name, 'es'));
    return `<section class="wide"><h2>Añadir asignaturas</h2>${list.length ? '' : '<button class="main" data-a="seed">Empezar con mis asignaturas</button>'}
      <form id="newsub" class="row"><input class="grow" name="name" required placeholder="Nueva asignatura" aria-label="Nueva asignatura"><button class="main">Añadir</button></form></section>` +
      list.map(x => { const ts = topicsOf(x.id),trained=ts.filter(t=>t.data.phases.Estudiado).length,pc=ts.length?Math.round(trained/ts.length*100):0; return `<section class="subject-card" style="--subject-color:${/^#[0-9a-f]{6}$/i.test(x.data.color)?x.data.color:'#d887a4'}"><div class="subject-head"><div class="subject-icon">◇</div><div><h2>${esc(x.data.name)}</h2><small>${ts.length} temas · ${trained} estudiados</small></div></div><div class="subject-progress"><span>Temas estudiados</span><strong>${pc}%</strong></div><progress max="100" value="${pc}"></progress><p>Material preparado: ${prep(ts)}</p><button class="main" data-a="open" data-id="${x.id}">Ver temas</button></section>`; }).join('');
  }
  const ts = topicsOf(s.id), rated = ts.filter(t => t.data.level);
  const shown = ts.filter(t => !filter || !advTestPhase(t,filter).date);
  return `<section class="wide" style="border-top:8px solid ${esc(s.data.color)}"><div class="row"><button data-a="back">Volver</button><h2 class="grow">${esc(s.data.name)}</h2></div>
    <div class="row"><button data-a="rename" data-id="${s.id}">Renombrar</button><label>Color <input type="color" id="color" value="${esc(s.data.color)}"></label><button data-a="delsub" data-id="${s.id}">Eliminar</button></div>
    <p>Material preparado: ${prep(ts)}. Dominio medio: ${rated.length ? (rated.reduce((n, t) => n + t.data.level, 0) / rated.length).toFixed(1) + ' de 5' : 'sin valorar'}.<br>
    <small>${PHASES.map(p => `${p}: ${ts.filter(t => advTestPhase(t,p).date).length}/${ts.length}`).join(', ')}</small></p>
    <form id="newtopic" class="row"><input class="grow" name="name" required placeholder="Nombre del tema (ej. 1. Diagnóstico)" aria-label="Nombre del tema"><input class="grow" name="pages" type="number" min="0" placeholder="Páginas" aria-label="Páginas"><button class="main">Añadir tema</button></form>
    <label class="row">Mostrar <select id="filter"><option value="">todos los temas</option>${PHASES.map(p => `<option value="${p}" ${filter === p ? 'selected' : ''}>pendientes de: ${p}</option>`).join('')}</select></label></section>` +
    `<section class="wide"><div class="tabla"><table><thead><tr><th>Tema</th><th>Págs.</th>${PHASES.map(p => `<th>${p}</th>`).join('')}<th>Dominio</th><th></th></tr></thead><tbody>` +
    shown.map(t => `<tr><th><button data-a="rename" data-id="${t.id}" title="Renombrar">${esc(t.data.name)}</button></th><td><button class="topic-pages-edit" data-a="edit-topic-pages" data-id="${esc(t.id)}" aria-label="Editar páginas de ${esc(t.data.name)}" title="Editar número de páginas"><span>${esc(t.data.pages===undefined||t.data.pages===null||t.data.pages===''?'—':t.data.pages)}</span><span class="topic-pages-pencil" aria-hidden="true">✎</span></button></td>
      ${PHASES.map(p => { const v=advTestPhase(t,p),d=v.date; return `<td><button class="phase-tick ${d?'main':''}" aria-pressed="${!!d}" aria-label="${p}${v.auto?' (registro guardado)':''}" data-a="phase" data-id="${t.id}" data-p="${p}" ${v.auto?'disabled title="Completado mediante un registro anterior"':''}>${d ? '✓' : '○'}</button></td>`; }).join('')}
      <td><select data-level="${t.id}" aria-label="Dominio"><option value="0">–</option>${[1,2,3,4,5].map(n => `<option ${t.data.level === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
      <td><button data-a="deltopic" data-id="${t.id}" aria-label="Eliminar tema">✕</button></td></tr>`).join('') +
    `</tbody></table></div></section>`;
}

let psub = '', ptopic = '', audio, closing = false;
let pomoHistoryPeriod = 'day', pomoEditing = '';
const days = d => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
const exams = () => all('exam').sort((a, b) => a.data.date.localeCompare(b.data.date));
const subName = id => get(id).name || 'Sin asignatura';
const opts = (list, sel, empty) => `<option value="">${empty}</option>` + list.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.data.name)}</option>`).join('');
const logMinutes = logs => logs.reduce((a,l)=>a+(Number.isFinite(+l.data.min)?Math.max(0,+l.data.min):0),0);
const studyDuration = min => {const seconds=Math.max(0,Math.round((Number(min)||0)*60)),m=Math.floor(seconds/60),ss=seconds%60;return `${Math.floor(m/60)} h ${m%60} min${ss?' '+ss+' s':''}`;};
const hours = logs => studyDuration(logMinutes(logs));
const pomoSubject = id => id && items[id]?.kind === 'subject' && !items[id].deleted ? items[id] : null;
const pomoTopic = (id,sub) => id && items[id]?.kind === 'topic' && !items[id].deleted && items[id].data.sub === sub ? items[id] : null;
const pomoSubjectName = id => pomoSubject(id)?.data.name || (id ? 'Sin asignatura (antigua o eliminada)' : 'Sin asignatura');
const pomoTopicName = (id,sub) => pomoTopic(id,sub)?.data.name || (id ? 'Tema antiguo o eliminado' : '');
const pomoSource = l => l.data.source === 'stopwatch' ? 'Cronómetro' : l.data.source === 'timer' || l.id.startsWith('log:') || l.data.pomo ? (l.data.pomo?'Pomodoro completado':'Temporizador') : 'Registro manual';
const pomoCount = n => n+' '+(n===1?'pomodoro':'pomodoros');
const pomoEditKeep = '__keep_original_subject__';
function pomoTopicOptions(sub,topic,keep=false){
  const valid=pomoTopic(topic,sub);
  return opts(topicsOf(sub),valid?topic:'','Sin tema')+(keep&&topic&&!valid?`<option value="${esc(topic)}" selected>Tema antiguo o eliminado (conservar)</option>`:'');
}
function pomoLogEditForm(r){
  const a=r.data, valid=pomoSubject(a.sub), chosen=valid?a.sub:pomoEditKeep, precise=a.source==='stopwatch',seconds=Math.round((+a.min||0)*60);
  return `<form id="pomo-log-edit" class="pomo-edit" data-id="${esc(r.id)}">
    <h3>Editar sesión</h3><div class="pomo-edit-fields">
      <label>Fecha<input type="date" name="date" value="${esc(a.date)}" max="${today()}" required></label>
      <label>Minutos totales<input type="number" name="min" value="${esc(precise?Math.floor(seconds/60):a.min)}" min="${precise?0:1}" step="1" required></label>
      ${precise?`<label>Segundos<input type="number" name="sec" min="0" max="59" step="1" value="${seconds%60}" required></label>`:''}
      <label>Asignatura<select name="sub" id="pomo-edit-sub" required>${opts(all('subject'),chosen,'Elige una asignatura')}${valid?'':`<option value="${pomoEditKeep}" selected>Sin asignatura (conservar)</option>`}</select></label>
      <label>Tema<select name="topic" id="pomo-edit-topic">${pomoTopicOptions(a.sub,a.topic,true)}</select></label>
    </div><div class="row"><button type="submit" class="main">Guardar cambios</button><button type="button" data-a="pomo-edit-cancel">Cancelar</button></div>
  </form>`;
}
function pomoHistoryView(logs){
  const d=today(), filtered=logs.filter(l=>pomoHistoryPeriod==='all'||(pomoHistoryPeriod==='unassigned'?!pomoSubject(l.data.sub):pomoHistoryPeriod==='day'?l.data.date===d:days(l.data.date)<=0&&days(l.data.date)>-7))
    .sort((a,b)=>String(b.data.date||'').localeCompare(String(a.data.date||''))||String(b.updated_at||'').localeCompare(String(a.updated_at||'')));
  return `<section class="wide pomo-history"><div class="pomo-history-head"><h2>Historial de estudio</h2><div class="pomo-periods" aria-label="Periodo del historial">${[['day','Hoy'],['week','Últimos 7 días'],['all','Todo'],['unassigned','Sin asignatura']].map(([k,n])=>`<button data-a="pomo-history-period" data-k="${k}" aria-pressed="${pomoHistoryPeriod===k}" class="${pomoHistoryPeriod===k?'main':''}">${n}</button>`).join('')}</div></div>
    <div class="pomo-history-total"><strong>${hours(filtered)}</strong><small>${filtered.length} ${filtered.length===1?'sesión':'sesiones'}</small></div>
    ${filtered.length?`<div class="pomo-session-list">${filtered.map(r=>{
      const a=r.data, subject=pomoSubjectName(a.sub),topic=pomoTopicName(a.topic,a.sub),missing=!pomoSubject(a.sub);
      return `<article class="pomo-session ${missing?'pomo-unassigned':''}"><div class="pomo-session-main"><div class="pomo-session-info"><small>${esc(String(a.date||'').split('-').reverse().join('/'))} · ${esc(pomoSource(r))}</small><strong>${esc(subject)}</strong>${topic?`<span>${esc(topic)}</span>`:''}</div><b class="pomo-session-time">${hours([r])}</b><div class="pomo-session-actions"><button type="button" data-a="pomo-edit-log" data-id="${esc(r.id)}">Editar</button><button type="button" data-a="pomo-delete-log" data-id="${esc(r.id)}" class="pomo-delete">Eliminar</button></div></div>${pomoEditing===r.id?pomoLogEditForm(r):''}</article>`;
    }).join('')}</div>`:'<p class="pomo-empty">No hay sesiones en este periodo.</p>'}
  </section>`;
}
function pomoRequireSubject(){
  if(pomoSubject(psub))return true;
  alert('Selecciona una asignatura antes de registrar tiempo de estudio.');
  $('#psub')?.focus?.();
  return false;
}

const remaining = t => t.end ? Math.max(0, t.end - Date.now()) : t.left || 0;
const stopwatchState=()=>get('study-stopwatch');
const stopwatchMs=(t=stopwatchState(),now=Date.now())=>Math.max(0,Number(t.elapsed)||0)+(t.runningSince?Math.max(0,now-t.runningSince):0);
function stopwatchClock(ms){const n=Math.max(0,Math.floor(ms/1000));return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');}
function stopwatchView(){
  const t=stopwatchState(),active=!!t.session,running=!!t.runningSince;
  return `<section class="study-clock-card stopwatch-card" style="text-align:center"><div class="study-clock-mode"><h2>Cronómetro</h2><small>Cuenta hacia delante</small></div>
    <div class="stopwatch-clock">${stopwatchClock(stopwatchMs(t))}</div>
    ${active?`<div class="pomo-current"><b>${esc(pomoSubjectName(t.sub))}</b> · ${esc(pomoTopicName(t.topic,t.sub)||'Sin tema')}<small>${running?'En marcha':'En pausa'}</small></div>`:'<small>Selecciona una asignatura y un tema para medir tu tiempo.</small>'}
    <div class="row stopwatch-actions" style="justify-content:center">${active?`<button class="main" data-a="${running?'sw-pause':'sw-resume'}">${running?'Pausar':'Seguir'}</button><button data-a="sw-save">Terminar y guardar</button><button data-a="sw-discard">Descartar</button>`:'<button class="main" data-a="sw-start">Iniciar cronómetro</button>'}</div>
  </section>`;
}
function topicTimeView(logs){
  const groups=new Map();
  logs.forEach(r=>{const t=pomoTopic(r.data.topic,r.data.sub);if(t){if(!groups.has(t.id))groups.set(t.id,{t,logs:[]});groups.get(t.id).logs.push(r);}});
  const rows=[...groups.values()].sort((a,b)=>logMinutes(b.logs)-logMinutes(a.logs));
  return `<section class="topic-time-card"><h2>Tiempo por tema</h2>${rows.length?`<div class="topic-time-list">${rows.map(({t,logs})=>`<div class="topic-time-row"><div><small>${esc(pomoSubjectName(t.data.sub))}</small><strong>${esc(t.data.name)}</strong></div><b>${hours(logs)}</b></div>`).join('')}</div>`:'<p class="pomo-empty">Cuando registres sesiones asociadas a temas, verás cuánto tiempo has dedicado a cada uno.</p>'}</section>`;
}
function stopwatchFinish(){
  const t=stopwatchState();if(!t.session)return;
  const seconds=Math.floor(stopwatchMs(t)/1000);
  if(seconds<1)return alert('Todavía no ha transcurrido un segundo.');
  const id='swlog:'+t.session;
  if(!items[id])put(id,'log',{date:today(),min:seconds/60,pomo:false,sub:t.sub,topic:t.topic,source:'stopwatch'});
  put('study-stopwatch','study-stopwatch',{});
}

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
  const idle = !t.phase, subjects = all('subject'), missing = logs.filter(l=>!pomoSubject(l.data.sub));
  if(psub&&!pomoSubject(psub)){psub='';ptopic='';}
  return `<section class="wide study-control-card"><h2>Qué voy a estudiar</h2>
    <div class="study-control-grid"><div><div class="study-field-grid"><label>Asignatura<select id="psub" aria-label="Asignatura">${opts(all('subject'), psub, 'Seleccionar')}</select></label><label>Tema<select id="ptopic" aria-label="Tema">${opts(topicsOf(psub), ptopic, 'Seleccionar')}</select></label></div><small>Elige un tema antes de iniciar el cronómetro.</small></div>
    <div><div class="study-field-grid"><label>Estudio (min)<input type="number" min="1" max="180" id="pfocus" value="${cfg.focus}"></label><label>Descanso (min)<input type="number" min="1" max="60" id="prest" value="${cfg.rest}"></label></div><small>Duración del Pomodoro</small></div>
    <div><form id="manual" class="row"><label class="grow">Registrar tiempo manual<input type="number" min="1" step="1" name="min" required placeholder="Minutos estudiados" aria-label="Minutos estudiados sin temporizador"></label><button>Sumar</button></form></div></div></section>
    <section class="study-clock-card countdown-card" style="text-align:center"><div class="study-clock-mode"><h2>${t.phase === 'break' ? 'Descanso' : 'Pomodoro'}</h2><small>Cuenta atrás</small></div>
    <div class="clock">${clock(idle ? cfg.focus * 60000 : remaining(t))}</div>
    ${t.phase==='focus'?`<div class="pomo-current"><b>${esc(pomoSubjectName(t.sub))}</b>${pomoTopicName(t.topic,t.sub)?' · '+esc(pomoTopicName(t.topic,t.sub)):''}</div>`:''}
    <div class="row" style="justify-content:center">${idle ? '<button class="main" data-a="pstart">Empezar</button>' : `<button class="main" data-a="${running ? 'ppause' : 'presume'}">${running ? 'Pausar' : 'Seguir'}</button>
      ${running || paused ? (t.phase === 'focus' ? '<button data-a="pend">Terminar y guardar</button>' : '') : ''}<button data-a="pcancel">${t.phase === 'break' ? 'Saltar descanso' : 'Descartar'}</button>`}</div></section>
    ${stopwatchView()}
    <section><h2>Horas de estudio</h2><div class="pomo-totals"><div><small>Hoy · ${pomoCount(logs.filter(l=>l.data.date===d&&l.data.pomo).length)}</small><strong>${hours(logs.filter(l=>l.data.date===d))}</strong></div><div><small>Últimos 7 días</small><strong>${hours(week)}</strong></div><div><small>Total</small><strong>${hours(logs)}</strong></div></div>
      <p class="pomo-breakdown-label">Por asignatura · total acumulado</p><ul>${subjects.map(x => `<li><span>${esc(x.data.name)}</span>${hours(logs.filter(l => l.data.sub === x.id))}</li>`).join('')}
      <li class="${missing.length?'pomo-unassigned-row':''}"><span>Sin asignatura</span><strong>${hours(missing)}</strong></li></ul>
      ${missing.length?`<button type="button" class="pomo-review" data-a="pomo-show-unassigned">Revisar sesiones sin asignatura (${missing.length})</button>`: ''}</section>`+topicTimeView(logs)+pomoHistoryView(logs);
}

const addLog = (id, min, pomo, sub, topic, source='manual') => put(id, 'log', {date: today(), min, pomo, sub, topic, source});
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
  if (min) addLog('log:' + t.start, min, min >= t.mins, t.sub, t.topic, 'timer');
  put('timer', 'timer', {phase:'break', left: cfg.rest * 60000});
}
setInterval(() => {
  if (!user || closing) return;
  const t = get('timer'), ms = remaining(t);
  document.querySelectorAll('.clock').forEach(c => { if (t.phase) c.textContent = clock(ms); });
  document.querySelectorAll('.clock2').forEach(c => c.textContent = clock(ms));
  const sw=stopwatchState();
  document.querySelectorAll('.stopwatch-clock,.stopwatch-mini-clock').forEach(c=>c.textContent=stopwatchClock(stopwatchMs(sw)));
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
  if (a === 'pomo-history-period' && ['day','week','all','unassigned'].includes(b.dataset.k)) {pomoHistoryPeriod=b.dataset.k;pomoEditing='';render();}
  if (a === 'pomo-show-unassigned') {pomoHistoryPeriod='unassigned';pomoEditing='';render();$('.pomo-history')?.scrollIntoView?.({behavior:'smooth',block:'start'});}
  if (a === 'pomo-edit-log' && items[b.dataset.id]?.kind==='log'&&!items[b.dataset.id].deleted) {pomoEditing=b.dataset.id;render();$('#pomo-log-edit')?.scrollIntoView?.({behavior:'smooth',block:'nearest'});}
  if (a === 'pomo-edit-cancel') {pomoEditing='';render();}
  if (a === 'pomo-delete-log') {
    const r=items[b.dataset.id];
    if(r?.kind==='log'&&!r.deleted&&confirm('¿Eliminar esta sesión de '+hours([r])+'? Sus minutos dejarán de contar en las estadísticas.')){
      if(pomoEditing===r.id)pomoEditing='';put(r.id,'log',r.data,true);
    }
  }
  const sw=stopwatchState();
  if(a==='sw-start'){
    if(sw.session)return;
    if(t.phase)return alert('Termina el Pomodoro o salta el descanso antes de iniciar el cronómetro.');
    if(!pomoRequireSubject())return;
    if(!pomoTopic(ptopic,psub)){alert('Selecciona el tema que vas a estudiar.');$('#ptopic')?.focus?.();return;}
    put('study-stopwatch','study-stopwatch',{session:crypto.randomUUID(),sub:psub,topic:ptopic,elapsed:0,runningSince:Date.now()});
    return;
  }
  if(a==='sw-pause'&&sw.session&&sw.runningSince){put('study-stopwatch','study-stopwatch',{...sw,elapsed:stopwatchMs(sw),runningSince:null});return;}
  if(a==='sw-resume'&&sw.session&&!sw.runningSince){if(t.phase)return alert('Termina el Pomodoro antes de seguir.');put('study-stopwatch','study-stopwatch',{...sw,runningSince:Date.now()});return;}
  if(a==='sw-save'){stopwatchFinish();return;}
  if(a==='sw-discard'&&sw.session){if(confirm('¿Descartar el tiempo de este cronómetro sin guardarlo?'))put('study-stopwatch','study-stopwatch',{});return;}
  if((a==='pstart'||a==='presume')&&sw.session)return alert('Termina o descarta el cronómetro antes de activar el Pomodoro.');
  if(a==='pstart'&&!pomoRequireSubject())return;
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
  if(el.id==='pomo-edit-sub'){
    const r=items[pomoEditing], next=el.value, topicSelect=$('#pomo-edit-topic');
    if(r&&topicSelect){const same=next===pomoEditKeep||next===r.data.sub;topicSelect.innerHTML=pomoTopicOptions(next===pomoEditKeep?r.data.sub:next,same?r.data.topic:'',same);}
  }
  if ((el.id === 'pfocus' || el.id === 'prest') && el.value > 0) put('pomo', 'pomo', {...get('pomo', {focus:25, rest:5}), [el.id === 'pfocus' ? 'focus' : 'rest']: +el.value});
  if (el.dataset.grade && el.validity.valid) put(el.dataset.grade, 'exam', {...items[el.dataset.grade].data, grade: el.value});
});
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'newexam') put(crypto.randomUUID(), 'exam', f);
  if (e.target.id === 'manual' && pomoRequireSubject()) {
    if(!Number.isSafeInteger(+f.min)||+f.min<1)return alert('Introduce un número entero de minutos mayor que cero.');
    addLog(crypto.randomUUID(), +f.min, false, psub, pomoTopic(ptopic,psub)?ptopic:'');
  }
  if(e.target.id==='pomo-log-edit'){
    const r=items[e.target.dataset.id];
    if(!r||r.kind!=='log'||r.deleted)return;
    const precise=r.data.source==='stopwatch',whole=+f.min,sec=precise?+f.sec:0,min=whole+sec/60,keep=f.sub===pomoEditKeep&&!pomoSubject(r.data.sub);
    if(!advValidDate(f.date)||f.date>today()||!Number.isSafeInteger(whole)||whole<0||!Number.isSafeInteger(sec)||sec<0||sec>59||min<=0||(!precise&&whole<1)||(!keep&&!pomoSubject(f.sub)))return alert('Comprueba la fecha, la duración y la asignatura.');
    const sub=keep?r.data.sub:f.sub;
    const topic=pomoTopic(f.topic,sub)?f.topic:sub===r.data.sub&&f.topic===r.data.topic?r.data.topic:'';
    pomoEditing='';put(r.id,'log',{...r.data,date:f.date,min,sub,topic});
  }
});

let month = '', day = '';
const HABITS = [['agua','Beber 2 litros de agua'],['pasos','Caminar 10.000 pasos'],['estudio','Avanzar en mis estudios'],['ducha','Ducharme'],['cuarto','Habitación recogida'],['deporte','Hacer deporte'],['leer','Leer'],['versiculo','Leer un versículo'],['acto','Hacer un buen acto'],['colada','Hacer la colada (semanal)']];
const habitName = h => h.id==='habit:estudio'?'Avanzar en mis estudios':h.data.name;
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const weekday = d => (new Date(d).getUTCDay() + 6) % 7;
const es = d => d.split('-').reverse().join('/');
function done(h, d) { return !!get(`check:${h.id}:${d}`).ok || automaticHabit(h,d); }
function automaticHabit(h,d) {
  const cfg = settingsOf();
  if (h.id === 'habit:agua') return all('water').filter(w => w.data.date === d).reduce((a, w) => a + w.data.ml, 0) >= cfg.water;
  if (h.id === 'habit:pasos') return (get('steps:' + d).n || 0) >= cfg.steps;
  if (h.id === 'habit:estudio') return ['log','clinical','test','review','attempt'].some(k => all(k).some(l => l.data.date === d));
  if (h.id === 'habit:leer') return all('reading').some(l => l.data.date === d && ((+l.data.pages || 0) > 0 || (+l.data.min || 0) > 0));
  if (h.id === 'habit:deporte') return [...all('run'), ...all('gym'), ...all('bike')].some(x => x.data.date === d);
  if (h.id === 'habit:versiculo' || h.id === 'habit:acto') return all('diary').some(x => x.data.date === d && x.data.type === (h.id === 'habit:acto' ? 'acto' : 'biblia'));
  return false;
}
function streak(h) {
  let d = done(h, today()) ? today() : addDays(today(), -1), n = 0;
  while (n < 3650 && done(h, d)) { n++; d = addDays(d, -1); }
  return n;
}

function homeHabits(d){
  const list=all('habit').sort((a,b)=>a.data.order-b.data.order), mon=addDays(d,-weekday(d)),week=Array.from({length:7},(_,i)=>addDays(mon,i));
  const rows=list.filter(h=>!['habit:agua','habit:pasos'].includes(h.id)).map(h=>{
    const checked=h.data.weekly?week.some(x=>x<=d&&done(h,x)):done(h,d), auto=automaticHabit(h,d), prior=h.data.weekly&&checked&&!done(h,d);
    return `<button class="quick-habit ${checked?'is-done':''}" data-a="${prior?'habitos':'check'}" data-id="${esc(h.id)}" data-d="${d}" aria-pressed="${checked}" ${auto&&!get(`check:${h.id}:${d}`).ok?'disabled':''}><span class="habit-tick">${checked?'✓':'○'}</span><span>${esc(habitName(h))}${h.data.weekly?'<small>Esta semana</small>':''}</span>${auto?'<small>Auto</small>':''}</button>`;
  }).join('');
  return `<section class="wide quick-habits"><div class="row"><h2 class="grow">Mis hábitos de hoy</h2><button data-a="habitos">Ver semana y editar hábitos</button></div>${list.length?`<div class="quick-habit-grid">${rows}</div>`:'<button class="main" data-a="hseed">Activar mis hábitos</button>'}<small>Agua, pasos, deporte, estudio y otras actividades se actualizan con sus registros.</small></section>`;
}
function habitView() {
  const list = all('habit').sort((a, b) => a.data.order - b.data.order), mon = addDays(today(), -weekday(today()));
  const week = Array.from({length:7}, (_, i) => addDays(mon, i));
  const hoy = `<section class="wide"><h2>Seguimiento de hábitos</h2><small>Marca los que hayas hecho hoy; más abajo puedes ver tu semana y añadir o quitar hábitos.</small>${list.length ? '' : '<div class="row"><button class="main" data-a="hseed">Empezar con mis hábitos</button></div>'}
    <ul>${list.map(h => `<li class="${done(h, today()) ? 'done' : ''}"><button class="${done(h, today()) ? 'main' : ''}" aria-pressed="${done(h, today())}" aria-label="${esc(habitName(h))}" data-a="check" data-id="${h.id}" data-d="${today()}">${done(h, today()) ? '✓' : '○'}</button><span>${esc(habitName(h))}</span></li>`).join('')}</ul></section>`;
  return hoy + `<section class="wide"><h2>Mi semana</h2><small>Resumen de lunes a domingo. Puedes marcar días anteriores.</small>
    <div class="tabla"><table><thead><tr><th>Hábito</th>${['L','M','X','J','V','S','D'].map((l, i) => `<th>${l}<br>${+week[i].slice(8)}</th>`).join('')}<th>Semana</th><th></th></tr></thead><tbody>
    ${list.map(h => { const n = week.filter(d => done(h, d)).length, w = h.data.weekly; return `<tr><th>${esc(habitName(h))}<br><small>${w ? 'una vez por semana' : 'racha: ' + streak(h)}</small></th>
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
  ...all('bike').filter(x=>x.data.date===d).map(x=>({text:'Bicicleta estática · '+studyDuration(x.data.min),tag:'Deporte'})),
  ...all('task').filter(x => x.data.date === d).map(x => ({text: (x.data.done ? '✓ ' : '') + x.data.title, tag: 'Tarea',time:x.data.time,taskId:x.id}))
].sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

function calView() {
  day ||= today(); month ||= day.slice(0, 7);
  const first = month + '-01', start = addDays(first, -weekday(first));
  const cells = Array.from({length:42}, (_, i) => addDays(start, i));
  const name = new Intl.DateTimeFormat('es-ES', {month:'long', year:'numeric', timeZone:'UTC'}).format(new Date(first));
  return `<section class="wide"><div class="row"><button data-a="mprev" aria-label="Mes anterior">‹</button><h2 class="grow" style="text-align:center">${name}</h2><button data-a="mnext" aria-label="Mes siguiente">›</button></div>
    <div class="cal">${['L','M','X','J','V','S','D'].map(l => `<b>${l}</b>`).join('')}${cells.map(d => { const e = entries(d); return `<button data-a="day" data-d="${d}" class="${d === day ? 'sel' : ''} ${d.startsWith(month) ? '' : 'out'} ${d === today() ? 'now' : ''}" aria-label="${es(d)}, ${e.length} elementos">${+d.slice(8)}${e.slice(0, 2).map(x => `<small class="${x.tag === 'Examen' ? 'ex' : ''}">${esc(x.text)}</small>`).join('')}${e.length > 2 ? `<small>+${e.length - 2}</small>` : ''}</button>`; }).join('')}</div></section>
    <section class="wide"><h2>${es(day)}</h2><ul>${entries(day).map(x => `<li><span>${esc(x.time)} ${esc(x.text)} <small>${esc(x.tag)}</small></span>${advCalendarActions(x)}</li>`).join('') || '<li><small>Nada programado.</small></li>'}</ul>
    <form id="newevent" class="row"><input class="grow" name="title" required placeholder="Nuevo evento" aria-label="Nuevo evento"><input type="time" name="time" aria-label="Hora" style="width:auto"><select name="cat" aria-label="Categoría">${['Clase','Prácticas','Estudio','Deporte','Cita','Plan personal','Cumpleaños','Otro'].map(c => `<option>${c}</option>`).join('')}</select><button class="main">Añadir</button></form></section>`;
}

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id, d = b.dataset.d;
  if (a === 'habitos' || a === 'calendario') { view = a; render(); scrollTo(0, 0); }
  if (a === 'hseed') HABITS.forEach(([k, name], i) => put('habit:' + k, 'habit', {name, order: i, weekly: k === 'colada'}));
  if (a === 'check') { const h=items[id]; if(!h||h.deleted)return; if(automaticHabit(h,d)) { if(get(`check:${id}:${d}`).ok) put(`check:${id}:${d}`, 'check', {ok:false}); else alert('Este hábito se completa automáticamente con tus registros. Corrige el registro de origen si necesitas cambiarlo.'); } else put(`check:${id}:${d}`, 'check', {ok: !get(`check:${id}:${d}`).ok}); }
  if (a === 'delhabit' && confirm('¿Eliminar este hábito?')) put(id, 'habit', items[id].data, true);
  if (a === 'delevent' && confirm('¿Eliminar este evento?')) put(id, 'event', items[id].data, true);
  if (a === 'day') { day = d; month = d.slice(0, 7); render(); }
  if (a === 'mprev' || a === 'mnext') { const [yy,mm]=month.split('-').map(Number); month=new Date(Date.UTC(yy,mm-1+(a==='mprev'?-1:1),1)).toISOString().slice(0,7); day = month + '-01'; render(); }
});
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'newhabit') put(crypto.randomUUID(), 'habit', {name: f.name, weekly: !!f.weekly, order: Date.now()});
  if (e.target.id === 'newevent') put(crypto.randomUUID(), 'event', {...f, date: day});
});

let gymEx = '', runEditId = '', runPBEdit = '', bikeEditId = '';
const RUN_PB_DISTANCES=[['1k','1 km',1],['5k','5 km',5],['10k','10 km',10],['half','Media maratón',21.1],['marathon','Maratón',42.2],['longest','Mayor distancia',null]];
const RUN_TYPES=['Running normal','Tirada larga','Series','Carrera','Otro'];
const runPBId=k=>'run-pb:'+k;
const runPBDef=k=>RUN_PB_DISTANCES.find(x=>x[0]===k);
const runPBManual=k=>{const r=items[runPBId(k)];return r?.kind==='run-pb'&&!r.deleted?r:null;};
const runSeconds=r=>Math.round(Number(r.data.min)*60);
function runTime(seconds){
  if(!Number.isFinite(seconds)||seconds<=0)return 'sin marca';
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),ss=String(seconds%60).padStart(2,'0');
  return h?h+':'+String(m).padStart(2,'0')+':'+ss:m+':'+ss;
}
function runPBResult(runs,k){
  const def=runPBDef(k); if(!def)return {};
  const distance=def[2], eligible=runs.filter(r=>Number.isFinite(+r.data.km)&&+r.data.km>0);
  const automatic=k==='longest'?eligible.sort((a,b)=>+b.data.km-+a.data.km)[0]:eligible.filter(r=>Math.abs(+r.data.km-distance)<.01&&runSeconds(r)>0).sort((a,b)=>runSeconds(a)-runSeconds(b))[0];
  const manual=runPBManual(k), autoValue=automatic?(k==='longest'?+automatic.data.km:runSeconds(automatic)):null, manualValue=manual?(k==='longest'?+manual.data.km:+manual.data.seconds):null;
  const validManual=Number.isFinite(manualValue)&&manualValue>0;
  const manualWins=validManual&&(autoValue===null||(k==='longest'?manualValue>=autoValue:manualValue<=autoValue));
  return {automatic,manual,autoValue,manualValue,value:manualWins?manualValue:autoValue,source:manualWins?'manual':automatic?'run':'',date:manualWins?manual.data.date:automatic?.data.date};
}
const runPBText=(k,v)=>v===null||!Number.isFinite(v)||v<=0?'Sin marca':k==='longest'?decimalES(v)+' km':runTime(v);
function runPBEditor(k,result){
  const def=runPBDef(k),m=result.manual?.data||{},v=result.manual?result.manualValue:result.value;
  const seconds=v||0;
  return `<form id="run-pb-form" data-k="${k}" class="run-pb-form"><h3>${result.manual?'Editar':'Añadir'} marca manual · ${def[1]}</h3>
    ${k==='longest'?`<label>Distancia (km)<input name="km" type="number" step="0.01" min="0.1" required value="${v||''}"></label>`:`<div class="run-pb-time-fields"><label>Horas<input name="h" type="number" min="0" step="1" value="${Math.floor(seconds/3600)}" required></label><label>Minutos<input name="m" type="number" min="0" max="59" step="1" value="${Math.floor(seconds%3600/60)}" required></label><label>Segundos<input name="s" type="number" min="0" max="59" step="1" value="${seconds%60}" required></label></div>`}
    <label>Fecha de la marca (opcional)<input name="date" type="date" max="${today()}" value="${esc(m.date||(!result.manual?result.date:'')||'')}"></label><div class="row"><button class="main">Guardar marca</button><button type="button" data-a="run-pb-cancel">Cancelar</button></div></form>`;
}
function runPBView(runs){
  return `<section class="wide sports-card sport-run sports-extra run-pbs"><div class="sports-extra-heading"><span class="sports-icon" aria-hidden="true">🏅</span><h2>Marcas personales</h2></div><p><small>Guarda tus marcas anteriores. Se mostrará la mejor entre la marca manual y tus carreras de esa distancia, sin sumar kilómetros extra a tus estadísticas.</small></p><div class="run-pb-list">${RUN_PB_DISTANCES.map(([k,n])=>{
    const a=runPBResult(runs,k),date=a.date?es(a.date):'';
    return `<article class="run-pb-item"><div class="run-pb-head"><div><strong>${n}</strong><small>${a.source==='manual'?'Marca manual':a.source==='run'?'Carrera registrada':'Sin marca guardada'}${date?' · '+esc(date):''}</small></div><b class="run-pb-value">${runPBText(k,a.value)}</b></div>
      ${a.manual&&a.source==='run'?`<small>Marca manual: ${runPBText(k,a.manualValue)}</small>`:''}
      ${a.automatic&&a.source==='manual'?`<small>Mejor carrera registrada: ${runPBText(k,a.autoValue)}</small>`:''}
      <div class="row run-pb-actions"><button data-a="run-pb-edit" data-k="${k}">${a.manual?'Editar marca':'Añadir marca'}</button>${a.automatic?`<button data-a="run-edit" data-id="${esc(a.automatic.id)}">Editar carrera</button>`:''}${a.manual?`<button data-a="run-pb-delete" data-k="${k}" class="pomo-delete">Quitar manual</button>`:''}</div>
      ${runPBEdit===k?runPBEditor(k,a):''}</article>`;
  }).join('')}</div></section>`;
}
function runForm(t){
  const er=items[runEditId]?.kind==='run'&&!items[runEditId].deleted?items[runEditId]:null,f=er?.data||{},types=[...new Set([...RUN_TYPES,...(f.type?[f.type]:[])])];
  return `<form id="newrun" class="sports-form" data-id="${esc(er?.id||'')}"><div class="sports-fields">
    <label>Fecha<input type="date" name="date" value="${esc(f.date||t)}" max="${t}" required aria-label="Fecha"></label>
    <label>Kilómetros<input type="number" step="0.01" min="0.1" name="km" required placeholder="Ej. 5" aria-label="Kilómetros" value="${esc(f.km??'')}"></label>
    <label>Minutos<input type="number" step="0.01" min="0.01" name="min" required placeholder="27,5 = 27:30" aria-label="Minutos" value="${f.min===undefined?'':esc(Math.round(+f.min*100)/100)}"></label>
    <label>Tipo<select name="type" aria-label="Tipo">${types.map(x=>`<option value="${esc(x)}" ${f.type===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label></div>
    <div class="sports-form-footer"><label>Nota (opcional)<input name="note" placeholder="Sensaciones..." aria-label="Nota opcional" value="${esc(f.note||'')}"></label><div class="row"><button class="main">${er?'Guardar cambios':'Guardar sesión'}</button>${er?'<button type="button" data-a="run-edit-cancel">Cancelar</button>':''}</div></div></form>`;
}

const byDate = kind => all(kind).sort((a, b) => b.data.date.localeCompare(a.data.date));
const km = list => list.reduce((a, r) => a + r.data.km, 0).toFixed(1).replace('.', ',') + ' km';
const pace = (min, k) => { const t = Math.round(min * 60 / k); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min/km`; };
const del = (id, label = 'Eliminar') => `<button data-a="delsport" data-id="${id}" aria-label="${label}">✕</button>`;

const BIKE_EFFORT=['','Suave','Moderado','Intenso'];
const SPORT_META={run:{title:'Running',icon:'🏃',id:'running-form'},bike:{title:'Bicicleta estática',icon:'🚲',id:'bike-form-section'},gym:{title:'Gimnasio',icon:'🏋',id:'gym-form-section'}};
function sportPeriods(kind,list){
  const date=today(),periods=[['Semana',addDays(date,-weekday(date))],['Mes',date.slice(0,7)+'-01'],['Año',date.slice(0,4)+'-01-01']];
  return periods.map(([label,from])=>{
    const rows=list.filter(r=>r.data.date>=from&&r.data.date<=date),n=rows.length;
    if(kind==='run')return {label,value:decimalES(sum(rows,'km'))+' km',detail:n+' '+(n===1?'sesión':'sesiones')};
    if(kind==='bike'){
      const dist=rows.filter(r=>r.data.km!==''&&r.data.km!==null&&r.data.km!==undefined);
      return {label,value:studyDuration(sum(rows,'min')),detail:dist.length?decimalES(sum(dist,'km'))+' km · '+n+' '+(n===1?'sesión':'sesiones'):n+' '+(n===1?'sesión':'sesiones')};
    }
    const days=new Set(rows.map(r=>r.data.date)).size;
    return {label,value:days+' '+(days===1?'día':'días'),detail:n+' '+(n===1?'ejercicio':'ejercicios')};
  });
}
function sportHeader(kind,list){
  const m=SPORT_META[kind];
  return `<div class="sports-card-heading"><div class="sports-title"><span class="sports-icon" aria-hidden="true">${m.icon}</span><h2>${m.title}</h2></div><div class="sports-metrics">${sportPeriods(kind,list).map(x=>`<div class="sports-metric"><small>${x.label}</small><strong>${x.value}</strong><small>${x.detail}</small></div>`).join('')}</div></div>`;
}
function sportRecord({date,title,detail='',note='',actions=''}){
  return `<article class="sports-record"><div class="sports-record-data"><small>${esc(date)}</small><b>${esc(title)}</b>${detail?`<small>${esc(detail)}</small>`:''}${note?`<small class="sports-note">${esc(note)}</small>`:''}</div><div class="sports-record-actions">${actions}</div></article>`;
}
function sportHistory(title,rows,empty){
  return `<div class="sports-history-block"><h3>${title}</h3>${rows.length?`<div class="sports-history">${rows.join('')}</div>`:`<div class="sports-empty"><small>${empty}</small></div>`}</div>`;
}
function bikeView(){
  const date=today(),sessions=byDate('bike'),r=items[bikeEditId],editing=r?.kind==='bike'&&!r.deleted, f=editing?r.data:{};
  return `<section class="wide sports-card sport-bike" id="bike-form-section">${sportHeader('bike',sessions)}
    <div class="sports-body"><div class="sports-entry"><h3>${editing?'Editar sesión':'Registrar sesión'}</h3><form id="bike-form" class="sports-form" data-id="${editing?esc(r.id):''}"><div class="sports-fields">
      <label>Fecha<input type="date" name="date" max="${date}" value="${esc(f.date||date)}" required></label>
      <label>Kilómetros (opcional)<input type="number" name="km" min="0" step="0.01" value="${esc(f.km??'')}" placeholder="Ej. 10"></label>
      <label>Minutos<input type="number" name="min" min="1" step="1" placeholder="30" value="${esc(f.min??'')}" required></label>
      <label>Intensidad (opcional)<select name="effort">${BIKE_EFFORT.map(v=>`<option value="${v}" ${(f.effort||'')===v?'selected':''}>${v||'Sin indicar'}</option>`).join('')}</select></label>
    </div><div class="sports-form-footer"><label>Nota (opcional)<input name="note" value="${esc(f.note||'')}" placeholder="Resistencia, sensaciones..."></label><div class="row"><button class="main">${editing?'Guardar cambios':'Guardar sesión'}</button>${editing?'<button type="button" data-a="bike-edit-cancel">Cancelar</button>':''}</div></div></form></div>
    ${sportHistory('Historial de bicicleta',sessions.map(x=>sportRecord({date:es(x.data.date),title:studyDuration(x.data.min)+(x.data.km!==''&&x.data.km!=null?' · '+decimalES(+x.data.km)+' km':''),detail:x.data.effort,note:x.data.note,actions:`<button data-a="bike-edit" data-id="${esc(x.id)}">Editar</button><button class="pomo-delete" data-a="bike-delete" data-id="${esc(x.id)}">Eliminar</button>`})),'Todavía no has registrado sesiones.')}</div></section>`;
}
function runningView(runs,t){
  return `<section class="wide sports-card sport-run" id="running-form">${sportHeader('run',runs)}<div class="sports-body"><div class="sports-entry"><h3>${runEditId?'Editar actividad de running':'Registrar sesión'}</h3>${runForm(t)}</div>
  ${sportHistory('Historial de running',runs.map(r=>sportRecord({date:es(r.data.date),title:decimalES(+r.data.km)+' km · '+runTime(runSeconds(r)),detail:pace(r.data.min,r.data.km)+(r.data.type?' · '+r.data.type:''),note:r.data.note,actions:`<button data-a="run-edit" data-id="${esc(r.id)}" aria-label="Editar actividad de running">Editar</button><button data-a="delsport" data-id="${esc(r.id)}" class="pomo-delete">Eliminar</button>`})),'Todavía no has registrado sesiones.')}</div></section>`;
}
function gymView(sets,t){
  const names=[...new Set(sets.map(x=>x.data.ex))].sort(),last=sets.find(x=>x.data.ex===gymEx&&x.data.date<t),mine=sets.filter(x=>x.data.date===t),routine=all('routine').find(r=>r.data.name===routineName);
  return `<section class="wide sports-card sport-gym" id="gym-form-section">${sportHeader('gym',sets)}<div class="sports-body"><div class="sports-entry"><h3>Registrar ejercicio</h3>
    ${all('routine').length?`<div class="sports-routines"><small>Mis rutinas</small><div class="row">${all('routine').map(r=>`<button data-a="routine" data-id="${esc(r.id)}" aria-pressed="${routineName===r.data.name}">${esc(r.data.name)}</button>${del(r.id,'Eliminar rutina')}`).join('')}</div></div>`:''}
    ${routine?`<div class="row sports-routine-exercises">${(routine.data.ex||[]).map(x=>`<button data-a="pick" data-x="${esc(x)}">${mine.some(m=>m.data.ex===x)?'✓ ':''}${esc(x)}</button>`).join('')}</div>`:''}
    <form id="newgym" class="sports-form"><div class="sports-fields gym-fields"><label>Ejercicio<input id="gymex" name="ex" list="exs" required placeholder="Ejercicio" aria-label="Ejercicio" value="${esc(gymEx)}"><datalist id="exs">${names.map(n=>`<option value="${esc(n)}">`).join('')}</datalist></label><label>Series (reps × kg)<input name="sets" required placeholder="10x40, 8x45" aria-label="Series"></label><button class="main">Añadir ejercicio</button></div></form>
    ${last?`<small>La última vez (${es(last.data.date)}): ${esc(last.data.sets)}</small>`:''}
    ${mine.length?'<div class="row sports-routine-save"><button data-a="saveroutine">Guardar lo de hoy como rutina</button></div>':''}</div>
    ${sportHistory('Historial de gimnasio',sets.map(x=>sportRecord({date:es(x.data.date)+(x.data.date===t?' · Hoy':''),title:x.data.ex,detail:x.data.sets,actions:`<button data-a="delsport" class="pomo-delete" data-id="${esc(x.id)}">Eliminar</button>`})), 'Todavía no has registrado ejercicios.')}</div></section>`;
}
function sportView(){
  const runs=byDate('run'),sets=byDate('gym'),t=today(),races=all('race').sort((a,b)=>a.data.date.localeCompare(b.data.date));
  return `<section class="wide sports-shortcuts" aria-label="Ir a un deporte">${Object.entries(SPORT_META).map(([k,m])=>`<button class="sport-${k}" data-a="sport-jump" data-k="${k}"><span class="sports-icon" aria-hidden="true">${m.icon}</span><b>${m.title}</b><span aria-hidden="true" class="sports-down">↓</span></button>`).join('')}</section>
    ${runningView(runs,t)}${bikeView()}${gymView(sets,t)}
    ${runPBView(runs)}
    <section class="wide sports-card sport-run sports-extra" id="sport-races"><div class="sports-extra-heading"><span class="sports-icon" aria-hidden="true">🏁</span><h2>Próximas carreras</h2></div><form id="newrace" class="sports-form"><div class="sports-fields race-fields"><label>Nombre<input name="name" required placeholder="Nombre de la carrera" aria-label="Nombre"></label><label>Fecha<input type="date" name="date" required aria-label="Fecha"></label><label>Distancia y objetivo<input name="goal" placeholder="Distancia y objetivo" aria-label="Distancia y objetivo"></label><button class="main">Añadir</button></div></form>
    ${sportHistory('Mis carreras',races.map(r=>sportRecord({date:es(r.data.date),title:r.data.name,detail:(r.data.goal||'')+(days(r.data.date)>=0?' · Faltan '+days(r.data.date)+' días':''),actions:`<button data-a="delsport" class="pomo-delete" data-id="${esc(r.id)}">Eliminar</button>`})),'No tienes próximas carreras guardadas.')}</section>`;
}
let routineName = '';

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, r = items[b.dataset.id];
  if (a === 'deporte') { view = a; render(); scrollTo(0, 0); }
  if(a==='sport-jump'&&SPORT_META[b.dataset.k])$('#'+SPORT_META[b.dataset.k].id)?.scrollIntoView?.({behavior:'smooth',block:'start'});
  if(a==='run-pb-edit'&&runPBDef(b.dataset.k)){runPBEdit=b.dataset.k;render();$('#run-pb-form')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});}
  if(a==='run-pb-cancel'){runPBEdit='';render();}
  if(a==='run-pb-delete'){const m=runPBManual(b.dataset.k);if(m&&confirm('¿Quitar la marca manual? Las carreras registradas no se modificarán.')){runPBEdit='';put(m.id,m.kind,m.data,true);}}
  if(a==='run-edit'&&r?.kind==='run'&&!r.deleted){runEditId=r.id;runPBEdit='';render();$('#running-form')?.scrollIntoView?.({block:'start',behavior:'smooth'});}
  if(a==='run-edit-cancel'){runEditId='';render();}
  if(a==='bike-edit'&&r?.kind==='bike'&&!r.deleted){bikeEditId=r.id;render();$('#bike-form')?.scrollIntoView?.({behavior:'smooth',block:'nearest'});}
  if(a==='bike-edit-cancel'){bikeEditId='';render();}
  if(a==='bike-delete'&&r?.kind==='bike'&&!r.deleted&&confirm('¿Eliminar esta sesión de bicicleta?')){if(bikeEditId===r.id)bikeEditId='';put(r.id,'bike',r.data,true);}

  if (a === 'delsport' && r&&!r.deleted&&confirm('¿Eliminar?')) {if(runEditId===r.id)runEditId='';put(r.id, r.kind, r.data, true);}
  if (a === 'routine') { routineName = r.data.name; render(); }
  if (a === 'pick') { gymEx = b.dataset.x; render(); }
  if (a === 'saveroutine') { const name = prompt('Nombre de la rutina (ej. Tren inferior)')?.trim(); if (name) put(crypto.randomUUID(), 'routine', {name, ex: [...new Set(all('gym').filter(x => x.data.date === today()).map(x => x.data.ex))]}); }
});
app.addEventListener('change', e => { if (e.target.id === 'gymex') { gymEx = e.target.value.trim(); } });
app.addEventListener('submit', e => {
  const f = Object.fromEntries(new FormData(e.target));
  if(e.target.id==='newrun'){
    const id=e.target.dataset.id||'',r=id?items[id]:null;
    if(id&&(!r||r.kind!=='run'||r.deleted))return alert('Esta actividad ya no está disponible.');
    if(!advValidDate(f.date)||f.date>today()||!Number.isFinite(+f.km)||+f.km<.1||!Number.isFinite(+f.min)||+f.min<=0)return alert('Comprueba la fecha, los kilómetros y los minutos.');
    runEditId='';put(id||crypto.randomUUID(),'run',{...(r?.data||{}),...f,km:+f.km,min:+f.min});
  }
  if(e.target.id==='run-pb-form'){
    const k=e.target.dataset.k,def=runPBDef(k);if(!def)return;
    const date=f.date||'';
    if(date&&(!advValidDate(date)||date>today()))return alert('Comprueba la fecha de la marca.');
    let data={key:k,date};
    if(k==='longest'){
      if(!Number.isFinite(+f.km)||+f.km<.1)return alert('Introduce una distancia válida.');
      data.km=+f.km;
    }else{
      const h=+f.h,m=+f.m,sec=+f.s,total=h*3600+m*60+sec;
      if([f.h,f.m,f.s].some(v=>v===undefined||v.trim()==='')||![h,m,sec,total].every(Number.isSafeInteger)||h<0||m<0||m>59||sec<0||sec>59||total<=0)return alert('Introduce un tiempo válido en horas, minutos y segundos.');
      data.seconds=total;
    }
    runPBEdit='';put(runPBId(k),'run-pb',data);
  }
  if(e.target.id==='bike-form'){
    const id=e.target.dataset.id||'',r=id?items[id]:null,km=f.km===''?'':+f.km,min=+f.min;
    if(id&&(!r||r.kind!=='bike'||r.deleted))return alert('Esta sesión ya no está disponible.');
    if(!advValidDate(f.date)||f.date>today()||!Number.isSafeInteger(min)||min<1||(km!==''&&(!Number.isFinite(km)||km<0))||!BIKE_EFFORT.includes(f.effort||''))return alert('Comprueba la fecha, los minutos y los kilómetros.');
    bikeEditId='';put(id||crypto.randomUUID(),'bike',{...(r?.data||{}),date:f.date,min,km,effort:f.effort||'',note:(f.note||'').trim()});
  }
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
  return `<section class="wide"><h2>Mis objetivos</h2>${list.length ? '' : '<button class="main" data-a="gseed">Empezar con mis objetivos</button>'}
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
  const visible=dtab==='personal'?[1]:dtab==='biblia'?[0,1,2]:[0];
  const labels=dtab==='personal'?{1:'¿Qué ha pasado hoy? Escribe lo que quieras recordar.'}:dtab==='biblia'?{2:'¿Cómo lo interpreto y qué me enseña?'}:{0:'¿Qué buen acto he hecho hoy?'};
  const field=(i)=>`<textarea name="f${i}" rows="${i===1&&dtab==='personal'?5:i===2&&dtab==='biblia'?3:i===0&&dtab==='acto'?3:2}" placeholder="${esc(labels[i]||fields[i])}" aria-label="${esc(labels[i]||fields[i])}" ${dtab==='acto'&&!i?'required':''}></textarea>`;
  const list = byDate('diary').filter(x => x.data.type === dtab && JSON.stringify(x.data.f).toLowerCase().includes(dsearch.toLowerCase()));
  return `<section class="wide"><h2>Escribir · ${esc(DIARY[dtab][0])}</h2><small>Rellena solo lo que quieras.</small><form id="newdiary">
      <input type="date" name="date" value="${today()}" max="${today()}" required aria-label="Fecha">
      ${visible.map(field).join('')}<details><summary>Más detalles (opcional)</summary>${fields.map((_,i)=>i).filter(i=>!visible.includes(i)).map(field).join('')}</details>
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
  const v = Object.fromEntries(new FormData(e.target)), f = DIARY[dtab][1].map((l, i) => String(v['f' + i]||'').trim());
  if (f.some(Boolean)) put(crypto.randomUUID(), 'diary', {type: dtab, date: v.date, f});
});

// Vida personal: registros independientes que reutilizan records y put().
const PERSONAL_TABS = [['personal','Diario'],['biblia','Biblia'],['acto','Buenos actos'],['lecturas','Lecturas'],['clinica','Prácticas clínicas'],['conduccion','Conducción']];
let personalTab = 'personal', personalEdit = {}, bookFilter = 'todos', practiceFilter = '', driveFilter = '';
const BOOK_STATES = ['Quiero leer','Leyendo','Pausado','Terminado','Abandonado'];
// Las prácticas se asocian a las asignaturas de Estudio, no a especialidades genéricas.
const clinicalSubjects=()=>{const subjects=all('subject').filter(x=>x.data.name);return subjects.length?[...new Set(subjects.map(x=>x.data.name))].sort((a,b)=>a.localeCompare(b,'es')):SUBJECTS.map(([name])=>name);};
const clinicalClass=v=>{const linked=items[v.sub];return linked&&linked.kind==='subject'&&!linked.deleted?linked.data.name:v.specialty||'Sin asignatura';};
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
  return `<section class="wide"><h2>Resumen de lecturas</h2><p><b>${finished.length}</b> libros terminados este año · <b>${decimalES(sum(thisMonth,'pages'))}</b> páginas este mes · <b>${timeText(sum(thisMonth,'min'))}</b> de lectura este mes</p>
      <p>${activeReading(thisYear).length ? `${new Set(activeReading(thisYear).map(x=>x.data.date)).size} días con lectura registrada en ${currentYear()}.` : 'Todavía no hay sesiones de lectura este año.'}</p></section>
    <section><h2>Objetivos de lectura de ${currentYear()}</h2>${readingGoal('Libros terminados',finished.length,+targets.books||0)}${readingGoal('Páginas leídas',sum(thisYear,'pages'),+targets.pages||0)}${readingGoal('Minutos de lectura',sum(thisYear,'min'),+targets.minutes||0)}
      <details><summary>Establecer objetivos (opcional)</summary><form id="personal-reading-goals">${pNum(targets,'books','Libros al año',0,1000)}${pNum(targets,'pages','Páginas al año',0,1000000)}${pNum(targets,'minutes','Minutos al año',0,525600)}<small>Deja 0 si no quieres fijar ese objetivo.</small><div class="row"><button class="main">Guardar objetivos</button></div></form></details></section>
    <section id="personal-reading-form"><h2>${re ? 'Editar sesión de lectura' : 'Registrar lectura'}</h2>${books.length ? `<form id="personal-reading">
      <label>Libro<select name="book" required><option value="">Elige un libro</option>${books.map(x=>`<option value="${esc(x.id)}" ${r.book===x.id?'selected':''}>${esc(x.data.title)}</option>`).join('')}</select></label>
      ${pDate(r,'date','Fecha',true)}${pNum(r,'pages','Páginas leídas en esta sesión',0,10000)}${pNum(r,'min','Minutos de lectura',0,1440)}<details><summary>Añadir una nota (opcional)</summary>${pArea(r,'note','Notas de la lectura')}</details>${pFormEnd('reading',re)}</form><small>Con introducir páginas o minutos puedes registrar la sesión. Se marcará automáticamente el hábito Leer.</small>`:pEmpty('Añade primero un libro a tu biblioteca.')}</section>
    <section class="wide" id="personal-book-form"><h2>${be ? 'Editar libro' : 'Añadir libro'}</h2><form id="personal-book">
      <div class="row"><div class="grow">${pText(b,'title','Título',true)}</div><div class="grow">${pText(b,'author','Autor')}</div></div><div class="row"><div class="grow">${pSelect(b,'status','Estado',BOOK_STATES,true,'')}</div></div><details><summary>Más datos del libro (opcional)</summary>${pText(b,'genre','Género')}
      <div class="row"><div class="grow">${pNum(b,'total','Páginas totales (opcional)',1,100000)}</div><div class="grow">${pNum(b,'base','Páginas leídas antes de registrar sesiones',0,100000)}</div></div><small>El progreso suma esas páginas iniciales y todas las sesiones registradas. No anotes otra vez páginas que ya has registrado.</small>
      <div class="row"><div class="grow">${pDate(b,'start','Fecha de inicio')}</div><div class="grow">${pDate(b,'finish','Fecha de finalización')}</div><div class="grow">${pNum(b,'rating','Valoración (1–5)',1,5,0.5)}</div></div>
      ${pArea(b,'notes','Notas y opinión')}${pArea(b,'quotes','Frases favoritas o referencias')}${pArea(b,'lessons','Enseñanzas')}</details>${pFormEnd('book',be)}</form></section>
    <section class="wide"><h2>Mi biblioteca</h2><label>Mostrar <select id="personal-book-filter">${statuses.map(x=>`<option value="${esc(x)}" ${bookFilter===x?'selected':''}>${x==='todos'?'Todos':esc(x)}</option>`).join('')}</select></label>
      ${books.filter(x=>bookFilter==='todos'||x.data.status===bookFilter).map(x=>{const v=x.data, p=readProgress(x); return `<article style="border-bottom:1px solid currentColor;padding:12px 0"><h3>${esc(v.title)}</h3><p>${esc(v.author)}${v.genre?' · '+esc(v.genre):''} · ${esc(v.status)}${v.rating?' · '+decimalES(+v.rating)+'/5':''}</p><p><b>${decimalES(p)}</b>${v.total?' de '+decimalES(+v.total):''} páginas${v.total?' · '+Math.round(p/+v.total*100)+'%':''}</p>${v.total?`<progress max="${+v.total}" value="${Math.min(p,+v.total)}" aria-label="Progreso del libro"></progress><small>${Math.max(0,+v.total-p)} páginas restantes</small>`:''}${pLine('Inicio',v.start?es(v.start):'')}${pLine('Finalizado',v.finish?es(v.finish):'')}
      ${v.notes||v.quotes||v.lessons?`<details><summary>Ver notas</summary>${pLine('Notas',v.notes)}${pLine('Frases',v.quotes)}${pLine('Enseñanzas',v.lessons)}</details>`:''}<div class="row">${pButtons(x)}${v.status!=='Terminado'?`<button data-a="p-finish-book" data-id="${esc(x.id)}">Marcar terminado</button>`:''}</div></article>`;}).join('') || pEmpty('No hay libros en esta vista.')}</section>
    <section class="wide"><h2>Historial de lectura</h2>${reads.length?`<ul>${reads.map(x=>`<li><span><b>${esc(bookName(x))}</b><br><small>${es(x.data.date)} · ${decimalES(+x.data.pages||0)} páginas · ${decimalES(+x.data.min||0)} min</small>${x.data.note?`<br>${esc(x.data.note)}`:''}</span>${pButtons(x)}</li>`).join('')}</ul>`:pEmpty('Aún no has registrado sesiones.')}</section>`;
}
function clinicView() {
  const list = byDate('clinical'), year = list.filter(x=>inYear(x.data.date)), edit = pEditing('clinical'), f = edit?{...edit.data,specialty:clinicalClass(edit.data)}:{date:today()};
  const groups = new Map();
  list.forEach(x=>{const a=x.data, k=`${clinicalClass(a).toLocaleLowerCase('es')} | ${a.procedure.trim().toLocaleLowerCase('es')}`;if(!groups.has(k))groups.set(k,{latest:x,count:0}); groups.get(k).count++;});
  const labels = [['activities','Actividades realizadas'],['techniques','Técnicas practicadas'],['materials','Materiales utilizados'],['learned','Qué he aprendido'],['difficulty','Qué me ha resultado difícil'],['errors','Errores que quiero evitar'],['doubt','Dudas pendientes'],['review','Qué necesito repasar'],['improve','Qué quiero mejorar'],['note','Observaciones']];
  const classes=clinicalSubjects();
  const offered=[...new Set([...classes,...(edit?[f.specialty]:[])].filter(Boolean))];
  const filterClasses=[...new Set([...classes,...list.map(x=>clinicalClass(x.data))])];
  return `<section class="wide"><h2>Mi progreso clínico</h2><p><b>${year.length}</b> registros este año · <b>${new Set(year.map(x=>x.data.date)).size}</b> días de prácticas · <b>${groups.size}</b> competencias registradas en total.</p><small>Diario de aprendizaje, no historia clínica. No anotes nombres, iniciales, fotografías, citas, números de historia ni información que identifique a pacientes. Registra solo técnicas y aprendizajes generales.</small></section>
  <section class="wide" id="personal-clinical-form"><h2>${edit?'Editar práctica':'Registrar práctica'}</h2><form id="personal-clinical">${pDate(f,'date','Fecha',true)}
    <div class="row"><div class="grow">${pSelect(f,'specialty','Asignatura de prácticas',offered,true,'Elige tu asignatura')}</div><div class="grow">${pText(f,'procedure','Procedimiento o competencia (sin datos de pacientes)',true)}</div></div>
    ${pArea(f,'learned','¿Qué he aprendido hoy?',4)}
    <details><summary>Más detalles (opcional)</summary>${pSelect(f,'autonomy','Nivel de autonomía',COMPETENCE)}${pConf(f)}${labels.filter(([k])=>k!=='learned').map(([k,l])=>pArea(f,k,l)).join('')}</details>${pFormEnd('clinical',edit)}</form></section>
  <section class="wide"><h2>Competencias clínicas</h2>${groups.size?`<div class="tabla"><table><thead><tr><th>Asignatura / procedimiento</th><th>Registros</th><th>Última valoración</th></tr></thead><tbody>${[...groups.values()].map(g=>`<tr><th>${esc(clinicalClass(g.latest.data))}<br><small>${esc(g.latest.data.procedure)}</small></th><td>${g.count}</td><td>${esc(g.latest.data.autonomy||'Sin valorar')}<br><small>${es(g.latest.data.date)}</small></td></tr>`).join('')}</tbody></table></div>`:pEmpty('Aquí verás las técnicas que vas practicando y tu última valoración de cada una.')}</section>
  <section class="wide"><h2>Historial de prácticas</h2><label>Filtrar por asignatura<select id="personal-practice-filter"><option value="">Todas</option>${filterClasses.map(k=>`<option ${practiceFilter===k?'selected':''}>${esc(k)}</option>`).join('')}</select></label>
    ${list.filter(x=>!practiceFilter||clinicalClass(x.data)===practiceFilter).map(x=>{const v=x.data, linked=items['clinical-doubt:'+x.id];return `<article style="border-bottom:1px solid currentColor;padding:12px 0"><h3>${esc(v.procedure)}</h3><p>${es(v.date)} · ${esc(clinicalClass(v))}</p>${pLine('Autonomía',v.autonomy)}${pLine('Confianza',v.confidence?`${v.confidence}/5`:'')}${labels.map(([k,l])=>pLine(l,v[k])).join('')}<div class="row">${pButtons(x)}${v.doubt?linked&&!linked.deleted?'<small>Duda añadida a tareas.</small>':`<button data-a="p-clinic-task" data-id="${esc(x.id)}">Añadir duda a tareas</button>`:''}</div></article>`;}).join('')||pEmpty('No hay prácticas en esta vista.')}</section>`;
}
function drivingView() {
  const list=byDate('driving'), year=list.filter(x=>inYear(x.data.date)), month=list.filter(x=>inMonth(x.data.date));
  const rated=year.filter(x=>+x.data.confidence>=1), latest=rated[0], e=pEditing('driving'), f=e?.data||{date:today(), skills:[]};
  const ratedSkills=DRIVE_SKILLS.map(k=>[k,year.filter(x=>x.data.skills?.includes(k)).length]).filter(x=>x[1]);
  return `<section class="wide"><h2>Mi progreso al volante</h2><p><b>${new Set(year.map(x=>x.data.date)).size}</b> días conduciendo este año · <b>${timeText(sum(year,'min'))}</b> · <b>${decimalES(sum(year,'km'))} km</b> registrados.</p><p>Este mes: ${month.length} trayectos · ${timeText(sum(month,'min'))}. Última confianza registrada este año: ${latest?`${latest.data.confidence}/5 (${es(latest.data.date)})`:'sin valorar'}.</p><small>Registra cada trayecto únicamente después de aparcar, nunca mientras conduces.</small></section>
    <section id="personal-driving-form"><h2>${e?'Editar trayecto':'Registrar trayecto'}</h2><form id="personal-driving">${pDate(f,'date','Fecha',true)}${pNum(f,'min','Duración (minutos)',1,1440,1,true)}${pSelect(f,'route','Tipo de trayecto',DRIVE_TYPES,true,'Elige el tipo')}${pArea(f,'learned','¿Cómo ha ido? (opcional)',3)}<details><summary>Más detalles (opcional)</summary>${pNum(f,'km','Distancia aproximada (km)',0,2000,0.1)}${pSelect(f,'company','¿Iba sola o acompañada?',['Sola','Acompañada'])}${pConf(f)}<h3>Situaciones practicadas</h3>${DRIVE_SKILLS.map(k=>`<label class="row"><input type="checkbox" name="skill" style="width:auto" value="${esc(k)}" ${f.skills?.includes(k)?'checked':''}> ${esc(k)}</label>`).join('')}${pArea(f,'difficulty','Dificultades')}${pArea(f,'improve','Qué quiero mejorar')}</details>${pFormEnd('driving',e)}</form></section>
    <section><h2>Situaciones practicadas este año</h2>${ratedSkills.length?`<ul>${ratedSkills.map(([k,n])=>`<li><span>${esc(k)}</span><b>${n}</b></li>`).join('')}</ul>`:pEmpty('Las situaciones aparecerán cuando registres trayectos.')}
      <h2>Evolución de confianza</h2>${rated.length?`<ul>${rated.slice(0,12).map(x=>`<li><span>${es(x.data.date)}<br><progress max="5" value="${+x.data.confidence}" aria-label="Confianza ${x.data.confidence} de 5"></progress></span><b>${x.data.confidence}/5</b></li>`).join('')}</ul>`:pEmpty('Valora tu confianza tras un trayecto para ver la evolución.')}</section>
    <section class="wide"><h2>Historial de conducción</h2><label>Tipo de trayecto<select id="personal-drive-filter"><option value="">Todos</option>${DRIVE_TYPES.map(k=>`<option ${driveFilter===k?'selected':''}>${esc(k)}</option>`).join('')}</select></label>
      ${list.filter(x=>!driveFilter||x.data.route===driveFilter).map(x=>{const v=x.data;return `<article style="border-bottom:1px solid currentColor;padding:12px 0"><h3>${es(v.date)} · ${esc(v.route)}</h3><p>${+v.min} min${v.km!==''&&v.km!==undefined?` · ${decimalES(+v.km)} km`:''}${v.company?' · '+esc(v.company):''}</p>${pLine('Confianza',v.confidence?`${v.confidence}/5`:'')}${pLine('Práctica',(v.skills||[]).join(', '))}${pLine('Dificultades',v.difficulty)}${pLine('Aprendizaje',v.learned)}${pLine('Para mejorar',v.improve)}<div class="row">${pButtons(x)}</div></article>`;}).join('')||pEmpty('No hay trayectos en esta vista.')}</section>`;
}

const BIBLE_PLAN=[["Matthew",1,23,"Dios con nosotros","Mateo presenta el nacimiento de Jesús como el cumplimiento de la esperanza de que Dios se acerque a su pueblo.","Matthew presents Jesus' birth as the fulfilment of the hope that God would come near to his people.","¿En qué momento de hoy necesito recordar que Dios está conmigo?"],["Matthew",2,10,"Alegría y búsqueda","Los magos, que habían emprendido un camino para encontrar a Jesús, se llenan de alegría al reconocer la señal que buscaban.","The wise men, who had set out to find Jesus, rejoice when they recognise the sign they were seeking.","¿Qué pequeño motivo de alegría puedo agradecer hoy?"],["Matthew",3,17,"Amor antes del logro","En el bautismo de Jesús, el Padre expresa su amor por él. Su identidad no depende de demostrar resultados ante otros.","At Jesus' baptism, the Father expresses his love for him. His identity does not depend on proving himself to others.","¿Qué cambiaría si recordara que mi valor no depende de mis notas?"],["Matthew",4,19,"Seguir a Jesús","Jesús llama a pescadores corrientes para acompañarlo y aprender una nueva manera de vivir y servir.","Jesus calls ordinary fishermen to follow him and learn a new way to live and serve.","¿Qué pequeño gesto de servicio puedo practicar hoy?"],["Matthew",5,9,"Construir paz","En las bienaventuranzas, Jesús bendice a quienes trabajan por la paz, no solo a quienes evitan los conflictos.","In the Beatitudes, Jesus blesses those who actively make peace, not merely those who avoid conflict.","¿Hay una relación en la que pueda ser más paciente y conciliadora?"],["Matthew",6,33,"Prioridades","En el Sermón del Monte, Jesús anima a buscar el reino de Dios y su justicia en lugar de dejar que las preocupaciones gobiernen nuestra vida.","In the Sermon on the Mount, Jesus encourages us to seek God's kingdom and righteousness rather than let worries rule our lives.","¿Qué prioridad de hoy refleja realmente mis valores?"],["Matthew",7,12,"Tratar bien a otros","Jesús resume una forma concreta de amar al prójimo: tomar la iniciativa de tratar a los demás con la consideración que deseamos recibir.","Jesus sums up a practical way to love our neighbour: take the initiative to treat others with the consideration we would want.","¿Cómo puedo tratar hoy a alguien como me gustaría que me tratara?"],["Matthew",8,26,"Confianza en la tormenta","Los discípulos temen por su vida durante una tormenta; Jesús los invita a confiar en él. La fe no significa que nunca sintamos miedo.","The disciples fear for their lives in a storm; Jesus invites them to trust him. Faith does not mean never feeling afraid.","¿Qué preocupación podría poner en manos de Dios sin dejar de hacer lo que me corresponde?"],["Matthew",9,36,"Compasión","Jesús mira a las multitudes con compasión porque reconoce su necesidad de cuidado y orientación.","Jesus looks on the crowds with compassion because he recognises their need for care and guidance.","¿A quién puedo escuchar con más atención hoy?"],["Matthew",10,8,"Dar generosamente","Al enviar a sus discípulos, Jesús relaciona el don recibido con la generosidad hacia otros, sin convertirlo en una transacción.","When sending out his disciples, Jesus connects what they have freely received with generosity toward others, rather than a transaction.","¿Qué don, tiempo o habilidad puedo compartir?"],["Matthew",11,28,"Descanso","Jesús invita a quienes están cansados y cargados a acudir a él. El descanso espiritual no exige aparentar que podemos con todo.","Jesus invites the weary and burdened to come to him. Spiritual rest does not require pretending we can manage everything.","¿Qué carga puedo reconocer y entregar a Dios hoy?"],["Matthew",12,7,"Misericordia","Jesús responde a una acusación religiosa recordando que la misericordia es fundamental y no debe quedar escondida detrás de las normas.","Jesus responds to a religious accusation by reminding his listeners that mercy is central and should not be hidden behind rules.","¿Cómo puedo ser compasiva con alguien que ha cometido un error?"],["Matthew",13,23,"Una fe que crece","En la parábola del sembrador, la buena tierra representa a quien escucha, comprende y permite que la enseñanza dé fruto.","In the parable of the sower, good soil represents someone who hears, understands and allows the teaching to bear fruit.","¿Qué enseñanza quiero poner en práctica de verdad?"],["Matthew",14,31,"Pedir ayuda","Cuando Pedro comienza a hundirse, Jesús lo sostiene. Incluso cuando la confianza flaquea, Pedro puede pedir ayuda.","When Peter begins to sink, Jesus reaches out to him. Even when trust wavers, Peter can ask for help.","¿Dónde me cuesta pedir ayuda cuando la necesito?"],["Matthew",15,18,"Palabras y corazón","Jesús relaciona lo que sale de nuestra boca con las disposiciones del corazón. Las palabras son una oportunidad de cuidar o herir.","Jesus connects what comes out of our mouths with the attitudes of our hearts. Words can be an opportunity to care or to hurt.","¿Cómo quiero hablar hoy a las personas que me rodean?"],["Matthew",16,24,"Elegir el camino","Seguir a Jesús implica una decisión de orientar la vida hacia él, incluso cuando exige renunciar al egoísmo o a la comodidad.","Following Jesus is a choice to direct our lives toward him, even when it means giving up selfishness or comfort.","¿Qué actitud egoísta podría dejar a un lado hoy?"],["Matthew",17,20,"Fe sincera","Jesús usa la imagen de una semilla diminuta para hablar de la fe. No se trata de una fórmula para obtener cualquier resultado que deseemos.","Jesus uses the image of a tiny seed to speak about faith. It is not a formula for obtaining every result we desire.","¿Qué pequeño paso de confianza puedo dar?"],["Matthew",18,22,"Perdonar","Al responder a Pedro, Jesús presenta el perdón como una actitud generosa, no como una cuenta limitada de ofensas. Perdonar no obliga a tolerar el daño.","In replying to Peter, Jesus presents forgiveness as a generous attitude, not a limited tally of offences. Forgiveness does not require tolerating harm.","¿Hay algo que pueda comenzar a soltar sin dejar de cuidar mis límites?"],["Matthew",19,26,"Esperanza","Tras una conversación sobre la riqueza y la salvación, Jesús recuerda que la obra de Dios no se reduce a lo que podemos lograr solos.","After a conversation about wealth and salvation, Jesus reminds his disciples that God's work is not limited to what we can achieve alone.","¿Qué situación me invita a confiar en Dios más que en mi propio control?"],["Matthew",20,28,"Servir","Jesús explica su misión a discípulos preocupados por la posición y el poder. Su ejemplo invierte esa lógica mediante el servicio.","Jesus explains his mission to disciples concerned with status and power. His example reverses that logic through service.","¿Dónde puedo ayudar sin buscar reconocimiento?"],["Matthew",21,13,"Un lugar de oración","En el templo, Jesús defiende el propósito de un espacio destinado a la oración frente a su uso interesado.","In the temple, Jesus defends the purpose of a place meant for prayer against its exploitation for personal gain.","¿Qué espacio o momento puedo reservar hoy para orar?"],["Matthew",22,39,"Amar al prójimo","Jesús vincula el amor a Dios con el amor al prójimo. La relación con Dios se expresa también en cómo tratamos a las personas.","Jesus connects love for God with love for our neighbour. Our relationship with God is also expressed in how we treat people.","¿Qué puede significar amar a mi prójimo en la universidad hoy?"],["Matthew",23,11,"Humildad","Jesús critica la búsqueda de prestigio religioso y propone el servicio como una forma distinta de entender la grandeza.","Jesus critiques the pursuit of religious prestige and offers service as a different understanding of greatness.","¿Qué podría hacer sin esperar aplausos o reconocimiento?"],["Matthew",24,44,"Vivir despierta","Jesús llama a estar preparados para lo que no podemos predecir. La invitación es a una vida fiel, no a vivir en ansiedad por fechas.","Jesus calls his followers to be ready for what they cannot predict. The invitation is to faithful living, not anxiety about dates.","¿Qué decisión de hoy me ayuda a vivir de acuerdo con mi fe?"],["Matthew",25,40,"Cuidar a los pequeños","En la escena del juicio, Jesús se identifica con las personas necesitadas. El cuidado concreto del vulnerable tiene un profundo significado espiritual.","In the scene of judgement, Jesus identifies with people in need. Practical care for the vulnerable carries deep spiritual meaning.","¿A quién puedo aportar un poco de cuidado hoy?"],["Matthew",26,41,"Orar en momentos difíciles","En Getsemaní, Jesús pide a sus discípulos que permanezcan atentos y oren al afrontar una noche difícil; reconoce su fragilidad humana.","In Gethsemane, Jesus asks his disciples to stay watchful and pray as they face a difficult night; he acknowledges human weakness.","¿Qué momento de tentación o cansancio puedo afrontar con oración y prudencia?"],["Matthew",27,54,"Reconocer a Jesús","El relato de la crucifixión muestra a un centurión reconociendo algo extraordinario acerca de Jesús, aun en medio del sufrimiento.","The crucifixion narrative shows a centurion recognising something extraordinary about Jesus, even amid suffering.","¿Qué me enseña la entrega de Jesús sobre el amor?"],["Matthew",28,20,"Presencia y misión","Al final del Evangelio, Jesús envía a sus discípulos a enseñar y promete estar con ellos. La misión no se realiza en soledad.","At the end of the Gospel, Jesus sends his disciples to teach and promises to be with them. Their mission is not carried out alone.","¿Cómo puedo llevar mi fe a un gesto cotidiano?"],["Mark",1,17,"Un nuevo propósito","Marcos comienza mostrando cómo Jesús llama a sus primeros discípulos a seguirle y participar en su misión.","Mark begins by showing Jesus calling his first disciples to follow him and share in his mission.","¿Qué significa seguir a Jesús en mi rutina real?"],["Mark",2,17,"Gracia para quien necesita","Jesús comparte mesa con personas despreciadas y responde que ha venido a llamar a quienes necesitan sanar, no a recompensar la autosuficiencia.","Jesus shares a table with people who are looked down on and says he has come to call those in need of healing, not reward self-sufficiency.","¿Puedo aceptar que necesito gracia y también ofrecérsela a otros?"],["Mark",3,35,"Una nueva familia","Jesús amplía la idea de familia a quienes viven conforme a la voluntad de Dios. La comunidad de fe puede ofrecer pertenencia.","Jesus expands the idea of family to those who do God's will. A community of faith can offer belonging.","¿Cómo puedo cuidar o fortalecer mi comunidad?"],["Mark",4,39,"Paz en la incertidumbre","En una tormenta que asusta a los discípulos, Jesús muestra autoridad. El relato invita a mirar a Cristo en medio del miedo.","In a storm that frightens the disciples, Jesus shows authority. The story invites us to look to Christ amid fear.","¿Qué me ayuda a recuperar la calma sin negar mis dificultades?"],["Mark",5,36,"Confiar en Jesús","Jesús habla a Jairo cuando recibe noticias dolorosas. El relato anima a confiar en su presencia, sin prometer que cada pérdida se resolverá como esperamos.","Jesus speaks to Jairus when he receives painful news. The story encourages trust in his presence without promising that every loss will resolve as we wish.","¿Qué miedo puedo compartir con Dios en oración?"],["Mark",6,34,"Mirar con compasión","Al encontrar a una multitud necesitada, Jesús no la trata como una molestia: se compadece y comienza a enseñar.","When Jesus encounters a crowd in need, he does not treat them as an inconvenience: he has compassion and begins to teach.","¿A quién podría dedicar hoy un poco más de paciencia?"],["Mark",7,15,"Cuidar lo interior","Jesús lleva la atención de las prácticas exteriores a la condición del corazón. La fe no consiste solamente en cuidar apariencias.","Jesus shifts attention from outward practices to the condition of the heart. Faith is not merely about appearances.","¿Qué intención quiero cuidar detrás de mis acciones?"],["Mark",8,36,"Lo verdaderamente valioso","Jesús pregunta qué se gana al obtener todo a costa de perder la propia vida. Invita a reconsiderar aquello que entendemos como éxito.","Jesus asks what is gained by obtaining everything at the cost of one's own life. He invites us to reconsider what we mean by success.","¿Qué no quiero sacrificar por conseguir mis objetivos?"],["Mark",9,35,"Ser la última para servir","Cuando los discípulos discuten sobre quién es el mayor, Jesús les enseña a situar el servicio por encima de la comparación.","When the disciples argue about who is greatest, Jesus teaches them to place service above comparison.","¿Qué pasaría si hoy dejo de compararme y me centro en ayudar?"],["Mark",10,45,"Amor que se entrega","Jesús describe su misión como servicio y entrega, contraponiéndola al deseo humano de dominar a los demás.","Jesus describes his mission as service and self-giving, contrasting it with the human desire to dominate others.","¿Cómo puedo ser generosa sin pasar por encima de mis propios límites?"],["Mark",11,25,"Soltar el resentimiento","Jesús relaciona la oración con la disposición a perdonar. Invita a llevar a Dios aquello que nos pesa en nuestras relaciones.","Jesus connects prayer with a willingness to forgive. He invites us to bring to God what weighs on us in our relationships.","¿Qué resentimiento podría empezar a trabajar con honestidad?"],["Mark",12,30,"Amar con toda la vida","Al preguntar por el mandamiento principal, Jesús señala un amor a Dios que abarca el corazón, la mente y las fuerzas.","Asked about the greatest commandment, Jesus points to love for God encompassing the heart, mind and strength.","¿Cómo pueden mi estudio, descanso y decisiones reflejar ese amor?"],["Mark",13,33,"Atención y constancia","Jesús llama a sus discípulos a permanecer atentos, pues el momento futuro no está bajo su control. La vigilancia puede entenderse como fidelidad cotidiana.","Jesus calls his disciples to stay attentive because the future timing is not under their control. Watchfulness can be understood as daily faithfulness.","¿Qué hábito me ayuda a estar presente y actuar con intención?"],["Mark",14,36,"Oración honesta","En Getsemaní, Jesús expresa su deseo con sinceridad y se entrega a la voluntad del Padre. La oración puede contener temor y confianza a la vez.","In Gethsemane, Jesus expresses his desire honestly and surrenders to the Father's will. Prayer can hold fear and trust at the same time.","¿Qué deseo necesito expresar a Dios con sinceridad?"],["Mark",15,39,"Ver el amor en la cruz","Un centurión reconoce a Jesús en la crucifixión. Marcos presenta ese momento doloroso como revelador de quién es Cristo.","A centurion recognises Jesus at the crucifixion. Mark presents that painful moment as revealing who Christ is.","¿Qué me enseña Jesús acerca de la valentía y el amor?"],["Mark",16,6,"Esperanza de resurrección","Las mujeres escuchan el anuncio de que Jesús ha resucitado. El Evangelio sitúa la esperanza cristiana más allá de la muerte.","The women hear the announcement that Jesus has risen. The Gospel places Christian hope beyond death.","¿Qué esperanza puedo llevar a un día que parece difícil?"],["Luke",1,37,"Lo posible para Dios","El anuncio a María presenta el nacimiento de Jesús dentro de una historia de esperanza. La capacidad de Dios supera la nuestra; no es una promesa de conseguir cualquier deseo.","The announcement to Mary places Jesus' birth within a story of hope. God's capacity exceeds ours; this is not a promise of obtaining every wish.","¿Qué situación puedo vivir con esperanza sin obsesionarme con controlarla?"],["Luke",2,14,"Paz y alegría","Los ángeles anuncian el nacimiento de Jesús con alabanza y una promesa de paz vinculada a la acogida de Dios.","The angels announce Jesus' birth with praise and a promise of peace connected with God's welcome.","¿Cómo puedo traer un poco de paz a mi entorno?"],["Luke",3,11,"Compartir","Juan el Bautista pide a quienes escuchan que traduzcan el cambio de corazón en generosidad concreta con quien carece de lo necesario.","John the Baptist asks his listeners to turn a change of heart into practical generosity toward those who lack necessities.","¿Tengo algo que pueda compartir hoy con alguien?"],["Luke",4,18,"Buenas noticias","Jesús lee una profecía que presenta su misión como buena noticia para los pobres y liberación para quienes sufren opresión.","Jesus reads a prophecy presenting his mission as good news for the poor and liberation for those who suffer oppression.","¿Cómo puedo acercarme con dignidad a alguien que sufre?"],["Luke",5,32,"Una nueva oportunidad","Jesús explica que su misión incluye llamar a las personas al arrepentimiento. Acercarse a él implica reconocer errores y abrirse al cambio.","Jesus explains that his mission includes calling people to repentance. Drawing near to him involves acknowledging mistakes and opening ourselves to change.","¿Qué error puedo reconocer y transformar en aprendizaje?"],["Luke",6,31,"Reciprocidad activa","En sus enseñanzas sobre el amor, Jesús anima a tomar la iniciativa de tratar bien a otros, incluso cuando no es fácil.","In his teaching about love, Jesus encourages taking the initiative to treat others well, even when it is not easy.","¿Con qué persona puedo practicar hoy la amabilidad?"],["Luke",7,47,"Amor y gratitud","En casa de un fariseo, Jesús destaca el amor de una mujer que ha recibido perdón, confrontando la mirada que la reduce a su pasado.","In a Pharisee's home, Jesus highlights the love of a woman who has received forgiveness, confronting a view that reduces her to her past.","¿Cómo puedo mostrar gratitud por las oportunidades que he recibido?"],["Luke",8,15,"Paciencia y fruto","En la parábola del sembrador, Jesús habla de conservar la palabra con un corazón dispuesto y producir fruto mediante la perseverancia.","In the parable of the sower, Jesus speaks of holding onto the word with a willing heart and bearing fruit through perseverance.","¿Qué buena decisión merece mi constancia, aunque sus resultados tarden?"],["Luke",9,23,"Una decisión diaria","Jesús describe el discipulado como una elección renovada cada día de seguir su camino y no poner el propio ego en el centro.","Jesus describes discipleship as a daily renewed choice to follow his way and not put one's own ego at the centre.","¿Qué pequeño gesto puede reflejar hoy mi decisión de seguirle?"],["Luke",10,27,"Amar a Dios y al prójimo","El diálogo que precede a la parábola del buen samaritano une el amor a Dios y al prójimo; Jesús lleva esa respuesta a la práctica.","The dialogue preceding the parable of the Good Samaritan joins love for God and neighbour; Jesus then makes the answer practical.","¿A quién podría ayudar hoy, aunque no sea de mi círculo habitual?"],["Luke",11,9,"Orar con perseverancia","Jesús anima a pedir, buscar y llamar en el contexto de la enseñanza sobre la oración. La relación con Dios incluye perseverar, no exigir resultados.","Jesus encourages asking, seeking and knocking in the context of his teaching on prayer. Relationship with God includes perseverance, not demanding results.","¿Qué petición quiero llevar a Dios esta semana?"],["Luke",12,32,"Vencer la ansiedad con confianza","Jesús habla a sus discípulos con ternura en un pasaje sobre las preocupaciones y el reino de Dios.","Jesus speaks tenderly to his disciples in a passage about worries and God's kingdom.","¿Qué preocupación puedo afrontar sin dejar que defina mi día?"],["Luke",13,24,"Una respuesta sincera","Jesús responde a una pregunta sobre la salvación con una invitación a tomar en serio la propia respuesta a Dios, en lugar de vivir pendiente de otros.","Jesus responds to a question about salvation with an invitation to take our own response to God seriously rather than focus on others.","¿Qué aspecto de mi vida espiritual quiero cuidar más?"],["Luke",14,11,"Humildad","Al observar la búsqueda de los mejores lugares en una comida, Jesús enseña a no construir la identidad a partir de la posición social.","Watching people seek the best seats at a meal, Jesus teaches them not to build identity on social status.","¿Puedo alegrarme por el éxito de alguien sin compararme?"],["Luke",15,7,"Volver a empezar","La parábola de la oveja perdida muestra la alegría de Dios por quien vuelve. Presenta el arrepentimiento dentro de una historia de búsqueda y acogida.","The parable of the lost sheep shows God's joy over someone who returns. It presents repentance within a story of searching and welcome.","¿En qué puedo volver a empezar con esperanza?"],["Luke",16,10,"Fidelidad en lo pequeño","Jesús relaciona la responsabilidad en cosas pequeñas con la confiabilidad en responsabilidades mayores.","Jesus connects responsibility in small matters with trustworthiness in greater responsibilities.","¿Qué pequeña tarea puedo hacer hoy con responsabilidad y cariño?"],["Luke",17,19,"Gratitud","Tras sanar a diez personas, Jesús destaca a quien regresa agradecido. La gratitud reconoce el bien recibido en lugar de darlo por sentado.","After healing ten people, Jesus highlights the one who returns grateful. Gratitude recognises the good received rather than taking it for granted.","¿Qué quiero agradecer a Dios y a alguien de mi entorno?"],["Luke",18,14,"Sinceridad ante Dios","En la parábola del fariseo y el publicano, Jesús valora la oración humilde frente a la autojustificación y la comparación con otros.","In the parable of the Pharisee and the tax collector, Jesus values humble prayer over self-justification and comparison with others.","¿Puedo presentarme a Dios tal como soy hoy?"],["Luke",19,10,"Encontrar lo perdido","En la historia de Zaqueo, Jesús explica que su misión busca y salva a quienes están perdidos. La acogida de Jesús abre espacio al cambio.","In Zacchaeus' story, Jesus explains that his mission seeks and saves the lost. Jesus' welcome makes room for change.","¿Cómo puedo dejar de etiquetar a las personas por su pasado?"],["Luke",20,25,"Responsabilidad y fe","Jesús responde a una pregunta política distinguiendo las obligaciones civiles de la entrega a Dios.","Jesus responds to a political question by distinguishing civic obligations from devotion to God.","¿Cómo puedo cumplir mis responsabilidades de manera coherente con mi fe?"],["Luke",21,19,"Perseverancia","En una enseñanza sobre tiempos difíciles, Jesús anima a sus seguidores a perseverar con fidelidad.","In a teaching about difficult times, Jesus encourages his followers to endure faithfully.","¿Qué me ayuda a perseverar sin exigirme perfección?"],["Luke",22,42,"Confiar en la voluntad de Dios","En el monte de los Olivos, Jesús presenta al Padre su deseo y acepta caminar hacia lo que viene. La oración es honesta incluso en el sufrimiento.","On the Mount of Olives, Jesus brings his desire to the Father and accepts what lies ahead. Prayer is honest even in suffering.","¿Qué situación quisiera entregar a Dios en vez de intentar controlar?"],["Luke",23,43,"Gracia y esperanza","En la cruz, Jesús responde a una petición de misericordia con esperanza. La gracia no se presenta como un premio al historial perfecto.","On the cross, Jesus responds to a request for mercy with hope. Grace is not presented as a reward for a perfect record.","¿Cómo puedo recordar hoy que siempre hay lugar para volver a Dios?"],["Luke",24,32,"Reconocer a Cristo","Los discípulos de Emaús comprenden retrospectivamente que Jesús estaba con ellos mientras les explicaba las Escrituras.","The disciples on the road to Emmaus realise in hindsight that Jesus was with them as he explained the Scriptures.","¿Qué aprendizaje reciente me ha acercado a Dios?"],["John",1,14,"Dios cercano","Juan presenta a la Palabra hecha carne: en Jesús, Dios se acerca a nuestra condición humana con gracia y verdad.","John presents the Word made flesh: in Jesus, God comes near to our human condition with grace and truth.","¿Qué significa para mí que Dios conozca la experiencia humana?"],["John",2,5,"Confianza y obediencia","En las bodas de Caná, María orienta a los servidores hacia Jesús. La confianza se expresa atendiendo a lo que él dice.","At the wedding in Cana, Mary directs the servants toward Jesus. Trust is expressed through paying attention to what he says.","¿Qué enseñanza de Jesús quiero escuchar con más atención?"],["John",3,16,"Amor y confianza","En el diálogo con Nicodemo, Juan presenta el amor de Dios y la vida ofrecida mediante la fe en Jesús como centro del mensaje.","In the dialogue with Nicodemus, John presents God's love and the life offered through faith in Jesus as central to the message.","¿Cómo cambiaría mi manera de vivir si recordara hoy ese amor?"],["John",4,24,"Orar con sinceridad","En el encuentro con la mujer samaritana, Jesús enseña que adorar a Dios no se limita a un lugar: importa hacerlo con sinceridad espiritual.","In the encounter with the Samaritan woman, Jesus teaches that worshipping God is not limited to a place: sincere spiritual worship matters.","¿Cómo puedo encontrar hoy un momento de oración auténtica?"],["John",5,24,"Escuchar y confiar","Jesús presenta la escucha de su palabra y la fe como respuesta a la vida que Dios ofrece.","Jesus presents hearing his word and believing as the response to the life God offers.","¿Qué palabra de Jesús necesito recordar en mi día?"],["John",6,35,"Alimento espiritual","Tras alimentar a la multitud, Jesús se presenta como el pan de vida. La imagen dirige la atención de la necesidad material a la comunión con él.","After feeding the crowd, Jesus presents himself as the bread of life. The image directs attention from physical need to communion with him.","¿Qué alimenta mi vida interior además de las responsabilidades del día?"],["John",7,37,"Acudir a Jesús","Durante una fiesta, Jesús invita a quienes tienen sed a acudir a él. Juan conecta esa imagen con la vida del Espíritu.","During a festival, Jesus invites those who thirst to come to him. John connects this image with the life of the Spirit.","¿Qué necesidad interior puedo reconocer y llevar a Jesús?"],["John",8,12,"Luz para el camino","Jesús se presenta como la luz del mundo, invitando a seguirle como orientación para vivir.","Jesus presents himself as the light of the world, inviting people to follow him as a guide for life.","¿Qué decisión necesito iluminar con mis valores cristianos?"],["John",9,25,"Dar testimonio con honestidad","El hombre que recuperó la vista responde a las preguntas desde lo que sabe por experiencia, sin fingir conocer todas las respuestas.","The man who regained his sight responds from what he knows through experience, without pretending to have all the answers.","¿Qué puedo decir con honestidad de mi propia experiencia de fe?"],["John",10,10,"Vida plena","En la imagen del buen pastor, Jesús contrapone el daño a la vida que ofrece. La plenitud no se limita al éxito o la comodidad.","In the image of the good shepherd, Jesus contrasts harm with the life he offers. Fullness of life is not limited to success or comfort.","¿Qué experiencias me ayudan a vivir con sentido y no solo a hacer más?"],["John",11,25,"Esperanza ante la muerte","Al hablar con Marta tras la muerte de Lázaro, Jesús se presenta como resurrección y vida. La esperanza cristiana convive con el duelo real.","Speaking to Martha after Lazarus' death, Jesus presents himself as resurrection and life. Christian hope coexists with real grief.","¿Qué personas o situaciones quiero recordar hoy en oración?"],["John",12,26,"Seguir y servir","Jesús vincula el servicio a seguirle, en el contexto de su próxima entrega. Servir no es solo hacer tareas, sino orientar la vida hacia él.","Jesus links service with following him in the context of his coming sacrifice. Service is not merely doing tasks but directing life toward him.","¿Qué servicio cotidiano puedo realizar con intención?"],["John",13,34,"Amar como Jesús","Después del lavatorio de los pies, Jesús da a sus discípulos un mandamiento de amor que toma su propio ejemplo como medida.","After washing the disciples' feet, Jesus gives them a command to love that takes his own example as its measure.","¿Cómo puedo amar de una forma concreta, paciente y humilde?"],["John",14,27,"Una paz distinta","En su despedida, Jesús ofrece una paz que no depende de que todo resulte fácil. Habla a discípulos que pronto afrontarán dificultades.","In his farewell, Jesus offers a peace that does not depend on everything being easy. He speaks to disciples who will soon face difficulties.","¿Qué momento de hoy puedo vivir con calma y confianza?"],["John",15,5,"Permanecer","La imagen de la vid y los sarmientos enseña que la vida del discípulo depende de permanecer unido a Cristo para dar fruto.","The image of the vine and branches teaches that a disciple's fruitfulness depends on remaining connected to Christ.","¿Qué hábito sencillo me ayuda a mantener viva mi relación con Jesús?"],["John",16,33,"Ánimo en las dificultades","Jesús prepara a sus discípulos para dificultades reales y les transmite esperanza. La fe no elimina todos los problemas, pero ofrece una razón para confiar.","Jesus prepares his disciples for real difficulties and offers them hope. Faith does not remove every problem, but gives a reason to trust.","¿Cómo puedo afrontar con esperanza una dificultad de hoy?"],["John",17,21,"Unidad","Jesús ora para que sus seguidores vivan unidos. La unidad nace de una relación con Dios y no exige que todos tengan idénticas opiniones.","Jesus prays for his followers to live in unity. Unity grows from relationship with God and does not require identical opinions.","¿Dónde puedo buscar entendimiento y respeto entre diferencias?"],["John",18,37,"Vivir desde la verdad","Ante Pilato, Jesús relaciona su misión con dar testimonio de la verdad, incluso bajo presión.","Before Pilate, Jesus connects his mission with bearing witness to the truth, even under pressure.","¿En qué situación puedo actuar hoy con honestidad?"],["John",19,30,"La entrega de Jesús","El relato de la cruz culmina con las palabras finales de Jesús, que expresan la culminación de su misión de entrega.","The account of the cross culminates with Jesus' final words, expressing the completion of his self-giving mission.","¿Qué me invita a agradecer la entrega de Jesús?"],["John",20,29,"Fe y confianza","Jesús responde a Tomás y extiende una bienaventuranza a quienes creen sin haber visto. El texto reconoce el camino de quienes llegan a la fe de distintas maneras.","Jesus responds to Thomas and extends a blessing to those who believe without seeing. The text recognises the journeys of people who come to faith in different ways.","¿Qué preguntas puedo llevar a Dios sin sentir que debo esconderlas?"],["John",21,17,"Amor que cuida","Jesús restaura a Pedro mediante una conversación sobre el amor y le confía el cuidado de otros. El fracaso no tiene por qué ser el final del camino.","Jesus restores Peter through a conversation about love and entrusts him with caring for others. Failure need not be the end of the journey.","¿Qué he aprendido de estos Evangelios y cómo quiero llevarlo a mi vida?"]];
// Plan de Evangelios: un versículo por capítulo, en orden canónico.
// Comentarios y preguntas originales, no palabras del texto bíblico.
const BIBLE_CHAPTER_SUMMARIES=[["Mateo comienza con la genealogía de Jesús, vinculándolo con Abraham y David. Narra también cómo José recibe el anuncio de su nacimiento y acoge a María y al niño.","Matthew opens with Jesus' genealogy, linking him to Abraham and David. He also tells how Joseph receives the announcement of Jesus' birth and welcomes Mary and the child."],["Los magos buscan al recién nacido y lo honran. Ante la amenaza de Herodes, José lleva a su familia a Egipto y posteriormente se establece en Nazaret.","The wise men seek and honour the newborn child. Facing Herod's threat, Joseph takes his family to Egypt and later settles in Nazareth."],["Juan el Bautista llama al arrepentimiento y bautiza en el Jordán. Jesús se acerca para ser bautizado; el Espíritu desciende y una voz del cielo lo identifica como Hijo amado.","John the Baptist calls people to repentance and baptises in the Jordan. Jesus comes to be baptised; the Spirit descends and a heavenly voice identifies him as the beloved Son."],["Jesús afronta las tentaciones del desierto, comienza a anunciar el reino de Dios en Galilea y llama a sus primeros discípulos. Su actividad incluye enseñar, predicar y sanar.","Jesus faces temptation in the wilderness, begins proclaiming God's kingdom in Galilee and calls his first disciples. His ministry includes teaching, preaching and healing."],["El Sermón del Monte presenta las bienaventuranzas, la sal y la luz, y una manera de vivir la justicia que va más allá de las apariencias. Jesús aborda la reconciliación, la sinceridad y el amor incluso hacia los enemigos.","The Sermon on the Mount introduces the Beatitudes, salt and light, and a way of living righteousness that goes beyond appearances. Jesus addresses reconciliation, sincerity and love even for enemies."],["Jesús enseña a dar, orar y ayunar sin buscar reconocimiento, y ofrece el Padrenuestro. Invita a no vivir dominados por las riquezas o las preocupaciones y a poner primero el reino de Dios.","Jesus teaches giving, prayer and fasting without seeking recognition, and offers the Lord's Prayer. He invites people not to be ruled by wealth or worries and to put God's kingdom first."],["Jesús habla del juicio hacia otros, la oración y el trato al prójimo. Concluye el Sermón del Monte advirtiendo sobre falsos maestros y comparando a quienes practican sus palabras con quienes construyen sobre roca.","Jesus speaks about judging others, prayer and how to treat one's neighbour. He closes the Sermon on the Mount by warning about false teachers and comparing those who practise his words to builders on rock."],["Jesús sana a varias personas, escucha la petición de un centurión y muestra autoridad sobre una tormenta y fuerzas que oprimen. También explica que seguirle implica compromiso.","Jesus heals several people, hears a centurion's request and shows authority over a storm and oppressive forces. He also explains that following him demands commitment."],["Jesús perdona y sana a un paralítico, llama a Mateo y comparte mesa con personas despreciadas. Diversas curaciones y encuentros culminan con su compasión por las multitudes.","Jesus forgives and heals a paralysed man, calls Matthew and shares a table with people who are despised. Various healings and encounters culminate in his compassion for the crowds."],["Jesús envía a los doce discípulos a anunciar el reino y servir. Les explica cómo actuar, afrontar el rechazo y permanecer fieles aun en circunstancias difíciles.","Jesus sends the twelve disciples to proclaim the kingdom and serve. He explains how to act, face rejection and remain faithful even in difficult circumstances."],["Juan el Bautista pregunta desde la cárcel por Jesús, quien responde señalando lo que está ocurriendo en su misión. Jesús llama al arrepentimiento y ofrece descanso a los cansados.","John the Baptist asks about Jesus from prison, and Jesus answers by pointing to what is happening in his ministry. Jesus calls for repentance and offers rest to the weary."],["Surgen controversias sobre el sábado, las curaciones y la autoridad de Jesús. Él defiende la misericordia, habla de la condición del corazón y describe una familia unida por hacer la voluntad de Dios.","Controversies arise over the Sabbath, healings and Jesus' authority. He defends mercy, speaks of the condition of the heart and describes a family united by doing God's will."],["Mediante parábolas como el sembrador, la semilla de mostaza, el trigo y la cizaña, Jesús habla del reino de Dios y de las diversas respuestas a su mensaje. El capítulo termina con el rechazo en su tierra.","Through parables such as the sower, mustard seed, and wheat and weeds, Jesus speaks about God's kingdom and differing responses to his message. The chapter ends with rejection in his hometown."],["Se narra la muerte de Juan el Bautista. Jesús alimenta a una gran multitud, se retira a orar y camina sobre el agua; Pedro aprende sobre confianza cuando comienza a hundirse.","John the Baptist's death is recounted. Jesus feeds a large crowd, withdraws to pray and walks on water; Peter learns about trust when he begins to sink."],["Jesús cuestiona tradiciones que pueden ocultar el sentido de los mandamientos y enseña sobre la pureza del corazón. Atiende la petición de una mujer cananea, sana a muchos y alimenta a otra multitud.","Jesus challenges traditions that can hide the meaning of God's commandments and teaches about purity of heart. He hears a Canaanite woman's request, heals many and feeds another crowd."],["Jesús advierte contra la hipocresía y pregunta a sus discípulos quién creen que es. Pedro lo reconoce como el Mesías; Jesús anuncia su sufrimiento y explica el coste de seguirle.","Jesus warns against hypocrisy and asks his disciples who they think he is. Peter recognises him as the Messiah; Jesus announces his suffering and explains the cost of following him."],["Jesús se transfigura ante tres discípulos y es reconocido como Hijo amado. Después sana a un muchacho, enseña sobre la fe y se aborda el pago del impuesto del templo.","Jesus is transfigured before three disciples and recognised as the beloved Son. Afterwards he heals a boy, teaches about faith, and addresses payment of the temple tax."],["Jesús enseña sobre humildad, el cuidado de los pequeños, la búsqueda de quien se ha perdido y la reconciliación. La parábola del siervo que no perdona muestra la importancia de la misericordia.","Jesus teaches humility, care for the little ones, seeking those who have wandered, and reconciliation. The parable of the unforgiving servant shows the importance of mercy."],["Jesús responde preguntas sobre el matrimonio y el divorcio, bendice a los niños y conversa con un hombre rico acerca de la vida eterna. Invita a reconsiderar el apego a los bienes y a confiar en Dios.","Jesus answers questions about marriage and divorce, blesses children and speaks with a rich man about eternal life. He invites people to reconsider attachment to possessions and trust God."],["La parábola de los trabajadores de la viña presenta la generosidad del dueño. Jesús anuncia de nuevo su sufrimiento, enseña que la grandeza consiste en servir y sana a dos hombres ciegos.","The parable of the vineyard workers presents the owner's generosity. Jesus again predicts his suffering, teaches that greatness consists in serving and heals two blind men."],["Jesús entra en Jerusalén y actúa en el templo. Sus enseñanzas sobre la fe, la autoridad y las parábolas de los dos hijos y los labradores confrontan respuestas superficiales o interesadas a Dios.","Jesus enters Jerusalem and acts in the temple. His teachings about faith, authority and the parables of the two sons and the tenants confront superficial or self-interested responses to God."],["Jesús cuenta la parábola del banquete de bodas y responde a preguntas sobre impuestos, resurrección y mandamientos. Destaca el amor a Dios y al prójimo como fundamento de la vida fiel.","Jesus tells the parable of the wedding banquet and answers questions about taxes, resurrection and commandments. He highlights love for God and neighbour as the foundation of faithful living."],["Jesús critica la búsqueda de prestigio religioso, la incoherencia y el descuido de la justicia y misericordia. Su lamento por Jerusalén expresa el dolor de una invitación a Dios rechazada.","Jesus criticises the pursuit of religious prestige, inconsistency, and neglect of justice and mercy. His lament over Jerusalem expresses the grief of God's invitation being rejected."],["Ante preguntas sobre el templo y el futuro, Jesús describe dificultades, llama al discernimiento y anima a permanecer fieles y preparados. No ofrece una fecha que permita controlar lo que vendrá.","Answering questions about the temple and the future, Jesus describes hardships, calls for discernment and encourages faithful readiness. He does not provide a date that would allow people to control what is coming."],["Las parábolas de las diez vírgenes y los talentos invitan a la preparación y la responsabilidad. La escena de las ovejas y los cabritos vincula el juicio con el trato dado a las personas necesitadas.","The parables of the ten bridesmaids and the talents invite readiness and responsibility. The scene of the sheep and goats links judgement with the treatment of people in need."],["Mientras se prepara la detención de Jesús, una mujer lo unge. Jesús comparte la última cena, ora en Getsemaní, es arrestado y comparece ante las autoridades; Pedro niega conocerlo.","As Jesus' arrest is being planned, a woman anoints him. Jesus shares the Last Supper, prays in Gethsemane, is arrested and appears before the authorities; Peter denies knowing him."],["Jesús es llevado ante Pilato, condenado y crucificado. Se narran su muerte, las reacciones de quienes la presencian y su sepultura a cargo de José de Arimatea.","Jesus is brought before Pilate, condemned and crucified. His death, the reactions of witnesses and his burial by Joseph of Arimathea are recounted."],["Las mujeres reciben el anuncio de la resurrección y encuentran a Jesús. Él se reúne con sus discípulos y les confía la misión de hacer discípulos y enseñar, prometiendo su presencia.","The women receive the announcement of the resurrection and meet Jesus. He gathers his disciples and entrusts them with the mission of making disciples and teaching, promising his presence."],["Marcos presenta la misión de Juan el Bautista, el bautismo y las tentaciones de Jesús. Jesús anuncia el reino, llama a cuatro pescadores, enseña, sana y busca momentos de oración.","Mark introduces John the Baptist's ministry, Jesus' baptism and temptations. Jesus proclaims the kingdom, calls four fishermen, teaches, heals and seeks moments of prayer."],["Jesús sana y perdona al paralítico, llama a Leví y come con pecadores. Las preguntas sobre el ayuno y el sábado muestran que su misión no se reduce a mantener prácticas externas.","Jesus heals and forgives the paralysed man, calls Levi and eats with sinners. Questions about fasting and the Sabbath show that his mission cannot be reduced to maintaining outward practices."],["Jesús sana en sábado, recibe a numerosas personas y elige a los doce. Frente a acusaciones y malentendidos, explica la seriedad de su misión y la pertenencia a su familia espiritual.","Jesus heals on the Sabbath, welcomes many people and chooses the twelve. Facing accusations and misunderstanding, he explains the seriousness of his mission and belonging to his spiritual family."],["Jesús enseña mediante parábolas sobre la siembra, la luz y el crecimiento del reino. Al calmar una tormenta, invita a sus discípulos a reconsiderar su miedo y confianza.","Jesus teaches through parables about sowing, light and the growth of the kingdom. Calming a storm, he invites his disciples to reconsider their fear and trust."],["Jesús libera a un hombre que vive aislado y responde a las necesidades de una mujer enferma y de la hija de Jairo. Los relatos enlazan compasión, fe y recuperación de la dignidad.","Jesus frees a man living in isolation and responds to the needs of a sick woman and Jairus' daughter. The stories connect compassion, faith and restored dignity."],["Jesús es rechazado en su tierra, envía a los doce y se relata la muerte de Juan. Después alimenta a una multitud, camina sobre el agua y continúa sanando.","Jesus is rejected in his hometown, sends the twelve, and John's death is recounted. He then feeds a crowd, walks on water and continues healing."],["Jesús enseña que lo que contamina a una persona procede del corazón, no meramente de prácticas externas. Atiende a una mujer sirofenicia y sana a un hombre sordo con dificultades para hablar.","Jesus teaches that what defiles a person comes from the heart, not merely outward practices. He hears a Syrophoenician woman and heals a deaf man with a speech difficulty."],["Jesús alimenta a cuatro mil personas y sana a un ciego. Pedro lo reconoce como el Cristo, pero necesita comprender que su misión y la del discípulo pasan por el servicio y la entrega.","Jesus feeds four thousand people and heals a blind man. Peter recognises him as the Christ, but must understand that his mission and the disciple's involve service and self-giving."],["La transfiguración revela la identidad de Jesús. Él sana a un muchacho, anuncia su próxima entrega y enseña a los discípulos a abandonar la rivalidad y acoger a los pequeños.","The transfiguration reveals Jesus' identity. He heals a boy, predicts his coming sacrifice and teaches the disciples to abandon rivalry and welcome the little ones."],["Jesús trata cuestiones sobre el matrimonio, acoge a los niños y dialoga con un hombre rico. Anuncia su pasión, enseña sobre el servicio y devuelve la vista a Bartimeo.","Jesus addresses questions about marriage, welcomes children and speaks with a rich man. He predicts his passion, teaches service and restores Bartimaeus' sight."],["Jesús entra en Jerusalén, actúa en el templo y enseña mediante lo ocurrido con una higuera. Habla de oración y perdón y responde a un cuestionamiento de su autoridad.","Jesus enters Jerusalem, acts in the temple and teaches through what happens to a fig tree. He speaks of prayer and forgiveness and responds to a challenge to his authority."],["Jesús cuenta la parábola de los labradores, responde preguntas sobre impuestos y resurrección y señala los mandamientos del amor. Contrasta la búsqueda de prestigio con la entrega de una viuda pobre.","Jesus tells the parable of the tenants, answers questions about taxes and resurrection, and highlights the commands to love. He contrasts the pursuit of status with a poor widow's giving."],["Jesús habla de la destrucción del templo y de futuros tiempos de dificultad. Pide discernimiento, perseverancia y vigilancia en lugar de especulación por el momento exacto.","Jesus speaks of the temple's destruction and future times of difficulty. He calls for discernment, endurance and watchfulness rather than speculation about the exact moment."],["Se narran la conspiración, la unción en Betania, la última cena y la oración en Getsemaní. Jesús es arrestado, comparece ante el consejo y Pedro lo niega.","The plot, anointing at Bethany, Last Supper and prayer in Gethsemane are recounted. Jesus is arrested, appears before the council, and Peter denies him."],["Jesús comparece ante Pilato, es condenado, crucificado y sepultado. El reconocimiento del centurión y la presencia de las mujeres destacan en el relato de su muerte.","Jesus appears before Pilate, is condemned, crucified and buried. The centurion's recognition and the women's presence stand out in the account of his death."],["Las mujeres encuentran el sepulcro abierto y reciben el anuncio de que Jesús ha resucitado. El capítulo contiene también un final más largo presente en muchas Biblias, con apariciones y la misión de anunciar el Evangelio.","The women find the tomb open and receive the announcement that Jesus has risen. The chapter also has a longer ending found in many Bibles, with appearances and the mission to proclaim the Gospel."],["Lucas explica su propósito y narra los anuncios del nacimiento de Juan y Jesús. María visita a Elisabet y alaba a Dios; nace Juan y Zacarías profetiza sobre la esperanza que espera al pueblo.","Luke explains his purpose and recounts the announcements of John's and Jesus' births. Mary visits Elizabeth and praises God; John is born and Zechariah prophesies about the hope awaiting the people."],["Jesús nace en Belén y los pastores reciben el anuncio. Es presentado en el templo, donde Simeón y Ana reconocen la esperanza que representa; años después, Jesús habla con los maestros en Jerusalén.","Jesus is born in Bethlehem and the shepherds receive the announcement. He is presented at the temple, where Simeon and Anna recognise the hope he represents; years later Jesus speaks with teachers in Jerusalem."],["Juan llama a un arrepentimiento que se traduzca en acciones concretas. Jesús es bautizado y Lucas presenta su genealogía, que remonta su historia hasta Adán.","John calls for repentance expressed in practical actions. Jesus is baptised and Luke presents his genealogy, tracing his story back to Adam."],["Jesús afronta las tentaciones en el desierto, anuncia su misión en Nazaret y es rechazado allí. En Cafarnaúm enseña, sana y continúa anunciando el reino.","Jesus faces temptation in the wilderness, announces his mission in Nazareth and is rejected there. In Capernaum he teaches, heals and continues proclaiming the kingdom."],["Jesús llama a pescadores tras una pesca extraordinaria, sana a quienes necesitan ayuda y llama a Leví. Discute con quienes cuestionan su cercanía a pecadores y ofrece imágenes de renovación.","Jesus calls fishermen after an extraordinary catch, heals those in need and calls Levi. He responds to those who question his closeness to sinners and offers images of renewal."],["Jesús enseña sobre el sábado, elige a los doce y pronuncia enseñanzas sobre bendiciones y dificultades, amor a los enemigos, misericordia y sinceridad. Concluye con la imagen de construir sobre un fundamento sólido.","Jesus teaches about the Sabbath, chooses the twelve, and speaks about blessings and hardships, love for enemies, mercy and sincerity. He concludes with the image of building on a solid foundation."],["Jesús escucha la petición de un centurión, devuelve la vida al hijo de una viuda y responde a mensajeros de Juan. En casa de un fariseo, relaciona el perdón recibido con el amor agradecido.","Jesus hears a centurion's request, restores a widow's son to life, and answers John's messengers. In a Pharisee's home he connects forgiveness received with grateful love."],["Jesús viaja acompañado por sus discípulos y mujeres que apoyan su misión. Enseña la parábola del sembrador, calma una tormenta y atiende a personas enfermas y marginadas.","Jesus travels with his disciples and women who support his ministry. He teaches the parable of the sower, calms a storm and attends to sick and marginalised people."],["Jesús envía a los doce, alimenta a una multitud y escucha la confesión de Pedro. La transfiguración, las enseñanzas sobre seguirle y el inicio de su camino hacia Jerusalén muestran el compromiso del discipulado.","Jesus sends the twelve, feeds a crowd and hears Peter's confession. The transfiguration, teaching about following him and the beginning of his journey toward Jerusalem show the commitment of discipleship."],["Jesús envía a otros discípulos y celebra el regreso de su misión. La parábola del buen samaritano plantea qué significa ser prójimo, y la historia de Marta y María invita a escuchar a Jesús.","Jesus sends out other disciples and celebrates their return. The parable of the Good Samaritan asks what it means to be a neighbour, and the story of Martha and Mary invites listening to Jesus."],["Jesús enseña a orar y anima a perseverar en la oración. Responde a acusaciones, habla de la escucha de la palabra y critica una religiosidad que descuida el interior y la justicia.","Jesus teaches prayer and encourages perseverance in it. He responds to accusations, speaks about hearing the word and criticises religion that neglects the inner life and justice."],["Jesús advierte contra la hipocresía y la codicia, cuenta la parábola del rico insensato y enseña a confiar en Dios en vez de vivir dominados por la preocupación. Pide responsabilidad y preparación.","Jesus warns against hypocrisy and greed, tells the parable of the rich fool and teaches trust in God rather than being ruled by worry. He calls for responsibility and readiness."],["Jesús llama al arrepentimiento, cuenta una parábola sobre una higuera y sana a una mujer en sábado. Habla del crecimiento del reino y lamenta la resistencia de Jerusalén a su mensaje.","Jesus calls for repentance, tells a parable about a fig tree and heals a woman on the Sabbath. He speaks about the kingdom's growth and laments Jerusalem's resistance to his message."],["En una comida, Jesús enseña humildad y hospitalidad, y cuenta la parábola del gran banquete. También invita a considerar con honestidad el compromiso que supone seguirle.","At a meal, Jesus teaches humility and hospitality and tells the parable of the great banquet. He also invites people to consider honestly the commitment involved in following him."],["Jesús responde a críticas por acoger a pecadores narrando las parábolas de la oveja perdida, la moneda perdida y el hijo que vuelve a casa. Revelan la alegría por recuperar lo perdido y el valor de la misericordia.","Jesus responds to criticism for welcoming sinners by telling the parables of the lost sheep, lost coin and son who returns home. They reveal joy at finding what was lost and the value of mercy."],["Jesús enseña sobre el uso de las riquezas, la responsabilidad y la fidelidad, mediante el administrador y otras enseñanzas. El relato del rico y Lázaro confronta la indiferencia hacia quien sufre.","Jesus teaches about wealth, responsibility and faithfulness through the manager and other teachings. The story of the rich man and Lazarus confronts indifference toward suffering."],["Jesús habla del perdón, la fe y la actitud del servidor. Sana a diez personas, de las que una vuelve agradecida, y enseña acerca del reino de Dios y el futuro.","Jesus speaks about forgiveness, faith and a servant's attitude. He heals ten people, one of whom returns grateful, and teaches about God's kingdom and the future."],["Las parábolas de la viuda persistente y del fariseo y publicano enseñan constancia y humildad. Jesús acoge a los niños, conversa con un dirigente rico, anuncia su pasión y sana a un ciego.","The parables of the persistent widow and Pharisee and tax collector teach perseverance and humility. Jesus welcomes children, speaks with a rich ruler, predicts his passion and heals a blind man."],["Jesús acoge a Zaqueo y muestra cómo ese encuentro conduce al cambio. Cuenta la parábola de las minas, entra en Jerusalén, llora por la ciudad y actúa en el templo.","Jesus welcomes Zacchaeus and shows how that encounter leads to change. He tells the parable of the minas, enters Jerusalem, weeps over the city and acts in the temple."],["Las autoridades cuestionan a Jesús, que cuenta la parábola de los labradores y responde preguntas sobre tributos y resurrección. Advierte contra quienes buscan prestigio mientras perjudican a otros.","The authorities challenge Jesus, who tells the parable of the tenants and answers questions about tribute and resurrection. He warns against those who seek status while harming others."],["Jesús destaca la entrega de una viuda pobre. Después habla de la destrucción del templo y de tiempos difíciles, animando a sus seguidores a perseverar y permanecer atentos.","Jesus highlights a poor widow's giving. He then speaks about the temple's destruction and difficult times, encouraging his followers to persevere and remain watchful."],["Jesús celebra la última cena, enseña sobre el servicio y ora en el monte de los Olivos. Es traicionado y arrestado, Pedro lo niega y Jesús es interrogado.","Jesus celebrates the Last Supper, teaches about service and prays on the Mount of Olives. He is betrayed and arrested, Peter denies him, and Jesus is questioned."],["Jesús es llevado ante Pilato y Herodes, condenado y crucificado entre otros condenados. Sus palabras en la cruz, su muerte y su sepultura destacan la misericordia en medio del sufrimiento.","Jesus is brought before Pilate and Herod, condemned and crucified between other condemned men. His words on the cross, death and burial highlight mercy amid suffering."],["Las mujeres reciben la noticia de la resurrección. Jesús acompaña a dos discípulos hacia Emaús, se aparece al grupo reunido, les explica las Escrituras y los envía como testigos.","The women receive news of the resurrection. Jesus accompanies two disciples toward Emmaus, appears to the gathered group, explains the Scriptures and sends them as witnesses."],["Juan presenta a la Palabra que se hace carne y la luz que llega al mundo. Juan el Bautista señala a Jesús, y los primeros discípulos empiezan a seguirle.","John presents the Word becoming flesh and the light coming into the world. John the Baptist points to Jesus, and the first disciples begin to follow him."],["En las bodas de Caná, Jesús transforma agua en vino, el primer signo narrado por Juan. Después actúa en el templo y habla de un templo que cobrará nuevo sentido tras su resurrección.","At the wedding in Cana, Jesus turns water into wine, the first sign narrated by John. He then acts in the temple and speaks of a temple that will take on new meaning after his resurrection."],["Jesús habla con Nicodemo acerca del nuevo nacimiento, la fe y el amor de Dios. Juan el Bautista afirma que su misión es señalar a Jesús, no competir con él.","Jesus speaks with Nicodemus about new birth, faith and God's love. John the Baptist affirms that his mission is to point to Jesus, not compete with him."],["Jesús conversa con una mujer samaritana sobre el agua viva y la auténtica adoración; ella comparte su encuentro con otros. Al regresar a Galilea, Jesús responde a la petición de un oficial por su hijo enfermo.","Jesus speaks with a Samaritan woman about living water and true worship; she shares her encounter with others. Returning to Galilee, Jesus hears an official's request for his sick son."],["Jesús sana a un hombre junto a una piscina en Jerusalén, provocando una controversia sobre el sábado. Explica su relación con el Padre, la vida que ofrece y los testimonios que señalan su misión.","Jesus heals a man at a pool in Jerusalem, sparking a Sabbath controversy. He explains his relationship with the Father, the life he offers and the witnesses to his mission."],["Jesús alimenta a cinco mil personas, camina sobre el agua y se presenta como el pan de vida. Muchos tienen dificultades con su enseñanza; Pedro expresa la decisión de permanecer con él.","Jesus feeds five thousand people, walks on water and presents himself as the bread of life. Many struggle with his teaching; Peter expresses the decision to stay with him."],["Durante la fiesta de los Tabernáculos, Jesús enseña en Jerusalén y sus palabras suscitan debate sobre su identidad. Invita a quienes tienen sed a acudir a él, imagen que Juan relaciona con el Espíritu.","During the Festival of Tabernacles, Jesus teaches in Jerusalem and his words spark debate about his identity. He invites those who thirst to come to him, an image John connects with the Spirit."],["El capítulo incluye, en muchas traducciones, el encuentro de Jesús con una mujer acusada de adulterio, y continúa con enseñanzas sobre la luz, la verdad y la libertad. Se intensifica la controversia sobre quién es Jesús.","The chapter includes, in many translations, Jesus' encounter with a woman accused of adultery, then continues with teachings about light, truth and freedom. Controversy about Jesus' identity intensifies."],["Jesús da la vista a un hombre ciego de nacimiento. Las reacciones y el interrogatorio muestran cómo la experiencia del hombre contrasta con el rechazo de quienes creen tener todas las respuestas.","Jesus gives sight to a man blind from birth. The reactions and questioning show how the man's experience contrasts with the rejection of those who believe they have all the answers."],["Jesús utiliza las imágenes de la puerta y el buen pastor para explicar su relación con sus seguidores, su cuidado y la vida que ofrece. Sus afirmaciones sobre el Padre generan nuevas controversias.","Jesus uses the images of the gate and good shepherd to explain his relationship with his followers, his care and the life he offers. His statements about the Father create further controversy."],["Jesús se encuentra con Marta y María tras la muerte de Lázaro, se conmueve y llama a Lázaro fuera de la tumba. El signo suscita fe en algunos y refuerza el complot contra Jesús en otros.","Jesus meets Martha and Mary after Lazarus' death, is moved and calls Lazarus out of the tomb. The sign brings some to faith and strengthens others' plot against Jesus."],["María unge a Jesús en Betania y Jesús entra en Jerusalén. Anuncia su próxima muerte y explica su misión mediante imágenes de luz y de una semilla que muere para dar fruto.","Mary anoints Jesus at Bethany and Jesus enters Jerusalem. He announces his coming death and explains his mission through images of light and a seed that dies to bear fruit."],["Jesús lava los pies de sus discípulos, anuncia la traición y el rechazo que sufrirá, y les deja un mandamiento nuevo: amarse siguiendo su ejemplo de servicio.","Jesus washes his disciples' feet, announces the betrayal and rejection he will suffer, and leaves them a new command: to love one another following his example of service."],["Jesús consuela a sus discípulos, habla de su relación con el Padre y de la promesa del Espíritu Santo. Les ofrece paz y les invita a confiar ante su próxima partida.","Jesus comforts his disciples, speaks about his relationship with the Father and promises the Holy Spirit. He offers them peace and invites them to trust in view of his coming departure."],["Mediante la imagen de la vid y los sarmientos, Jesús enseña a permanecer unidos a él, dar fruto y amarse. También prepara a sus seguidores para el rechazo y la ayuda del Espíritu.","Through the image of the vine and branches, Jesus teaches remaining connected to him, bearing fruit and loving one another. He also prepares his followers for rejection and the Spirit's help."],["Jesús prepara a sus discípulos para dificultades y para la obra del Espíritu. Les habla del dolor que dará paso a la alegría, de la oración y de la esperanza en medio de las pruebas.","Jesus prepares his disciples for difficulties and the Spirit's work. He speaks of sorrow giving way to joy, prayer and hope amid trials."],["Jesús ora al Padre antes de su arresto. Pide por sus discípulos y por quienes creerán después, por su protección, santificación y unidad, y por el amor que compartirán.","Jesus prays to the Father before his arrest. He prays for his disciples and those who will believe later, for their protection, sanctification and unity, and for the love they will share."],["Jesús es arrestado, conducido ante las autoridades y negado por Pedro. Frente a Pilato habla de su reino y de su misión relacionada con la verdad.","Jesus is arrested, taken before the authorities and denied by Peter. Before Pilate he speaks of his kingdom and his mission connected with truth."],["Jesús es condenado, crucificado y muere. El relato destaca la entrega de Jesús y el cuidado expresado desde la cruz; José de Arimatea y Nicodemo se encargan de su sepultura.","Jesus is condemned, crucified and dies. The account highlights Jesus' self-giving and the care he expresses from the cross; Joseph of Arimathea and Nicodemus attend to his burial."],["María Magdalena encuentra el sepulcro vacío y se encuentra con Jesús resucitado. Jesús aparece a los discípulos y responde a las dudas de Tomás. Juan explica el propósito de su relato: suscitar fe y vida.","Mary Magdalene finds the empty tomb and encounters the risen Jesus. Jesus appears to the disciples and responds to Thomas's doubts. John explains the purpose of his account: to awaken faith and life."],["Jesús se encuentra con discípulos junto al lago tras una pesca extraordinaria y comparte comida con ellos. Restaura a Pedro, le confía el cuidado de otros y vuelve a invitarlo a seguirle.","Jesus meets disciples by the lake after an extraordinary catch and shares food with them. He restores Peter, entrusts him with caring for others and again invites him to follow."]];
const BIBLE_BOOKS={Matthew:['Mateo','MAT'],Mark:['Marcos','MRK'],Luke:['Lucas','LUK'],John:['Juan','JHN']};
const BIBLE_PLAN_ID='bible-plan:gospels-v1';
const BIBLE_TRANSLATIONS={vbl:{name:'Versión Biblia Libre',language:'Español',source:'https://ebible.org/spavbl/copyright.htm'},web:{name:'World English Bible',language:'English',source:'https://bible-api.com/'}};
let bibleSelected='',bibleFavoritesOnly=false;
const bibleMemory=new Map(), biblePending=new Map(), bibleFailed=new Set(), bibleDrafts=new Map();
const biblePlanStart=()=>get(BIBLE_PLAN_ID,{}).start||'';
const bibleLastDay=()=>biblePlanStart()?addDays(biblePlanStart(),BIBLE_PLAN.length-1):'';
const bibleMaxDate=()=>{const last=bibleLastDay();return last&&last<today()?last:today();};
const bibleDate=()=>{const start=biblePlanStart();if(!start||start>today())return '';const max=bibleMaxDate();return bibleSelected&&bibleSelected>=start&&bibleSelected<=max?bibleSelected:max;};
const biblePlanIndex=d=>Math.round((Date.parse(d)-Date.parse(biblePlanStart()))/864e5);
const bibleItem=d=>{const i=biblePlanIndex(d);return Number.isInteger(i)&&i>=0&&i<BIBLE_PLAN.length?BIBLE_PLAN[i]:null;};
const bibleReference=(item,english=false)=>`${english?item[0]:BIBLE_BOOKS[item[0]][0]} ${item[1]}:${item[2]}`;
const bibleChapterReference=(item,english=false)=>`${english?item[0]:BIBLE_BOOKS[item[0]][0]} ${item[1]}`;
const bibleChapterIdentity=item=>`${BIBLE_BOOKS[item[0]][1]}:${item[1]}`;
const bibleCacheKey=(item,lang)=>`planner:bible:chapter:v2:${lang}:${bibleChapterIdentity(item)}`;
const bibleRefId=d=>'bible-reflection:gospels-v1:'+d;
const bibleFavId=d=>'bible-favorite:gospels-v1:'+d;
let bibleMode='both',bibleExpanded=false;
try{const m=localStorage.getItem('planner:bible:language');if(['es','en','both'].includes(m))bibleMode=m;}catch{}
const bibleLanguages=()=>bibleMode==='es'?['vbl']:bibleMode==='en'?['web']:['vbl','web'];
function bibleValidChapter(list){
  if(!Array.isArray(list)||!list.length||list.length>200)return null;
  const seen=new Set(),out=[];
  for(const v of list){if(!v||!Number.isInteger(v.n)||v.n<1||v.n>200||typeof v.text!=='string'||v.text.length>20000||seen.has(v.n))return null;seen.add(v.n);out.push({n:v.n,text:v.text});}
  return out.sort((a,b)=>a.n-b.n);
}
function bibleCached(item,lang){
  const k=bibleCacheKey(item,lang);
  if(bibleMemory.has(k))return bibleMemory.get(k);
  try{const raw=localStorage.getItem(k);if(raw){const c=bibleValidChapter(JSON.parse(raw));if(c){bibleMemory.set(k,c);return c;}}}catch{}
  return null;
}
function bibleLangStatus(item,lang){return bibleFailed.has(bibleCacheKey(item,lang))?'No se ha podido cargar. Usa Recargar o abre el capítulo en el enlace.':'Cargando el capítulo…';}
function bibleChapterLink(item,lang){
  const version=lang==='web'?'NLT':'NTV';
  return `<a target="_blank" rel="noopener noreferrer" href="https://www.biblegateway.com/passage/?search=${encodeURIComponent(bibleChapterReference(item,lang==='web'))}&version=${version}">${lang==='web'?'Leer capítulo en NLT':'Leer capítulo en NTV'} ↗</a>`;
}
function bibleChapterMarkup(item){
  const langs=bibleLanguages(),cache=Object.fromEntries(langs.map(l=>[l,bibleCached(item,l)]));
  const nums=[...new Set(langs.flatMap(l=>(cache[l]||[]).map(v=>v.n)))].sort((a,b)=>a-b);
  const statuses=langs.filter(l=>!cache[l]).map(l=>`<div class="bible-load-status"><b>${BIBLE_TRANSLATIONS[l].language}:</b> ${esc(bibleLangStatus(item,l))}</div>`).join('');
  const head=`<div class="bible-column-head ${langs.length===2?'double':''}">${langs.map(l=>`<div><b>${BIBLE_TRANSLATIONS[l].language}</b><small>${BIBLE_TRANSLATIONS[l].name}</small></div>`).join('')}</div>`;
  return statuses+head+(nums.length?`<div class="chapter-rows">${nums.map(n=>`<div class="chapter-verse ${n===item[2]?'is-highlight':''}"><span class="chapter-verse-number">${n}</span><div class="verse-cells ${langs.length===2?'double':''}">${langs.map(l=>{const verse=cache[l]?.find(v=>v.n===n);return `<div class="chapter-verse-text" data-language="${BIBLE_TRANSLATIONS[l].language}" lang="${l==='web'?'en':'es'}">${verse?esc(verse.text):cache[l]?'<small>—</small>':''}</div>`;}).join('')}</div></div>`).join('')}</div>`:'');
}
function bibleHighlightMarkup(item){
  const langs=bibleLanguages();
  return `<div class="highlight-cells ${langs.length===2?'double':''}">${langs.map(l=>{const chapter=bibleCached(item,l),v=chapter?.find(x=>x.n===item[2]);return `<article><small>${BIBLE_TRANSLATIONS[l].name}</small><blockquote lang="${l==='web'?'en':'es'}">${v?esc(v.text):chapter?'Este número no figura en esta edición.':esc(bibleLangStatus(item,l))}</blockquote><small>${esc(bibleReference(item,l==='web'))}</small></article>`;}).join('')}</div>`;
}
function bibleBilingualComment(esText,enText){
  if(bibleMode==='es')return `<p>${esc(esText)}</p>`;
  if(bibleMode==='en')return `<p lang="en">${esc(enText)}</p>`;
  return `<p>${esc(esText)}</p><details class="bible-english-comment"><summary>Read in English</summary><p lang="en">${esc(enText)}</p></details>`;
}
function bibleHistory(){
  const entries=byDate('diary').filter(r=>r.data.type==='biblia');
  const fav=all('bible-fav').filter(r=>r.data.on).sort((a,b)=>b.data.date.localeCompare(a.data.date));
  const rows=entries.filter(r=>!bibleFavoritesOnly||r.data.fav||get(bibleFavId(r.data.date),{}).on);
  return `<section class="wide bible-history"><div class="row"><h2 class="grow">Mi diario de fe</h2><button data-a="bible-filter" aria-pressed="${bibleFavoritesOnly}">${bibleFavoritesOnly?'Ver todo':'★ Favoritos'}</button></div>
    ${fav.length?`<details ${bibleFavoritesOnly?'open':''}><summary>Lecturas guardadas (${fav.length})</summary><div class="bible-favorite-list">${fav.map(r=>`<button data-a="bible-jump" data-d="${esc(r.data.date)}" ${!biblePlanStart()||r.data.date>bibleMaxDate()?'disabled':''}>★ ${esc(r.data.reference)} · ${esc(es(r.data.date))}</button>`).join('')}</div></details>`:''}
    ${rows.length?`<ul>${rows.map(r=>{const x=r.data,fields=x.f||[];return `<li><span><b>${esc(x.chapterReference||fields[0]||'Reflexión bíblica')}</b><br><small>${esc(es(x.date))}</small>${x.plan==='gospels-v1'?fields[2]?`<p class="bible-saved-text">${esc(fields[2])}</p>`:'':fields.slice(1).map((value,i)=>value?`<p class="bible-saved-text"><b>${esc(DIARY.biblia[1][i+1]||'Nota')}:</b> ${esc(value)}</p>`:'').join('')}</span>${x.plan==='gospels-v1'? `<button data-a="bible-jump" data-d="${esc(x.date)}">Editar</button>`:`<button data-a="dfav" data-id="${esc(r.id)}" aria-label="Favorita">${x.fav?'★':'☆'}</button>`}<button data-a="ddel" data-id="${esc(r.id)}" aria-label="Eliminar entrada">✕</button></li>`;}).join('')}</ul>`:'<div class="empty-state">Tus reflexiones aparecerán aquí.</div>'}</section>`;
}
function bibleView(){
  const start=biblePlanStart(),d=bibleDate(),item=bibleItem(d);
  if(!start||!item)return `<section class="wide bible-intro"><h2>Un recorrido por los Evangelios</h2><p>89 días · Mateo, Marcos, Lucas y Juan · un capítulo completo al día. Lee en español, inglés o en paralelo, conoce su contexto y escribe tu reflexión. El plan avanza un día a la vez desde la fecha en que lo empieces.</p><button class="main" data-a="bible-start" ${start?'disabled':''}>Empezar mi plan hoy</button></section>`+bibleHistory();
  const i=biblePlanIndex(d),max=bibleMaxDate(),fav=!!get(bibleFavId(d),{}).on,saved=get(bibleRefId(d),{}),finished=today()>bibleLastDay(),summary=BIBLE_CHAPTER_SUMMARIES[i],langs=bibleLanguages();
  return `<section class="wide bible-toolbar"><div class="row"><div class="grow"><h2>${finished?'Última lectura del plan':'Mi recorrido por los Evangelios'}</h2><small>Día ${i+1} de ${BIBLE_PLAN.length} · ${esc(BIBLE_BOOKS[item[0]][0])}</small></div><button data-a="bible-fav" data-d="${d}" aria-pressed="${fav}" aria-label="Guardar lectura favorita">${fav?'★ Guardado':'☆ Favorito'}</button></div><progress max="${BIBLE_PLAN.length}" value="${i+1}"></progress><div class="row bible-date-nav"><button data-a="bible-prev" aria-label="Día anterior" ${d<=start?'disabled':''}>‹</button><input id="bible-date" type="date" min="${start}" max="${max}" value="${d}" aria-label="Fecha de lectura"><button data-a="bible-next" aria-label="Día siguiente" ${d>=max?'disabled':''}>›</button><button data-a="bible-today">Hoy</button></div>${finished?'<small>Has llegado al final de las 89 lecturas. Puedes recuperar cualquier día o continuar en una futura actualización; el plan no se repite automáticamente.</small>':''}</section>
  <section class="wide bible-reading"><div class="row"><div class="grow"><h2>${esc(bibleChapterReference(item))}</h2><small>${esc(bibleChapterReference(item,true))} · Capítulo completo</small></div><button data-a="bible-retry" aria-label="Volver a cargar los textos">Recargar textos</button></div>
  <div class="row bible-reader-controls"><div class="segmented bible-languages" aria-label="Idioma de lectura">${[['es','Español'],['en','English'],['both','Ambos']].map(([m,label])=>`<button class="${bibleMode===m?'main':''}" data-a="bible-language" data-k="${m}" aria-pressed="${bibleMode===m}">${label}</button>`).join('')}</div><button data-a="bible-expand" aria-expanded="${bibleExpanded}">${bibleExpanded?'Reducir lectura':'Ampliar lectura'}</button></div>
  <div id="bible-chapter-body" data-key="${esc(bibleChapterIdentity(item))}" class="bible-chapter-scroll ${bibleExpanded?'expanded':''}" tabindex="0" aria-label="Texto del capítulo">${bibleChapterMarkup(item)}</div>
  <div class="row chapter-bottom">${langs.map(l=>bibleChapterLink(item,l)).join('')}<button data-a="bible-reflection-jump">Ir a mi reflexión</button></div>
  <details class="bible-source"><summary>Traducciones y fuentes</summary><small>Versión Biblia Libre (español), © 2018–2020 Jonathan Gallagher y Shelly Barrios de Avila, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>. World English Bible (inglés), dominio público. Textos proporcionados por <a href="https://bible-api.com/" target="_blank" rel="noopener noreferrer">bible-api.com</a>. Los números siguen la edición; algunas traducciones presentan diferencias de numeración o de manuscritos. Si falla la conexión, puedes utilizar los enlaces a NTV/NLT.</small></details></section>
  <section class="wide bible-comment"><h2>Resumen y contexto del capítulo</h2>${bibleBilingualComment(summary[0],summary[1])}</section>
  <section class="wide bible-highlight"><h2>Versículo destacado · ${esc(item[3])}</h2><div id="bible-highlight-body" data-key="${esc(bibleChapterIdentity(item))}">${bibleHighlightMarkup(item)}</div><h3>¿Qué nos enseña?</h3>${bibleBilingualComment(item[4],item[5])}<small>Comentario orientativo; no es una explicación oficial de Rock City.</small></section>
  <section class="wide bible-reflection" id="bible-my-reflection"><h2>Mi reflexión</h2><p class="bible-prompt">${esc(item[6])}</p><form id="bible-reflection"><input type="hidden" name="date" value="${d}"><label>¿Cómo lo interpreto? ¿Qué me enseña el capítulo y cómo puedo aplicarlo?<textarea rows="5" name="reflection" maxlength="20000" required placeholder="Escribe aquí tu reflexión personal…">${esc(bibleDrafts.has(d)?bibleDrafts.get(d):saved.f?.[2]||'')}</textarea></label><div class="row"><button class="main">${saved.f?.[2]?'Actualizar reflexión':'Guardar reflexión'}</button>${saved.f?.[2]?'<small>✓ Reflexión guardada</small>':''}</div></form></section>`+bibleHistory();
}
function biblePaint(item){
  const key=bibleChapterIdentity(item),reader=document.querySelector('#bible-chapter-body'),highlight=document.querySelector('#bible-highlight-body');
  if(reader&&reader.dataset.key===key){const scroll=reader.scrollTop;reader.innerHTML=bibleChapterMarkup(item);reader.scrollTop=scroll;}
  if(highlight&&highlight.dataset.key===key)highlight.innerHTML=bibleHighlightMarkup(item);
}
async function bibleFetch(item,lang){
  const cached=bibleCached(item,lang),key=bibleCacheKey(item,lang);
  if(cached){biblePaint(item);return;}
  if(bibleFailed.has(key)||biblePending.has(key)||typeof fetch!=='function')return;
  const controller=typeof AbortController==='function'?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),15000):null;
  // Only public scripture identifiers are sent. Never send profile or reflection data.
  biblePending.set(key,true);
  try{
    const response=await fetch(`https://bible-api.com/data/${lang}/${BIBLE_BOOKS[item[0]][1]}/${item[1]}`,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller?.signal});
    if(!response.ok)throw new Error('Bible API unavailable');
    const body=await response.json();
    if(!Array.isArray(body.verses)||!body.verses.every(v=>String(v.book_id).toUpperCase()===BIBLE_BOOKS[item[0]][1]&&+v.chapter===item[1]))throw new Error('Unexpected chapter');
    const chapter=bibleValidChapter(body.verses.map(v=>({n:+v.verse,text:v.text})));
    if(!chapter)throw new Error('Chapter unavailable');
    bibleMemory.set(key,chapter);try{localStorage.setItem(key,JSON.stringify(chapter));}catch{}
  }catch{bibleFailed.add(key);}
  finally{if(timer!==null)clearTimeout(timer);biblePending.delete(key);biblePaint(item);}
}
function bibleLoadVisible(){
  if(view!=='diario'||personalTab!=='biblia'||!document.querySelector('#bible-chapter-body'))return;
  const item=bibleItem(bibleDate());
  if(item)for(const lang of bibleLanguages())bibleFetch(item,lang);
}
app.addEventListener('click',e=>{
  const b=e.target.closest('[data-a]');if(!b)return;
  const action=b.dataset.a;
  if(action==='bible-start'&&!biblePlanStart()){bibleSelected='';put(BIBLE_PLAN_ID,'bible-plan',{start:today(),version:1});}
  if(action==='bible-prev'||action==='bible-next'){const current=bibleDate();if(!current)return;const d=addDays(current,action==='bible-prev'?-1:1);if(d>=biblePlanStart()&&d<=bibleMaxDate()){bibleSelected=d;render();}}
  if(action==='bible-today'){bibleSelected='';render();}
  if(action==='bible-jump'){const d=b.dataset.d;if(d>=biblePlanStart()&&d<=bibleMaxDate()){bibleSelected=d;render();scrollTo(0,0);}}
  if(action==='bible-fav'){const d=b.dataset.d,item=bibleItem(d);if(!item||d!==bibleDate())return;const id=bibleFavId(d);put(id,'bible-fav',{date:d,reference:bibleChapterReference(item),on:!get(id,{}).on});}
  if(action==='bible-filter'){bibleFavoritesOnly=!bibleFavoritesOnly;render();}
  if(action==='bible-language'&&['es','en','both'].includes(b.dataset.k)){bibleMode=b.dataset.k;try{localStorage.setItem('planner:bible:language',bibleMode);}catch{}render();}
  if(action==='bible-expand'){bibleExpanded=!bibleExpanded;render();}
  if(action==='bible-reflection-jump')document.querySelector('#bible-my-reflection')?.scrollIntoView?.({behavior:'smooth',block:'start'});
  if(action==='bible-retry'){const item=bibleItem(bibleDate());if(item){for(const lang of bibleLanguages())bibleFailed.delete(bibleCacheKey(item,lang));biblePaint(item);for(const lang of bibleLanguages())bibleFetch(item,lang);}}
});
app.addEventListener('change',e=>{if(e.target.id==='bible-date'){const d=e.target.value;if(d>=biblePlanStart()&&d<=bibleMaxDate()&&bibleItem(d)){bibleSelected=d;render();}}});
app.addEventListener('input',e=>{if(e.target.name==='reflection'&&e.target.form?.id==='bible-reflection'){bibleDrafts.set(bibleDate(),e.target.value);}});
app.addEventListener('submit',e=>{
  if(e.target.id!=='bible-reflection')return;
  e.preventDefault();const f=Object.fromEntries(new FormData(e.target)),d=f.date,item=bibleItem(d),reflection=String(f.reflection||'').trim();
  if(!item||d!==bibleDate()||!reflection||reflection.length>20000)return alert('Escribe tu reflexión antes de guardarla.');
  const id=bibleRefId(d),old=get(id,{});bibleDrafts.delete(d);
  // Reuse the diary kind, preserving synchronization and automatic Bible habit tracking.
  const fields=[...(old.f||[])];while(fields.length<7)fields.push('');
  fields[0]=fields[0]||bibleChapterReference(item);fields[2]=reflection;fields[6]=fields[6]||item[3];
  put(id,'diary',{...old,type:'biblia',date:d,plan:'gospels-v1',day:biblePlanIndex(d)+1,theme:item[3],chapterReference:bibleChapterReference(item),chapterReferenceEn:bibleChapterReference(item,true),highlightReference:bibleReference(item),referenceEn:old.referenceEn||bibleReference(item,true),f:fields});
});

function personalView() {
  const content = personalTab==='lecturas'?readingsView():personalTab==='clinica'?clinicView():personalTab==='conduccion'?drivingView():personalTab==='biblia'?bibleView():diaryView();
  return `<section class="wide personal-nav"><div class="segmented personal-tabs">${PERSONAL_TABS.map(([k,n])=>`<button class="${personalTab===k?'main':''}" data-a="p-tab" data-k="${k}" aria-pressed="${personalTab===k}">${n}</button>`).join('')}</div></section>`+content;
}
function showPersonal(k) {
  if(!PERSONAL_TABS.some(x=>x[0]===k))return;
  if(personalTab!==k && Object.keys(personalEdit).length && !confirm('¿Salir de la edición sin guardar cambios?'))return;
  if(personalTab!==k){personalEdit={};if(k==='biblia')bibleSelected='';}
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
    const old=pEditing('clinical');
    if(!pDateOK(f.date)||!f.specialty||!(clinicalSubjects().includes(f.specialty)||old&&clinicalClass(old.data)===f.specialty)||!f.procedure||!(f.autonomy===''||COMPETENCE.includes(f.autonomy))||!pOptional(f.confidence,1,5,true))return alert('Añade una fecha, asignatura y procedimiento válidos.');
    const match=all('subject').find(x=>x.data.name===f.specialty);
    const linked=match?.id||(old&&clinicalClass(old.data)===f.specialty?old.data.sub:'')||'';
    delete f.otherSpecialty;
    pSave('clinical',{...old?.data,...f,sub:linked,confidence:f.confidence?+f.confidence:''});return;
  }
  if(form.id==='personal-driving'){
    if(!pDateOK(f.date)||!DRIVE_TYPES.includes(f.route)||!pFinite(f.min,1,1440,true)||!pOptional(f.km,0,2000)||!pOptional(f.confidence,1,5,true))return alert('Comprueba la fecha, duración y distancia.');
    pSave('driving',{...f,min:+f.min,km:f.km===''?'':+f.km,confidence:f.confidence?+f.confidence:'',skills:fd.getAll('skill').filter(k=>DRIVE_SKILLS.includes(k))});
  }
});

// Organización, evaluación y estadísticas: compatible con todos los registros existentes.
const ADV_TASK_CATEGORIES=['Universidad','Estudio','Prácticas clínicas','Deporte','Casa','Personal','Familia','Amigos','Recados','Compras','Salud','Desarrollo personal','Espiritualidad','Otros'];
const ADV_PRIORITIES=['Urgente','Alta','Media','Baja'];
let taskPeriod='day',taskSearch='',taskCat='',taskEditId='',calendarMode='month',studyTab='subjects',advEdit={},advDraft={},questionFilter={sub:'',topic:'',mode:'all',search:''},quiz=null,statsPeriod='week',statsCustom={from:'',to:''},navMore=false;
const advValidDate=(d)=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(Date.parse(d)).toISOString().slice(0,10)===d;
const advMonthEnd=d=>new Date(Date.UTC(+d.slice(0,4),+d.slice(5,7),0)).toISOString().slice(0,10);
const advMonday=d=>addDays(d,-weekday(d));
const advWithin=(d,a,b)=>typeof d==='string'&&d>=a&&d<=b&&advValidDate(d);
const advDateLabel=d=>d&&advValidDate(d)?es(d):'Sin fecha';
const advNumber=(v)=>Number.isFinite(+v)?+v:0;
const advMinText=n=>studyDuration(n);
const advRecent=kind=>all(kind).sort((a,b)=>(b.data.date||'').localeCompare(a.data.date||'')||(b.updated_at||'').localeCompare(a.updated_at||''));
const advValidRecord=(id,kind)=>items[id]&&!items[id].deleted&&items[id].kind===kind?items[id]:null;
const advChoice=(name,values,selected,empty='')=>`<select name="${name}">${empty?`<option value="">${esc(empty)}</option>`:''}${values.map(v=>`<option ${v===selected?'selected':''}>${esc(v)}</option>`).join('')}</select>`;
const advTabs=(options,selected,action)=>`<div class="segmented" role="group">${options.map(([k,label])=>`<button type="button" class="${selected===k?'main':''}" data-a="${action}" data-k="${k}" aria-pressed="${selected===k}">${label}</button>`).join('')}</div>`;
const advEmpty=t=>`<div class="empty-state"><span aria-hidden="true">♡</span><p>${esc(t)}</p></div>`;
const advMetric=(label,value,detail='',tone='rose')=>`<div class="metric-card tone-${tone}"><span class="metric-label">${esc(label)}</span><strong>${esc(value)}</strong>${detail?`<small>${esc(detail)}</small>`:''}</div>`;
const advSortTasks=(a,b)=>{const A=a.data,B=b.data;return Number(!!A.done)-Number(!!B.done)||((A.date||'9999') .localeCompare(B.date||'9999'))||((ADV_PRIORITIES.indexOf(A.priority||'Media'))-ADV_PRIORITIES.indexOf(B.priority||'Media'))||(A.time||'99').localeCompare(B.time||'99');};
function advTaskMatch(r,period){const t=r.data,d=today();if(period==='day')return t.date===d||(!t.done&&t.date&&t.date<d)||(t.done&&t.doneOn===d);if(period==='week')return advWithin(t.date,advMonday(d),addDays(advMonday(d),6));if(period==='month')return advWithin(t.date,d.slice(0,7)+'-01',advMonthEnd(d));if(period==='inbox')return !t.date&&!t.done;if(period==='overdue')return !t.done&&!!t.date&&t.date<d;if(period==='completed')return !!t.done;return true;}
function advTaskCard(r){const t=r.data,subs=t.subtasks||[],due=t.date&&!t.done&&t.date<today();return `<article class="task-card ${t.done?'task-completed':''}"><div class="row task-main"><button class="task-check ${t.done?'main':''}" data-a="done" data-id="${esc(r.id)}" aria-label="${t.done?'Deshacer':'Completar'} ${esc(t.title)}" aria-pressed="${!!t.done}">${t.done?'✓':'○'}</button><div class="grow"><b>${esc(t.title)}</b><div class="chips"><span class="chip ${due?'chip-urgent':''}">${due?'Vencida · ':''}${advDateLabel(t.date)}${t.time?' · '+esc(t.time):''}</span><span class="chip priority-${esc((t.priority||'Media').toLowerCase())}">${esc(t.priority||'Media')}</span>${t.cat?`<span class="chip">${esc(t.cat)}</span>`:''}${t.duration?`<span class="chip">${+t.duration} min</span>`:''}</div></div><button class="icon-btn" data-a="top" data-id="${esc(r.id)}" aria-label="Prioridad de hoy" aria-pressed="${!!t.top}">${t.top?'★':'☆'}</button></div>${t.note?`<p class="muted">${esc(t.note)}</p>`:''}${subs.length?`<div class="subtasks"><small>${subs.filter(x=>x.done).length}/${subs.length} subtareas</small><progress max="${subs.length}" value="${subs.filter(x=>x.done).length}"></progress>${subs.map((x,i)=>`<div class="row"><button data-a="adv-subtask" data-id="${esc(r.id)}" data-i="${i}" aria-pressed="${!!x.done}" aria-label="Marcar subtarea">${x.done?'✓':'○'}</button><span class="${x.done?'strike':''}">${esc(x.title)}</span></div>`).join('')}</div>`:''}<div class="row task-actions"><button data-a="adv-task-edit" data-id="${esc(r.id)}">Editar</button>${!t.done?`<button data-a="adv-task-tomorrow" data-id="${esc(r.id)}">Mañana</button>`:''}<button data-a="del" data-id="${esc(r.id)}" aria-label="Eliminar tarea">Eliminar</button></div></article>`;}
function tasksView(){const er=advValidRecord(taskEditId,'task'),f=er?.data||{date:taskPeriod==='inbox'?'':today(),priority:'Media',cat:'Personal'},allTasks=all('task'),cats=[...new Set([...ADV_TASK_CATEGORIES,...allTasks.map(x=>x.data.cat).filter(Boolean)])],rows=allTasks.filter(x=>advTaskMatch(x,taskPeriod)&&(!taskCat||x.data.cat===taskCat)&&`${x.data.title||''} ${x.data.note||''}`.toLowerCase().includes(taskSearch.toLowerCase())).sort(advSortTasks),completed=rows.filter(x=>x.data.done).length;
return `<section class="wide hero-panel task-hero"><div><span class="eyebrow">Organiza tu tiempo</span><h2>Mis tareas</h2><p>${rows.length-completed} pendientes · ${completed} completadas en esta vista</p></div><div class="hero-number">${rows.length?Math.round(completed/rows.length*100):0}%<small>completado</small></div></section><section class="wide"><div class="row">${advTabs([['day','Hoy'],['week','Semana'],['month','Mes'],['inbox','Sin fecha'],['overdue','Vencidas'],['completed','Completadas'],['all','Todas']],taskPeriod,'adv-task-period')}</div><div class="row"><label class="grow">Buscar<input id="adv-task-search" type="search" value="${esc(taskSearch)}" placeholder="Buscar tarea"></label><label class="grow">Categoría<select id="adv-task-cat"><option value="">Todas</option>${cats.map(x=>`<option ${taskCat===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label></div></section>
<section id="adv-task-form"><h2>${er?'Editar tarea':'Nueva tarea'}</h2><form id="adv-task">${pText(f,'title','Tarea',true)}<div class="row"><div class="grow">${pDate(f,'date','Fecha límite (opcional)',false,false)}</div><label class="grow">Hora<input type="time" name="time" value="${esc(f.time)}"></label></div><div class="row"><label class="grow">Prioridad${advChoice('priority',ADV_PRIORITIES,f.priority||'Media')}</label><label class="grow">Categoría${advChoice('cat',cats,f.cat||'Personal')}</label></div>${pNum(f,'duration','Duración estimada (minutos)',1,1440)}${pArea(f,'note','Descripción o notas')}<label>Subtareas (una por línea)<textarea name="subtasks" rows="3" placeholder="Ej. Leer apuntes&#10;Hacer test">${esc((f.subtasks||[]).map(x=>x.title).join('\n'))}</textarea></label><div class="row"><button class="main">${er?'Guardar cambios':'Añadir tarea'}</button>${er?'<button type="button" data-a="adv-task-cancel">Cancelar</button>':''}</div></form></section><section><h2>${taskPeriod==='day'?'Hoy y vencidas':'Lista de tareas'}</h2>${rows.length?`<div class="task-list">${rows.map(advTaskCard).join('')}</div>`:advEmpty('No hay tareas en esta vista.')}</section>`;}

// Evaluación académica: las fases manuales existentes se conservan; los registros nuevos aportan evidencia.
const advSubjectName=r=>advValidRecord(r.data.sub,'subject')?.data.name||r.data.subTitle||'Asignatura eliminada';
const advTopicName=r=>advValidRecord(r.data.topic,'topic')?.data.name||r.data.topicTitle||'Asignatura completa';
const advStudySelectors=(f,topicRequired=false)=>`<div class="row"><label class="grow">Asignatura<select name="sub" data-adv-subject required>${opts(all('subject'),f.sub,'Seleccionar asignatura')}</select></label><label class="grow">Tema<select name="topic" data-adv-topic ${topicRequired?'required':''}>${opts(topicsOf(f.sub),f.topic,topicRequired?'Seleccionar tema':'Asignatura completa')}</select></label></div>`;
const advSelectionOK=(f,req=false)=>!!advValidRecord(f.sub,'subject')&&(!f.topic?!req:advValidRecord(f.topic,'topic')?.data.sub===f.sub);
const advSnapshot=f=>({...f,subTitle:advValidRecord(f.sub,'subject')?.data.name||'',topicTitle:advValidRecord(f.topic,'topic')?.data.name||''});
const advRecordEdit=kind=>advValidRecord(advEdit[kind],kind);
const advFields=(kind)=>advRecordEdit(kind)?.data||{...advDraft,date:today()};
const advSave=(kind,data)=>{const id=advRecordEdit(kind)?.id||crypto.randomUUID();delete advEdit[kind];advDraft={sub:data.sub||'',topic:data.topic||''};put(id,kind,data);};
const advRecordButtons=r=>`<div class="row"><button data-a="adv-record-edit" data-id="${esc(r.id)}">Editar</button><button data-a="adv-record-delete" data-id="${esc(r.id)}">Eliminar</button></div>`;
const advFinishForm=(kind,er)=>`<div class="row"><button class="main">${er?'Guardar cambios':'Guardar'}</button>${er?`<button type="button" data-a="adv-record-cancel" data-kind="${kind}">Cancelar edición</button>`:''}</div>`;
const advScore=t=>Math.max(0,Math.min(10,10*(+t.correct-(+t.penalty||0)*+t.wrong)/Math.max(1,+t.total)));
const advPercent=t=>Math.round(100*(+t.correct||0)/Math.max(1,+t.total));
const advTestPhase=(t,p)=>{const manual=t.data.phases?.[p]||'',actual=p==='Test'?advRecent('test').find(x=>x.data.topic===t.id)?.data.date:p==='Repaso'?advRecent('review').find(x=>x.data.topic===t.id)?.data.date:'';return {date:[manual,actual||''].sort().pop(),auto:!!actual};};
function testsView(){const er=advRecordEdit('test'),f={penalty:0,...advFields('test')},list=advRecent('test'),mean=list.length?list.reduce((a,x)=>a+advScore(x.data),0)/list.length:null;
return `<section class="wide hero-panel study-hero"><div><h2>Registro de tests</h2><p>Guarda los resultados de tests hechos aquí, en clase o con cualquier otra herramienta.</p></div><div class="hero-number">${list.length}<small>tests</small></div></section><section id="adv-test-form"><h2>${er?'Editar test':'Nuevo test'}</h2><form id="adv-test">${advStudySelectors(f)}${pDate(f,'date','Fecha',true)}<div class="row"><div class="grow">${pNum(f,'total','Preguntas totales',1,10000,1,true)}</div><div class="grow">${pNum(f,'correct','Aciertos',0,10000,1,true)}</div></div><div class="row"><div class="grow">${pNum(f,'wrong','Fallos',0,10000,1,true)}</div><div class="grow">${pNum(f,'blank','En blanco',0,10000,1,true)}</div></div><div class="row"><div class="grow">${pNum(f,'penalty','Penalización por fallo (ej. 0,25)',0,10,0.01)}</div><div class="grow">${pNum(f,'min','Tiempo empleado (min)',1,1440)}</div></div><small>Nota = (aciertos − penalización × fallos) / preguntas × 10, con mínimo 0. Deja 0 si no penaliza.</small>${pText(f,'source','Fuente (opcional)')}${pArea(f,'note','Observaciones')}${advFinishForm('test',er)}</form></section><section><h2>Mis resultados</h2><div class="metric-grid">${advMetric('Tests registrados',list.length,'','lilac')}${advMetric('Nota media',mean===null?'—':decimalES(mean.toFixed(2))+'/10','Media de los tests','mint')}</div>${list.length?`<div class="stack-list">${list.map(r=>{const t=r.data;return `<article class="result-card"><div class="row"><div class="grow"><h3>${esc(advSubjectName(r))}</h3><small>${esc(advTopicName(r))} · ${advDateLabel(t.date)}</small></div><span class="score-pill">${decimalES(advScore(t).toFixed(2))}/10</span></div><progress max="100" value="${advPercent(t)}" aria-label="${advPercent(t)}% aciertos"></progress><p>${t.correct} aciertos · ${t.wrong} fallos · ${t.blank} en blanco · ${t.total} preguntas</p>${t.source?pLine('Fuente',t.source):''}${t.note?pLine('Notas',t.note):''}${advRecordButtons(r)}</article>`;}).join('')}</div>`:advEmpty('Aún no has registrado tests.')}</section>`;}
const ADV_KEYS=['A','B','C','D','E'];
const advAttempts=q=>all('attempt').filter(x=>x.data.question===q.id);
const advWrong=q=>advAttempts(q).filter(x=>x.data.ok===false).length+(q.data.initial&&q.data.correct&&q.data.initial!==q.data.correct?1:0);
const advQuestionOptions=q=>(q.data.options||[]).filter(o=>o.text);
const advCanQuiz=q=>advQuestionOptions(q).length>=2&&advQuestionOptions(q).some(o=>o.key===q.data.correct);
function advQuestionList(){return advRecent('question').filter(q=>(!questionFilter.sub||q.data.sub===questionFilter.sub)&&(!questionFilter.topic||q.data.topic===questionFilter.topic)&&(!questionFilter.search||`${q.data.text} ${q.data.explain||''}`.toLowerCase().includes(questionFilter.search.toLowerCase()))&&(questionFilter.mode==='all'||(questionFilter.mode==='errors'&&advWrong(q)>0)||(questionFilter.mode==='pending'&&!q.data.mastered)||(questionFilter.mode==='mastered'&&q.data.mastered)));}
function advQuizView(){if(!quiz)return '';if(quiz.index>=quiz.ids.length)return `<section class="wide quiz-panel"><h2>Práctica terminada</h2><p><strong class="big-number">${quiz.correct}/${quiz.answered}</strong> respuestas correctas de las contestadas.</p><button class="main" data-a="adv-quiz-close">Cerrar resultados</button></section>`;const q=advValidRecord(quiz.ids[quiz.index],'question');if(!q||!advCanQuiz(q))return `<section class="wide quiz-panel"><p>Esta pregunta ya no está disponible.</p><button data-a="adv-quiz-next">Siguiente</button></section>`;const answered=quiz.result&&quiz.result.id===q.id,options=advQuestionOptions(q);return `<section class="wide quiz-panel"><div class="row"><small class="grow">Pregunta ${quiz.index+1} de ${quiz.ids.length}</small><button data-a="adv-quiz-close">Salir</button></div><progress max="${quiz.ids.length}" value="${quiz.index+(answered?1:0)}"></progress><h2>${esc(q.data.text)}</h2><small>${esc(advSubjectName(q))} · ${esc(advTopicName(q))}</small><div class="quiz-options">${options.map(o=>`<button ${answered?'disabled':''} class="quiz-option ${answered?(o.key===quiz.result.correct?'answer-correct':o.key===quiz.result.chosen?'answer-wrong':''):''}" data-a="adv-quiz-answer" data-key="${o.key}"><span>${o.key}</span>${esc(o.text)}</button>`).join('')}</div>${answered?`<div class="feedback ${quiz.result.ok?'feedback-ok':'feedback-no'}"><b>${quiz.result.ok?'¡Correcto!':'La respuesta correcta es '+quiz.result.correct+'.'}</b>${q.data.explain?`<p>${esc(q.data.explain)}</p>`:''}</div><button class="main" data-a="adv-quiz-next">${quiz.index+1===quiz.ids.length?'Ver resultado':'Siguiente pregunta'}</button>`:''}</section>`;}
function questionsView(){const er=advRecordEdit('question'),f=advFields('question'),list=advQuestionList(),total=all('question');return `<section class="wide hero-panel study-hero"><div><h2>Banco de preguntas y errores</h2><p>Guarda las preguntas que necesitas practicar y vuelve a intentarlas sin ver la solución.</p></div><div class="hero-number">${total.length}<small>preguntas</small></div></section>${advQuizView()}<section class="wide"><h2>Practicar</h2><div class="row"><label class="grow">Asignatura<select id="adv-q-sub">${opts(all('subject'),questionFilter.sub,'Todas')}</select></label><label class="grow">Tema<select id="adv-q-topic">${opts(topicsOf(questionFilter.sub),questionFilter.topic,'Todos')}</select></label><label class="grow">Mostrar<select id="adv-q-mode">${[['all','Todas'],['errors','Falladas'],['pending','Sin dominar'],['mastered','Dominadas']].map(([k,l])=>`<option value="${k}" ${questionFilter.mode===k?'selected':''}>${l}</option>`).join('')}</select></label></div><div class="row"><input class="grow" id="adv-q-search" value="${esc(questionFilter.search)}" type="search" placeholder="Buscar preguntas" aria-label="Buscar preguntas"><button class="main" data-a="adv-quiz-start" ${list.some(advCanQuiz)?'':'disabled'}>Empezar práctica (${list.filter(advCanQuiz).length})</button></div><small>Se barajan las preguntas de esta vista que tienen solución registrada. Las preguntas sin solución se pueden guardar, pero no se incluyen en prácticas.</small></section><section id="adv-question-form"><h2>${er?'Editar pregunta':'Añadir pregunta'}</h2><form id="adv-question">${advStudySelectors(f)}<label>Enunciado<textarea name="text" rows="3" required>${esc(f.text)}</textarea></label>${ADV_KEYS.map((k,i)=>`<label>Opción ${k}${i>1?' (opcional)':''}<input name="q${k}" value="${esc((f.options||[]).find(o=>o.key===k)?.text)}" ${i<2?'required':''}></label>`).join('')}${pSelect(f,'correct','Respuesta correcta',ADV_KEYS,false,'No la sé todavía')}${pSelect(f,'initial','Mi respuesta original (opcional)',ADV_KEYS,false,'Sin registrar')}${pArea(f,'explain','Explicación de la respuesta')}${pText(f,'source','Fuente')}${advFinishForm('question',er)}</form></section><section><h2>Preguntas guardadas</h2>${list.length?`<div class="stack-list">${list.map(q=>`<article class="result-card"><div class="chips"><span class="chip">${esc(advSubjectName(q))}</span><span class="chip">${esc(advTopicName(q))}</span><span class="chip ${advWrong(q)?'chip-urgent':''}">${advWrong(q)} fallos</span></div><h3>${esc(q.data.text)}</h3><small>${advAttempts(q).length} intentos · ${q.data.mastered?'Dominada':'Por practicar'}${advCanQuiz(q)?'':' · Sin solución'}</small><details><summary>Ver opciones y solución</summary>${advQuestionOptions(q).map(o=>`<p>${o.key}. ${esc(o.text)} ${q.data.correct===o.key?'✓':''}</p>`).join('')}${pLine('Explicación',q.data.explain)}${pLine('Fuente',q.data.source)}</details><div class="row"><button data-a="adv-question-master" data-id="${esc(q.id)}">${q.data.mastered?'Quitar dominio':'Marcar dominada'}</button></div>${advRecordButtons(q)}</article>`).join('')}</div>`:advEmpty('Aún no hay preguntas en esta vista.')}</section>`;}

const ADV_REVIEW_RATINGS=['No lo recuerdo','Me cuesta bastante','Lo recuerdo parcialmente','Lo recuerdo bien','Lo domino'];
const advIntervals=()=>get('review-settings',{intervals:[1,3,7,14,30]}).intervals||[1,3,7,14,30];
let advScheduleMemo=null;
function advSchedule(){if(advScheduleMemo)return advScheduleMemo;const topics=all('topic'),revs=advRecent('review'),tests=advRecent('test'),intervals=advIntervals(),futureExams=exams().filter(e=>e.data.date>=today());const histories=new Map();revs.forEach(r=>{if(!histories.has(r.data.topic))histories.set(r.data.topic,[]);histories.get(r.data.topic).push(r);});const plans=[];topics.forEach(t=>{if(!advValidRecord(t.data.sub,'subject'))return;const history=histories.get(t.id)||[],last=history[0],manual=get('reviewplan:'+t.id),started=t.data.phases?.Estudiado,validStart=advValidDate(started);if(!last&&!validStart&&!advValidDate(manual.date))return;let step=0;[...history].reverse().forEach(x=>{const n=+x.data.rating;if(n<=2)step=0;else if(n>=4)step=Math.min(step+1,intervals.length-1);});let next=last?addDays(last.data.date,intervals[step]):validStart?addDays(started,intervals[0]):manual.date;const base=last?.data.date||(validStart?started:'');const exam=futureExams.find(e=>e.data.sub===t.data.sub);if(exam&&exam.data.date<next){const target=addDays(exam.data.date,-1);if(target>=today()&&(!base||target>base))next=target;}if(advValidDate(manual.date)&&(manual.after||'')===(last?.id||''))next=manual.date;const latestTest=tests.find(x=>x.data.topic===t.id);plans.push({topic:t,next,last,history,step,exam,score:latestTest?advScore(latestTest.data):null});});advScheduleMemo=plans.sort((a,b)=>a.next.localeCompare(b.next)||(+a.last?.data.rating||0)-(+b.last?.data.rating||0)||(a.score??10)-(b.score??10)||a.topic.data.name.localeCompare(b.topic.data.name,'es'));return advScheduleMemo;}
function advReviewEntries(d){return [...advSchedule().filter(x=>x.next===d).map(x=>({text:'Repasar: '+x.topic.data.name,tag:'Repaso',reviewTopic:x.topic.id})),...all('review').filter(x=>x.data.date===d).map(x=>({text:'✓ Repasado: '+advTopicName(x),tag:'Repaso realizado'}))];}
function advReviewCard(x){const t=x.topic,v=x.last?.data;return `<article class="result-card"><div class="row"><div class="grow"><h3>${esc(t.data.name)}</h3><small>${esc(subName(t.data.sub))}</small></div><span class="chip ${x.next<today()?'chip-urgent':x.next===today()?'chip-today':''}">${x.next<today()?'Vencido · ':x.next===today()?'Hoy · ':''}${advDateLabel(x.next)}</span></div><p>${v?`Último repaso: ${advDateLabel(v.date)} · ${esc(ADV_REVIEW_RATINGS[+v.rating-1]||'Sin valoración')}`:'Primer repaso'}${x.score!==null?' · Último test: '+decimalES(x.score.toFixed(2))+'/10':''}</p><div class="row"><button class="main" data-a="adv-review-topic" data-id="${esc(t.id)}">Registrar repaso</button></div></article>`;}
function reviewsView(){const list=advSchedule(),due=list.filter(x=>x.next<=today()),upcoming=list.filter(x=>x.next>today()),er=advRecordEdit('review'),f=advFields('review'),intervals=advIntervals();return `<section class="wide hero-panel study-hero"><div><h2>¿Qué debería repasar hoy?</h2><p>Los temas estudiados generan próximos repasos. Se priorizan las fechas vencidas y, a igualdad de fecha, los temas peor valorados.</p></div><div class="hero-number">${due.length}<small>por repasar</small></div></section><section><h2>Hoy y vencidos</h2>${due.length?due.map(advReviewCard).join(''):advEmpty('No tienes repasos vencidos ni programados para hoy.')}</section><section><h2>Próximos repasos</h2>${upcoming.length?upcoming.slice(0,20).map(advReviewCard).join(''):advEmpty('Marca un tema como Estudiado o programa un repaso.')}${upcoming.length>20?`<small>Se muestran los 20 más próximos de ${upcoming.length}.</small>`:''}</section><section class="wide" id="adv-review-form"><h2>${er?'Editar repaso':'Registrar un repaso'}</h2><form id="adv-review">${advStudySelectors(f,true)}${pDate(f,'date','Fecha del repaso',true)}<label>¿Cómo lo recuerdas?<select name="rating" required><option value="">Selecciona una valoración</option>${ADV_REVIEW_RATINGS.map((l,i)=>`<option value="${i+1}" ${+f.rating===i+1?'selected':''}>${i+1} · ${l}</option>`).join('')}</select></label>${pArea(f,'note','Qué necesito reforzar / observaciones')}${advFinishForm('review',er)}</form></section><section><h2>Programar una fecha</h2><form id="adv-review-plan">${advStudySelectors({...advDraft},true)}${pDate({date:today()},'date','Fecha del próximo repaso',true,false)}<button class="main">Programar</button></form><small>La fecha manual sustituye la sugerencia hasta que registres el siguiente repaso.</small></section><section><h2>Intervalos de repaso</h2><form id="adv-review-settings"><label>Días entre repasos<input name="intervals" value="${intervals.join(', ')}" required></label><button class="main">Guardar intervalos</button></form><p><small>Son intervalos orientativos desde el último estudio o repaso. Una valoración 1–2 vuelve al primer intervalo; 3 lo mantiene; 4–5 avanza al siguiente. Se intenta adelantar el repaso si hay un examen próximo.</small></p></section><section class="wide"><h2>Historial de repasos</h2>${advRecent('review').length?advRecent('review').map(r=>`<article class="result-card"><div class="row"><div class="grow"><h3>${esc(advTopicName(r))}</h3><small>${advDateLabel(r.data.date)} · ${esc(advSubjectName(r))}</small></div><span class="score-pill">${r.data.rating}/5</span></div><p>${esc(ADV_REVIEW_RATINGS[+r.data.rating-1]||'')}</p>${pLine('Notas',r.data.note)}${advRecordButtons(r)}</article>`).join(''):advEmpty('Los repasos realizados aparecerán aquí.')}</section>`;}
function studyHub(){return study();}

// El calendario muestra las mismas tareas y repasos, sin duplicar registros.
function advCalendarActions(x){return x.id?`<button data-a="delevent" data-id="${esc(x.id)}" aria-label="Eliminar evento">✕</button>`:x.taskId?`<button data-a="adv-task-edit" data-id="${esc(x.taskId)}">Editar</button>`:x.reviewTopic?`<button data-a="adv-review-topic" data-id="${esc(x.reviewTopic)}">Repasar</button>`:'';}
function advAgendaDay(d,form=false){const en=entries(d);const label=new Intl.DateTimeFormat('es-ES',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d));return `<section class="${form?'wide':''} agenda-day"><h2>${esc(label)}</h2>${en.length?`<ul>${en.map(x=>`<li><span><small>${esc(x.time||'')}</small> ${esc(x.text)} <span class="chip">${esc(x.tag)}</span></span>${advCalendarActions(x)}</li>`).join('')}</ul>`:advEmpty('Sin eventos ni tareas.')}${form?`<form id="newevent" class="row"><input class="grow" name="title" required placeholder="Nuevo evento" aria-label="Nuevo evento"><input type="time" name="time" aria-label="Hora"><select name="cat" aria-label="Categoría">${['Clase','Prácticas','Estudio','Deporte','Cita','Plan personal','Cumpleaños','Otro'].map(c=>`<option>${c}</option>`).join('')}</select><button class="main">Añadir</button></form>`:''}</section>`;}
function calendarHub(){
  day||=today();month||=day.slice(0,7);
  const controls=`<section class="wide calendar-controls">${advTabs([['day','Día'],['week','Semana'],['month','Mes']],calendarMode,'adv-calendar-mode')}<button data-a="adv-calendar-today">Hoy</button></section>`;
  if(calendarMode==='month')return controls+calView();
  const start=calendarMode==='week'?advMonday(day):day,end=calendarMode==='week'?addDays(start,6):start;
  const header=`<div class="row week-heading"><button data-a="adv-calendar-prev" aria-label="Anterior">‹</button><h2 class="grow">${advDateLabel(start)}${start!==end?' – '+advDateLabel(end):''}</h2><button data-a="adv-calendar-next" aria-label="Siguiente">›</button></div>`;
  if(calendarMode==='day')return controls+`<section class="wide">${header}</section>`+advAgendaDay(day,true);
  const week=Array.from({length:7},(_,i)=>addDays(start,i));
  const cells=week.map(d=>{
    const en=entries(d),label=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'][weekday(d)];
    return `<article class="week-day ${d===day?'is-selected':''} ${d===today()?'is-today':''}"><button class="week-day-head" data-a="adv-calendar-day" data-d="${d}" aria-pressed="${d===day}"><span>${label}</span><strong>${+d.slice(8)}</strong>${d===today()?'<small>Hoy</small>':''}</button><div class="week-day-events">${en.length?en.map(x=>`<div class="week-event" data-tag="${esc(x.tag)}">${x.time?`<small>${esc(x.time)}</small>`:''}<b>${esc(x.text)}</b><small>${esc(x.tag)}</small></div>`).join(''):'<small class="week-empty">Libre</small>'}</div><button class="week-add" data-a="adv-calendar-add" data-d="${d}" aria-label="Añadir evento el ${label}">+</button></article>`;
  }).join('');
  return controls+`<section class="wide week-board">${header}<div class="week-scroll"><div class="week-columns">${cells}</div></div><small>Selecciona un día para añadir o editar sus eventos debajo.</small></section>`+advAgendaDay(day,true);
}

// Estadísticas calculadas exclusivamente con registros reales.
function advStatsRange(){const d=today();if(statsPeriod==='day')return [d,d];if(statsPeriod==='week')return [advMonday(d),d];if(statsPeriod==='month')return [d.slice(0,7)+'-01',d];if(statsPeriod==='quarter'){const m=Math.floor((+d.slice(5,7)-1)/3)*3+1;return [`${d.slice(0,4)}-${String(m).padStart(2,'0')}-01`,d];}if(statsPeriod==='year')return [d.slice(0,4)+'-01-01',d];return [statsCustom.from||advMonday(d),statsCustom.to||d];}
const advCountDays=rs=>new Set(rs.map(x=>x.data.date)).size;
function advBars(title,rows,fmt=(n)=>decimalES(n),tone='rose'){const max=Math.max(1,...rows.map(x=>x.value));return `<div class="chart-block"><h3>${esc(title)}</h3>${rows.some(x=>x.value>0)?`<div class="chart-bars">${rows.map(x=>`<div class="chart-row"><span>${esc(x.label)}</span><div class="chart-track"><div class="chart-fill tone-${tone}" style="width:${100*x.value/max}%"></div></div><b>${esc(fmt(x.value))}</b></div>`).join('')}</div>`:advEmpty('Sin registros en este periodo.')}</div>`;}
function advSeries(rs,key,a,b){const len=Math.round((Date.parse(b)-Date.parse(a))/864e5)+1,vals=new Map();if(len<=31){for(let i=0;i<len;i++){const d=addDays(a,i);vals.set(d,0);}}else{let d=a.slice(0,7)+'-01';while(d<=b&&vals.size<62){vals.set(d.slice(0,7),0);const [y,m]=d.split('-').map(Number);d=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);}}rs.forEach(r=>{const k=len<=31?r.data.date:r.data.date.slice(0,7);if(vals.has(k))vals.set(k,vals.get(k)+(key?advNumber(r.data[key]):1));});return [...vals].map(([k,value])=>({label:len<=31?k.slice(8)+'/'+k.slice(5,7):k.slice(5,7)+'/'+k.slice(0,4),value}));}
function advHabitDates(h){const out=new Set(),prefix='check:'+h.id+':';all('check').forEach(r=>{if(r.id.startsWith(prefix)&&r.data.ok)out.add(r.id.slice(-10));});const add=rs=>rs.forEach(r=>{if(advValidDate(r.data.date))out.add(r.data.date);});const cfg=settingsOf();if(h.id==='habit:agua'){const map=new Map();all('water').forEach(x=>map.set(x.data.date,(map.get(x.data.date)||0)+advNumber(x.data.ml)));map.forEach((v,d)=>{if(v>=cfg.water)out.add(d);});}if(h.id==='habit:pasos')all('steps').forEach(x=>{if(+x.data.n>=cfg.steps)out.add(x.id.slice(-10));});if(h.id==='habit:estudio')add([...all('log'),...all('clinical'),...all('test'),...all('review'),...all('attempt')]);if(h.id==='habit:leer')add(all('reading').filter(x=>+x.data.pages>0||+x.data.min>0));if(h.id==='habit:deporte')add([...all('run'),...all('gym'),...all('bike')]);if(h.id==='habit:versiculo'||h.id==='habit:acto')add(all('diary').filter(x=>x.data.type===(h.id==='habit:acto'?'acto':'biblia')));return out;}
function statsView(){const [a,b]=advStatsRange(),inPeriod=r=>advWithin(r.data.date,a,b),logs=all('log').filter(inPeriod),tests=all('test').filter(inPeriod),revs=all('review').filter(inPeriod),attempts=all('attempt').filter(inPeriod),runs=all('run').filter(inPeriod),gym=all('gym').filter(inPeriod),bike=all('bike').filter(inPeriod),reading=all('reading').filter(inPeriod),practices=all('clinical').filter(inPeriod),drives=all('driving').filter(inPeriod),diaries=all('diary').filter(inPeriod),tasks=all('task'),completed=tasks.filter(x=>x.data.done&&advWithin(x.data.doneOn,a,b)),due=tasks.filter(x=>!x.data.done&&advWithin(x.data.date,a,b)),subjects=all('subject'),topics=all('topic'),dt=all('water').filter(inPeriod),waterDays=advCountDays(dt),stepRecords=all('steps').filter(x=>advWithin(x.id.slice(-10),a,b)),distance=sum(runs,'km'),mins=sum(logs,'min'),totalDays=Math.round((Date.parse(b)-Date.parse(a))/864e5)+1;const score=tests.length?tests.reduce((acc,r)=>acc+advScore(r.data),0)/tests.length:null;const phaseCounts=PHASES.map(p=>({label:p,value:topics.filter(t=>{if(p==='Test'||p==='Repaso'){const k=p==='Test'?'test':'review';return advWithin(t.data.phases?.[p],a,b)||all(k).some(x=>x.data.topic===t.id&&inPeriod(x));}return advWithin(t.data.phases?.[p],a,b);}).length}));
const subjectRows=subjects.map(s=>({label:s.data.name,value:sum(logs.filter(l=>l.data.sub===s.id),'min')}));const other=sum(logs.filter(l=>!subjects.some(s=>s.id===l.data.sub)),'min');if(other)subjectRows.push({label:'Sin asignatura',value:other});
return `<section class="wide hero-panel stats-hero"><div><h2>Estadísticas</h2><p>${advDateLabel(a)} – ${advDateLabel(b)} · Datos reales de tus registros</p></div><div class="hero-number">${advCountDays(logs)}<small>días de estudio con tiempo</small></div></section><section class="wide">${advTabs([['day','Hoy'],['week','Semana'],['month','Mes'],['quarter','Trimestre'],['year','Año'],['custom','Personalizado']],statsPeriod,'adv-stats-period')}${statsPeriod==='custom'?`<form id="adv-stats-range" class="row"><label class="grow">Desde<input type="date" name="from" value="${a}" max="${today()}" required></label><label class="grow">Hasta<input type="date" name="to" value="${b}" max="${today()}" required></label><button class="main">Aplicar</button></form>`:''}</section>
<section class="wide"><h2>Estudio</h2><div class="metric-grid">${advMetric('Tiempo de estudio',advMinText(mins),'Sesiones registradas','lilac')}${advMetric('Pomodoros',logs.filter(l=>l.data.pomo).length,'Completados','rose')}</div></section><section>${advBars('Tiempo de estudio por asignatura',subjectRows,advMinText,'lilac')}</section><section>${advBars('Evolución del estudio',advSeries(logs,'min',a,b),advMinText,'rose')}</section><section class="wide">${advBars('Temas con fases completadas en el periodo',phaseCounts,n=>n+' temas','mint')}</section>
<section class="wide"><h2>Hábitos y organización</h2><div class="metric-grid">${advMetric('Tareas completadas',completed.length,'Por fecha de finalización','rose')}${advMetric('Pendientes con fecha',due.length,'Fechas del periodo','lilac')}${advMetric('Agua media',waterDays?decimalES(sum(dt,'ml')/waterDays/1000)+' L':'—',waterDays?`${waterDays} días con registros`:'Sin registros','blue')}${advMetric('Pasos medios',stepRecords.length?decimalES(Math.round(sum(stepRecords,'n')/stepRecords.length)):'—',stepRecords.length?`${stepRecords.length} días con registros`:'Sin registros','mint')}</div>
<div class="chart-block"><h3>Constancia en hábitos</h3>${all('habit').length?`<div class="habit-summary">${all('habit').sort((x,y)=>x.data.order-y.data.order).map(h=>{const dates=[...advHabitDates(h)].filter(d=>advWithin(d,a,b)),n=h.data.weekly?new Set(dates.map(advMonday)).size:dates.length,den=h.data.weekly?Math.ceil((totalDays+weekday(a))/7):totalDays;return `<div class="chart-row"><span>${esc(habitName(h))}</span><progress max="${Math.max(1,den)}" value="${n}" aria-label="${n} de ${den}"></progress><b>${n}/${den} ${h.data.weekly?'sem.':'días'}</b></div>`;}).join('')}</div><small>Recuento de días o semanas del intervalo con el hábito marcado o respaldado por registros, no una valoración de tu esfuerzo. Los días sin registros no se distinguen de los no completados en esta versión.</small>`:advEmpty('Configura tus hábitos para ver su seguimiento.')}</div></section>
<section class="wide"><h2>Deporte</h2><div class="metric-grid">${advMetric('Running',decimalES(distance)+' km',runs.length+' sesiones','mint')}${advMetric('Tiempo corriendo',advMinText(sum(runs,'min')),'','rose')}${advMetric('Ritmo medio',distance>0?pace(sum(runs,'min'),distance):'—','Global, ponderado por distancia','blue')}${advMetric('Días de gimnasio',advCountDays(gym),gym.length+' ejercicios registrados','lilac')}${advMetric('Bicicleta estática',studyDuration(sum(bike,'min')),bike.length+' sesiones','blue')}${advMetric('Distancia en bicicleta',bike.some(r=>r.data.km!==''&&r.data.km!=null)?decimalES(sum(bike,'km'))+' km':'—','Kilómetros registrados','mint')}</div></section><section>${advBars('Kilómetros por fecha',advSeries(runs,'km',a,b),v=>decimalES(v)+' km','mint')}</section><section>${advBars('Ejercicios de gimnasio registrados',advSeries(gym,null,a,b),v=>v+' ej.','lilac')}</section>
<section class="wide"><h2>Vida personal</h2><div class="metric-grid">${advMetric('Libros terminados',all('book').filter(x=>x.data.status==='Terminado'&&advWithin(x.data.finish,a,b)).length,'','peach')}${advMetric('Páginas leídas',sum(reading,'pages'),advMinText(sum(reading,'min')),'rose')}${advMetric('Prácticas clínicas',practices.length,advCountDays(practices)+' días','blue')}${advMetric('Conducción',advCountDays(drives)+' días',advMinText(sum(drives,'min')),'mint')}${advMetric('Reflexiones bíblicas',diaries.filter(x=>x.data.type==='biblia').length,'','lilac')}${advMetric('Buenos actos',diaries.filter(x=>x.data.type==='acto').length,'','peach')}</div></section><section class="wide"><h2>Objetivos · estado actual</h2>${all('goal').length?all('goal').map(g=>{const st=g.data.steps||[];return `<div class="chart-row"><span>${esc(g.data.name)}</span><progress max="${Math.max(1,st.length)}" value="${st.filter(x=>x.ok).length}"></progress><b>${st.filter(x=>x.ok).length}/${st.length}</b></div>`;}).join(''):advEmpty('Todavía no tienes objetivos configurados.')}</section>`;}

// Apartados y acciones de navegación.
const ADV_NAV=[['inicio','Mi día','⌂'],['estudio','Estudio','◇'],['tareas','Tareas','✓'],['calendario','Calendario','▦'],['examenes','Exámenes','▤'],['pomodoro','Pomodoro','◷'],['deporte','Deporte','↗'],['objetivos','Objetivos','◎'],['diario','Personal','♡'],['estadisticas','Estadísticas','▥'],['ajustes','Ajustes','⚙']];
function advancedNav(cfg){return `<nav class="app-nav"><div class="nav-brand"><img class="brand-mark planner-brand-mark" src="planner-icon-192.png" alt=""><div><b>${esc(cfg.app)}</b><small>${esc(cfg.name)} · v4.9</small></div></div><div class="nav-primary">${ADV_NAV.slice(0,5).map(([v,n,i])=>`<button data-a="${v}" class="nav-link ${view===v?'main':''}" aria-current="${view===v?'page':'false'}"><span class="nav-icon" aria-hidden="true">${i}</span><span>${n}</span></button>`).join('')}<button class="nav-link mobile-more ${ADV_NAV.slice(5).some(x=>x[0]===view)?'main':''}" data-a="adv-nav-more" aria-expanded="${navMore}"><span class="nav-icon" aria-hidden="true">···</span><span>Más</span></button></div><div class="nav-secondary ${navMore?'nav-open':''}">${ADV_NAV.slice(5).map(([v,n,i])=>`<button data-a="${v}" class="nav-link ${view===v?'main':''}" aria-current="${view===v?'page':'false'}"><span class="nav-icon" aria-hidden="true">${i}</span><span>${n}</span></button>`).join('')}</div></nav>`;}
function advOpenStudy(tab,topic=''){studyTab=tab;view='estudio';if(topic){const t=advValidRecord(topic,'topic');advDraft=t?{sub:t.data.sub,topic:t.id}:{};}else advDraft={};advEdit={};render();scrollTo(0,0);}
app.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,k=b.dataset.k,r=items[b.dataset.id];if(ADV_NAV.some(x=>x[0]===a)&&navMore){navMore=false;render();}if(a==='adv-nav-more'){navMore=!navMore;render();return;}if(a==='tareas'||a==='estadisticas'){view=a;render();scrollTo(0,0);return;}if(a==='adv-task-period'){taskPeriod=k;render();return;}if(a==='adv-task-edit'&&r?.kind==='task'&&!r.deleted){taskEditId=r.id;view='tareas';render();$('#adv-task-form')?.scrollIntoView({block:'start',behavior:'smooth'});return;}if(a==='adv-task-cancel'){taskEditId='';render();return;}if(a==='adv-task-tomorrow'&&r?.kind==='task'&&!r.deleted){put(r.id,'task',{...r.data,date:addDays(today(),1)});return;}if(a==='adv-subtask'&&r?.kind==='task'&&!r.deleted){const i=+b.dataset.i,st=(r.data.subtasks||[]).map((x,j)=>i===j?{...x,done:!x.done}:x);put(r.id,'task',{...r.data,subtasks:st});return;}if(a==='adv-study-tab'){studyTab=k;advDraft=sub?{sub}:{};advEdit={};render();return;}if(a==='adv-study-open'){advOpenStudy(k);return;}if(a==='adv-topic-test'){advOpenStudy('tests',b.dataset.id);return;}if(a==='adv-topic-question'){advOpenStudy('questions',b.dataset.id);return;}if(a==='adv-review-topic'){advOpenStudy('reviews',b.dataset.id);$('#adv-review-form')?.scrollIntoView({block:'start',behavior:'smooth'});return;}if(a==='adv-record-edit'&&r&&!r.deleted&&['test','question','review'].includes(r.kind)){advEdit[r.kind]=r.id;render();$(`#adv-${r.kind}-form`)?.scrollIntoView({block:'start',behavior:'smooth'});return;}if(a==='adv-record-cancel'){delete advEdit[b.dataset.kind];render();return;}if(a==='adv-record-delete'&&r&&!r.deleted&&['test','question','review'].includes(r.kind)&&confirm('¿Eliminar este registro?')){delete advEdit[r.kind];put(r.id,r.kind,r.data,true);return;}if(a==='adv-question-master'&&r?.kind==='question'&&!r.deleted){put(r.id,'question',{...r.data,mastered:!r.data.mastered});return;}if(a==='adv-quiz-start'){const ids=advQuestionList().filter(advCanQuiz).map(q=>q.id);for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}if(ids.length){quiz={ids,index:0,correct:0,answered:0,result:null};render();scrollTo(0,0);}return;}if(a==='adv-quiz-close'){quiz=null;render();return;}if(a==='adv-quiz-next'&&quiz){const q=advValidRecord(quiz.ids[quiz.index],'question');if(quiz.result||!q||!advCanQuiz(q)){quiz.index++;quiz.result=null;render();}return;}if(a==='adv-quiz-answer'&&quiz&&!quiz.result){const q=advValidRecord(quiz.ids[quiz.index],'question'),chosen=b.dataset.key;if(!q||!advCanQuiz(q)||!advQuestionOptions(q).some(o=>o.key===chosen))return;const ok=chosen===q.data.correct;quiz.result={id:q.id,chosen,correct:q.data.correct,ok};quiz.answered++;if(ok)quiz.correct++;put(crypto.randomUUID(),'attempt',{date:today(),question:q.id,sub:q.data.sub,topic:q.data.topic,chosen,correct:q.data.correct,ok});return;}if(a==='adv-calendar-mode'){calendarMode=k;render();return;}if(a==='adv-calendar-today'){day=today();month=day.slice(0,7);render();return;}if(a==='adv-calendar-prev'||a==='adv-calendar-next'){day=addDays(day||today(),(a==='adv-calendar-prev'?-1:1)*(calendarMode==='week'?7:1));month=day.slice(0,7);render();return;}if(a==='adv-calendar-day'||a==='adv-calendar-add'){day=b.dataset.d;month=day.slice(0,7);render();if(a==='adv-calendar-add')$('#newevent')?.scrollIntoView({block:'center',behavior:'smooth'});return;}if(a==='adv-stats-period'){statsPeriod=k;render();return;}});
app.addEventListener('change',e=>{const el=e.target;if(el.dataset?.advSubject!==undefined){const t=el.form?.querySelector('[data-adv-topic]');if(t)t.innerHTML=opts(topicsOf(el.value),'',t.required?'Seleccionar tema':'Asignatura completa');return;}if(el.id==='adv-task-cat'){taskCat=el.value;render();}if(el.id==='adv-task-search'){taskSearch=el.value;render();}if(el.id==='adv-q-sub'){questionFilter.sub=el.value;questionFilter.topic='';render();}if(el.id==='adv-q-topic'){questionFilter.topic=el.value;render();}if(el.id==='adv-q-mode'){questionFilter.mode=el.value;render();}if(el.id==='adv-q-search'){questionFilter.search=el.value;render();}});
app.addEventListener('submit',e=>{const form=e.target;if(!form.id?.startsWith('adv-'))return;e.preventDefault();const fd=new FormData(form),f=Object.fromEntries(fd);Object.keys(f).forEach(k=>{if(typeof f[k]==='string')f[k]=f[k].trim();});if(form.id==='adv-task'){if(!f.title||f.date&&!advValidDate(f.date)||!ADV_PRIORITIES.includes(f.priority)||!pOptional(f.duration,1,1440,true))return alert('Comprueba el título, la fecha y la duración.');const old=advValidRecord(taskEditId,'task'),titles=[...new Set((f.subtasks||'').split('\n').map(x=>x.trim()).filter(Boolean))].slice(0,50),st=titles.map(title=>({title,done:!!old?.data.subtasks?.find(x=>x.title===title&&x.done)}));const id=old?.id||crypto.randomUUID();taskEditId='';put(id,'task',{...old?.data,...f,duration:f.duration?+f.duration:'',subtasks:st});return;}if(form.id==='adv-test'){if(!advSelectionOK(f)||!pDateOK(f.date)||!pFinite(f.total,1,10000,true)||!pFinite(f.correct,0,10000,true)||!pFinite(f.wrong,0,10000,true)||!pFinite(f.blank,0,10000,true)||+f.correct+ +f.wrong+ +f.blank!==+f.total||!pOptional(f.penalty,0,10)||!pOptional(f.min,1,1440,true))return alert('Comprueba los datos: aciertos, fallos y blancos deben sumar el total de preguntas.');advSave('test',advSnapshot({...f,total:+f.total,correct:+f.correct,wrong:+f.wrong,blank:+f.blank,penalty:+f.penalty||0,min:f.min?+f.min:''}));return;}if(form.id==='adv-question'){const options=ADV_KEYS.filter(k=>f['q'+k]).map(k=>({key:k,text:f['q'+k]}));if(!advSelectionOK(f)||!f.text||!f.qA||!f.qB||f.correct&&!options.some(o=>o.key===f.correct)||f.initial&&!options.some(o=>o.key===f.initial))return alert('Introduce enunciado, dos opciones como mínimo y una solución que exista, o déjala sin registrar.');const old=advRecordEdit('question');advSave('question',advSnapshot({sub:f.sub,topic:f.topic,date:old?.data.date||today(),text:f.text,options,correct:f.correct,initial:f.initial,explain:f.explain,source:f.source,mastered:!!old?.data.mastered}));return;}if(form.id==='adv-review'){if(!advSelectionOK(f,true)||!pDateOK(f.date)||!pFinite(f.rating,1,5,true))return alert('Selecciona el tema, la fecha y la valoración del repaso.');advSave('review',advSnapshot({...f,rating:+f.rating}));return;}if(form.id==='adv-review-plan'){if(!advSelectionOK(f,true)||!advValidDate(f.date)||f.date<today())return alert('Elige un tema y una fecha de hoy en adelante.');const last=advRecent('review').find(x=>x.data.topic===f.topic);put('reviewplan:'+f.topic,'reviewplan',{topic:f.topic,date:f.date,after:last?.id||''});return;}if(form.id==='adv-review-settings'){const v=(f.intervals||'').split(/[,;\s]+/).filter(Boolean).map(Number);if(v.length<1||v.length>8||v.some((x,i)=>!Number.isInteger(x)||x<1||x>365||(i&&x<=v[i-1])))return alert('Escribe entre 1 y 8 números crecientes, de 1 a 365 días, separados por comas.');put('review-settings','review-settings',{intervals:v});return;}if(form.id==='adv-stats-range'){if(!advValidDate(f.from)||!advValidDate(f.to)||f.from>f.to||f.to>today()||(Date.parse(f.to)-Date.parse(f.from))/864e5>365*5)return alert('Selecciona un intervalo válido de hasta cinco años, sin fechas futuras.');statsCustom={from:f.from,to:f.to};render();return;}});

// Cabeceras de cada vista: título, información real y una forma visual propia.
function sectionHero(v){
  if(['inicio','tareas','estadisticas'].includes(v))return '';
  const d=today(),mon=addDays(d,-weekday(d)),week=r=>r.data.date>=mon&&r.data.date<=d;
  const subjects=all('subject'),topics=all('topic'),goals=all('goal'),upcoming=exams().filter(r=>r.data.date>=d);
  const daily=all('habit').filter(h=>!h.data.weekly),doneToday=daily.filter(h=>done(h,d)).length;
  const builds={
    estudio:{title:'Estudio',sub:sub&&items[sub]&&!items[sub].deleted?items[sub].data.name:`${subjects.length} asignaturas · ${topics.filter(t=>t.data.phases?.Estudiado).length} temas estudiados`,value:sub&&items[sub]&&!items[sub].deleted?topicsOf(sub).length:topics.length,label:'temas',tone:'study',icon:'◇'},
    examenes:{title:'Exámenes',sub:upcoming.length?`Próximo: ${subName(upcoming[0].data.sub)} · ${days(upcoming[0].data.date)===0?'hoy':days(upcoming[0].data.date)===1?'mañana':days(upcoming[0].data.date)+' días'}`:'Organiza tus próximas fechas',value:upcoming.length,label:'próximos',tone:'exam',icon:'▤'},
    pomodoro:{title:'Pomodoro',sub:`${hours(all('log').filter(l=>l.data.date===d))} de estudio hoy`,value:all('log').filter(l=>l.data.date===d&&l.data.pomo).length,label:'pomodoros hoy',tone:'focus',icon:'◷'},
    calendario:{title:'Calendario',sub:new Intl.DateTimeFormat('es-ES',{dateStyle:'full',timeZone:'UTC'}).format(new Date(day||d)),value:entries(day||d).length,label:'en el día seleccionado',tone:'calendar',icon:'▦'},
    deporte:{title:'Deporte',sub:`Running, gimnasio y bicicleta · ${all('bike').filter(week).length} sesiones de bici esta semana`,value:decimalES(sum(all('run').filter(week),'km'))+' km',label:'esta semana',tone:'sport',icon:'↗'},
    objetivos:{title:`Objetivos de ${currentYear()}`,sub:'Tus metas y los pasos para alcanzarlas',value:goals.length,label:'objetivos',tone:'goals',icon:'◎'},
    habitos:{title:'Mis hábitos',sub:'Constancia diaria y seguimiento semanal',value:`${doneToday}/${daily.length}`,label:'completados hoy',tone:'habits',icon:'✿'},
    ajustes:{title:'Ajustes',sub:'Tu perfil, preferencias y copia de seguridad',value:'',label:'',tone:'settings',icon:'⚙'}
  };
  if(v==='diario'){
    const p={
      personal:{title:'Mi diario',value:all('diary').filter(r=>r.data.type==='personal').length,label:'entradas',icon:'♡',tone:'journal'},
      biblia:{title:'Biblia',value:all('diary').filter(r=>r.data.type==='biblia').length,label:'reflexiones',icon:'◇',tone:'bible'},
      acto:{title:'Buenos actos',value:all('diary').filter(r=>r.data.type==='acto').length,label:'registrados',icon:'♡',tone:'act'},
      lecturas:{title:'Mis lecturas',value:all('book').filter(b=>b.data.status==='Terminado'&&inYear(b.data.finish)).length,label:'libros este año',icon:'▤',tone:'books'},
      clinica:{title:'Prácticas clínicas',value:all('clinical').filter(r=>inYear(r.data.date)).length,label:'prácticas este año',icon:'✚',tone:'clinic'},
      conduccion:{title:'Conducción',value:new Set(all('driving').filter(r=>inYear(r.data.date)).map(r=>r.data.date)).size,label:'días este año',icon:'↗',tone:'drive'}
    }[personalTab]||{title:'Vida personal',value:'',label:'',icon:'♡',tone:'journal'};
    builds.diario={...p,sub:'Vida personal'};
  }
  const m=builds[v];if(!m)return '';
  return `<header class="wide section-hero section-hero-${m.tone}"><div class="section-hero-content"><div class="section-hero-icon" aria-hidden="true">${m.icon}</div><div><h1>${esc(m.title)}</h1>${m.sub?`<p>${esc(m.sub)}</p>`:''}</div></div><div class="section-hero-orb">${m.value!==''?`<strong>${esc(m.value)}</strong><small>${esc(m.label)}</small>`:`<span aria-hidden="true">${m.icon}</span>`}</div></header>`;
}
function fillPlannerRows(){
  const main=$('main[data-view]');if(!main?.children)return;
  let group=[];
  const flush=()=>{if(group.length%2){group[group.length-1].classList.add('layout-full');if(group.length>=3&&group.every(e=>e.classList.contains('subject-card')))group.slice(-3).forEach(e=>e.classList.add('layout-third'));}group=[];};
  Array.from(main.children).forEach(e=>{if(e.tagName==='SECTION'&&!e.classList.contains('wide'))group.push(e);else flush();});flush();
}
function render() {
  if (!user) return;
  advScheduleMemo=null;
  const cfg = settingsOf();
  document.documentElement.dataset.theme = cfg.dark ? 'dark' : '';
  document.title = cfg.app;
  const d = today(), h = +new Intl.DateTimeFormat('es', {hour:'numeric', hourCycle:'h23', timeZone:'Europe/Madrid'}).format(new Date());
  const ml = all('water').filter(w => w.data.date === d).reduce((a, w) => a + w.data.ml, 0);
  const steps = get('steps:' + d).n ?? '';
  const tasks = all('task').filter(t => advTaskMatch(t,'day')||(!t.data.done&&t.data.top)).sort(advSortTasks);
  const top = tasks.filter(t => t.data.top);
  const pend = Object.values(items).filter(r => r.pending).length;
  const full = Math.min(8, Math.floor(ml / cfg.water * 8));
  const dailyHabits=all('habit').filter(h=>!h.data.weekly),doneHabits=dailyHabits.filter(h=>done(h,d)).length,dailyLogs=all('log').filter(l=>l.data.date===d),td=tasks.filter(t=>t.data.done).length;
  const home = `
  <header class="wide dashboard-hero"><div class="hero-content"><div class="eyebrow">${esc(cfg.app)} · Mi día</div><h1>${h < 6 || h >= 21 ? 'Buenas noches' : h < 14 ? 'Buenos días' : 'Buenas tardes'}, ${esc(cfg.name)}</h1>
    <div>${new Intl.DateTimeFormat('es-ES', {dateStyle:'full', timeZone:'Europe/Madrid'}).format(new Date())}</div>
    ${exams().find(x => days(x.data.date) >= 0) ? (x => `<div>Próximo examen: ${esc(subName(x.data.sub))}, en ${days(x.data.date)} días</div>`)(exams().find(x => days(x.data.date) >= 0)) : ''}
    <label class="intention">Mi intención para hoy<input id="intent" aria-label="Intención del día" placeholder="¿Qué quiero conseguir hoy?" value="${esc(get('int:' + d).text)}"></label></div><div class="hero-ring" style="--progress:${dailyHabits.length?Math.round(doneHabits/dailyHabits.length*100):0}%"><div><strong>${doneHabits}/${dailyHabits.length}</strong><small>hábitos diarios</small></div></div></header>
  <section class="wide overview-section"><div class="metric-grid">${advMetric('Estudio de hoy',advMinText(sum(dailyLogs,'min')),dailyLogs.filter(l=>l.data.pomo).length+' pomodoros','lilac')}${advMetric('Tareas de hoy',td+'/'+tasks.length,'Completadas','rose')}${advMetric('Agua',decimalES(ml/1000)+' L','Objetivo: '+decimalES(cfg.water/1000)+' L','blue')}${advMetric('Pasos',steps===''?'—':decimalES(+steps),'Objetivo: '+decimalES(cfg.steps),'mint')}</div></section>

  <section class="wide"><h2>Hoy en el calendario</h2><ul>${entries(d).map(x => `<li><span>${esc(x.time)} ${esc(x.text)} <small>${esc(x.tag)}</small></span></li>`).join('') || '<li><small>Nada programado.</small></li>'}</ul></section>
  <section class="priority-panel"><h2>Lo más importante de hoy</h2><small>Elige hasta tres tareas tocando su ☆.</small><ul>${top.map(taskLi).join('') || '<li><small>Todavía no has elegido ninguna.</small></li>'}</ul></section>
  <section class="tasks-panel"><div class="row"><h2 class="grow">Tareas de hoy</h2><button data-a="tareas">Ver todas</button></div><small>Añade una tarea o marca una como completada.</small><form id="add" class="row"><input class="grow" name="title" required placeholder="Nueva tarea" aria-label="Nueva tarea"><input class="grow" type="date" name="date" value="${d}" aria-label="Fecha (opcional)"><button class="main">Añadir</button></form>
    <ul>${tasks.filter(t => !t.data.top).map(taskLi).join('')||'<li><small>Sin tareas pendientes para hoy.</small></li>'}</ul></section>
  <section class="water-panel"><h2>Agua</h2><div class="glasses" aria-hidden="true">${Array.from({length:8}, (_, i) => `<i class="${i < full ? 'full' : ''}"></i>`).join('')}</div>
    <div class="water-total"><strong>${decimalES(ml/1000)} L</strong><small>de ${decimalES(cfg.water/1000)} L</small></div><div class="water-presets">${[['normal','Vaso normal',cfg.waterNormal],['large','Vaso grande',cfg.waterLarge],['bottle','Owala',cfg.waterBottle]].map(([k,label,n])=>`<button class="water-dose" data-a="water" data-ml="${n}" aria-label="Añadir ${label}: ${n} ml"><span aria-hidden="true" class="drink-icon drink-${k}"></span><b>${label}</b><small>+${n} ml</small></button>`).join('')}</div><div class="row water-footer"><button data-a="unwater" ${ml?'':'disabled'}>Deshacer último</button><button data-a="ajustes">Cambiar medidas</button></div></section>
  <section class="steps-panel"><h2>Pasos</h2><progress max="${cfg.steps}" value="${steps || 0}"></progress><p>${steps === '' ? 'Sin registrar' : steps + ' pasos'} (objetivo ${cfg.steps})</p>
    <input id="steps" type="number" min="0" inputmode="numeric" aria-label="Pasos de hoy" placeholder="Pasos de hoy" value="${steps}"></section>${homeHabits(d)}`;
  const settings = `
  <section class="wide"><h2>Personaliza ${esc(cfg.app)}</h2><form id="cfg" class="settings-form">
    <div class="settings-group"><h3>Tu perfil</h3><div class="row"><label class="grow">Tu nombre<input name="name" value="${esc(cfg.name)}" required></label><label class="grow">Nombre de la app<input name="app" value="${esc(cfg.app)}" required></label></div><label class="row"><input type="checkbox" name="dark" style="width:auto" ${cfg.dark?'checked':''}> Modo oscuro</label></div>
    <div class="settings-group"><h3>Tus objetivos y medidas</h3><div class="row"><label class="grow">Objetivo diario de agua (ml)<input name="water" type="number" min="250" max="20000" value="${cfg.water}" required></label><label class="grow">Objetivo diario de pasos<input name="steps" type="number" min="1" max="200000" value="${cfg.steps}" required></label></div><div class="water-settings"><label>Vaso normal (ml)<input name="waterNormal" type="number" min="1" max="3000" step="1" value="${cfg.waterNormal}" required></label><label>Vaso grande (ml)<input name="waterLarge" type="number" min="1" max="3000" step="1" value="${cfg.waterLarge}" required></label><label>Owala (ml)<input name="waterBottle" type="number" min="1" max="3000" step="1" value="${cfg.waterBottle}" required></label></div><small>Configura la capacidad de tus tres recipientes. Los cambios se aplican a las próximas tomas de agua.</small></div>
    <div class="row"><button class="main">Guardar cambios</button></div></form></section>
  <section class="wide"><h2>Cuenta y copia de seguridad</h2><p>Exporta una copia de tus registros o cierra la sesión cuando lo necesites. La copia contiene datos personales; no la compartas.</p><div class="row"><button type="button" data-a="export">Exportar copia (JSON)</button><button type="button" data-a="out">Cerrar sesión</button></div></section>`;
  const left = $('.tabla')?.scrollLeft || 0;
  app.innerHTML = `<main data-view="${view}">${sectionHero(view)}${view === 'inicio' ? home : view === 'estudio' ? studyHub() : view === 'examenes' ? examView() : view === 'pomodoro' ? pomoView() : view === 'habitos' ? habitView() : view === 'calendario' ? calendarHub() : view === 'deporte' ? sportView() : view === 'objetivos' ? goalView() : view === 'diario' ? personalView() : view === 'tareas' ? tasksView() : view === 'estadisticas' ? statsView() : settings}<small class="wide" role="status">${pend ? pend + ' cambios pendientes. ' : ''}${status}</small></main>
  ${view !== 'pomodoro' && stopwatchState().session ? `<button class="mini main" data-a="pomodoro" aria-label="Ver cronómetro">⏱ <span class="stopwatch-mini-clock">${stopwatchClock(stopwatchMs())}</span></button>` : view !== 'pomodoro' && get('timer').phase ? `<button class="mini main" data-a="pomodoro" aria-label="Ver temporizador">⏱ <span class="clock2">${clock(remaining(get('timer')))}</span></button>` : ''}
  ${advancedNav(cfg)}`;
  fillPlannerRows();
  if ($('.tabla')) $('.tabla').scrollLeft = left;
  bibleLoadVisible();
}

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, r = items[b.dataset.id];
  if (a === 'inicio' || a === 'ajustes' || a === 'estudio') { view = a; sub = null; if(a==='estudio')studyTab='subjects'; render(); }
  if (a === 'seed') SUBJECTS.forEach(([name, color], i) => put('subject:' + i, 'subject', {name, color}));
  if (a === 'open' || a === 'back') { sub = a === 'open' ? r.id : null; filter = ''; render(); scrollTo(0, 0); }
  if (a === 'rename') { const name = prompt('Nuevo nombre', r.data.name)?.trim(); if (name) put(r.id, r.kind, {...r.data, name}); }
  if(a==='edit-topic-pages'&&r?.kind==='topic'&&!r.deleted){
    const value=prompt('Número de páginas de '+r.data.name+' (deja vacío si no lo sabes)',String(r.data.pages??''));
    if(value===null||value===undefined)return;
    const raw=value.trim(), n=Number(raw);
    if(raw!==''&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<0))return alert('Introduce un número entero de páginas igual o mayor que cero.');
    const pages=raw===''?'':String(n);
    if(String(r.data.pages??'')!==pages)put(r.id,'topic',{...r.data,pages});
  }
  if (a === 'delsub' && confirm('¿Eliminar la asignatura y todos sus temas?')) { topicsOf(r.id).forEach(t => put(t.id, 'topic', t.data, true)); sub = null; put(r.id, 'subject', r.data, true); }
  if (a === 'deltopic' && confirm('¿Eliminar este tema?')) put(r.id, 'topic', r.data, true);
  if (a === 'phase') { const phases = {...r.data.phases}, p = b.dataset.p; if (phases[p]) delete phases[p]; else phases[p] = today(); put(r.id, 'topic', {...r.data, phases}); }
  if (a === 'level') put(r.id, 'topic', {...r.data, level: r.data.level === +b.dataset.n ? 0 : +b.dataset.n});
  if (a === 'water') {const n=+b.dataset.ml;if(Number.isInteger(n)&&n>0&&n<=3000)put(crypto.randomUUID(), 'water', {date: today(), ml:n});}
  if (a === 'unwater') {
    const last = all('water').filter(w => w.data.date === today()).sort((x, y) => x.updated_at.localeCompare(y.updated_at)).pop();
    if (last) put(last.id, 'water', last.data, true);
  }
  if (a === 'done') put(r.id, 'task', {...r.data, done: !r.data.done, doneOn: r.data.done?'':today()});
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
  if (e.target.id === 'cfg') {
    const nums=['water','steps','waterNormal','waterLarge','waterBottle'];
    if(nums.some(k=>!Number.isInteger(+f[k])||+f[k]<(k==='water'?250:1)||+f[k]>(k==='water'?20000:k==='steps'?200000:3000)))return alert('Comprueba las cantidades en ml y el objetivo de pasos.');
    view='inicio';put('settings','settings',{...settingsOf(),...f,...Object.fromEntries(nums.map(k=>[k,+f[k]])),dark:!!f.dark});
  }
  if (e.target.id === 'login') {
    const {error} = await db.auth.signInWithPassword(f);
    if (error) $('#msg').textContent = 'No se ha podido entrar. Revisa correo, contraseña y conexión.';
  }
});

function login() {
  document.title=BRAND_NAME;
  app.innerHTML = `<form id="login" class="login planner-login"><img class="login-logo" src="planner-icon-192.png" alt=""><h1>${esc(BRAND_NAME)}</h1><input name="email" type="email" required placeholder="Correo" aria-label="Correo"><input name="password" type="password" required placeholder="Contraseña" aria-label="Contraseña"><button class="main">Entrar</button><button type="button" id="reset">He olvidado mi contraseña</button><small id="msg" role="status"></small></form>`;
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
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', {updateViaCache:'none'}).then(reg => reg.update()).catch(() => {});
