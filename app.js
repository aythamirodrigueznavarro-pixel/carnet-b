/* Carnet B · Teórico DGT — app de estudio (PWA, sin servidor). */
'use strict';

const TEMAS = [
  [1,'Definiciones'],[2,'Documentación'],[3,'El estado del conductor'],[4,'Obligaciones de conductores y peatones'],
  [5,'Dispositivos de seguridad'],[6,'Elementos del vehículo'],[7,'Sistema de luces'],[8,'Señales de circulación'],
  [9,'La vía'],[10,'Velocidad y distancias'],[11,'Maniobras'],[12,'Normas de preferencia'],
  [13,'Transportar personas y cargas'],[14,'Conducir de forma segura'],[15,'Mecánica y mantenimiento'],
  [16,'Accidentes de tráfico'],[17,'Conducción preventiva y eficiente'],[18,'Permiso por puntos'],[19,'Novedades 2025-2026']
].map(([n,t])=>({n,t}));
// Orden recomendado: primero lo que más cae y lo que da base al resto.
const ORDEN = [1,8,10,12,11,3,18,19,2,7,9,4,5,6,13,14,16,17,15];
const PESO = {8:1.6,10:1.7,11:1.5,12:1.6,3:1.3,18:1.1,19:1.2}; // peso en simulacros
const BOX_DIAS = [0,1,3,7,14,30];
const EXAM_N = 30, EXAM_MIN = 30, EXAM_MAX_FALLOS = 3;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const hoy = (d=new Date()) => d.toISOString().slice(0,10);
const DAY = 864e5;

/* ---------- Datos ---------- */
const DB = { q:{}, byTema:{}, temaInfo:{}, senales:[], total:0 };

async function loadData(){
  const files = TEMAS.map(t => `data/tema_${String(t.n).padStart(2,'0')}.json`);
  const res = await Promise.allSettled(files.map(f => fetch(f).then(r => { if(!r.ok) throw 0; return r.json(); })));
  res.forEach((r,i) => {
    const n = TEMAS[i].n; DB.byTema[n] = [];
    if (r.status !== 'fulfilled') return;
    const d = r.value; DB.temaInfo[n] = d;
    for (const q of d.preguntas || []) {
      if (!q || !Array.isArray(q.o) || q.o.length !== 3) continue;
      q.tema = n; DB.q[q.id] = q; DB.byTema[n].push(q.id);
    }
  });
  try { DB.senales = await fetch('data/senales.json').then(r=>r.json()); } catch(e){ DB.senales=[]; }
  DB.total = Object.keys(DB.q).length;
}

/* ---------- Azar con semilla (para retos) ---------- */
function rngFrom(seed){ let a = seed>>>0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a>>>15, 1 | a); t = t + Math.imul(t ^ t>>>7, 61 | t) ^ t; return ((t ^ t>>>14)>>>0)/4294967296; }; }
const hashStr = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h,16777619); } return h>>>0; };
const shuffle = (a, r=Math.random) => { a=[...a]; for (let i=a.length-1;i>0;i--){ const j=Math.floor(r()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; };

/* ---------- Preguntas de señales (generadas) ---------- */
function signQ(code, r=Math.random){
  const s = DB.senales.find(x => x.code === code); if (!s) return null;
  const same = DB.senales.filter(x => x.code !== code && x.tipo === s.tipo && x.desc !== s.desc);
  const pool = same.length >= 2 ? same : DB.senales.filter(x => x.code !== code);
  const reverse = r() < 0.3;
  const ds = shuffle(pool, r).slice(0,2);
  if (reverse) {
    return { id:'sen-'+code, tema:'S', p:`¿Qué señal indica lo siguiente?<br><i>«${esc(s.desc)}»</i>`, o:[s.img, ds[0].img, ds[1].img],
      c:0, e:`Es la señal ${s.code} (${s.tipo.toLowerCase()}): ${s.desc}`, img:null, gen:true };
  }
  return { id:'sen-'+code, tema:'S', p:'¿Qué indica esta señal?', o:[s.desc, ds[0].desc, ds[1].desc], c:0,
    e:`Señal ${s.code} (${s.tipo.toLowerCase()}).`, img:s.img, gen:true };
}
const getQ = (id, r) => id.startsWith('sen-') ? signQ(id.slice(4), r) : DB.q[id];

/* ---------- Perfiles y progreso ---------- */
const store = {
  get(k, d){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch(e){ return d; } },
  set(k, v){ localStorage.setItem(k, JSON.stringify(v)); }
};
let profiles = store.get('cb_profiles', { active:null, list:[] });
let P = null; // progreso del perfil activo
function loadProfile(){ P = profiles.active ? store.get('cb_p_'+profiles.active, null) : null; if (P) { P.cards ||= {}; P.sims ||= []; P.days ||= {}; P.read ||= {}; P.temaTests ||= {}; } }
function save(){ if (profiles.active) store.set('cb_p_'+profiles.active, P); }
function newProfile(name, examDate){
  const id = Date.now().toString(36);
  profiles.list.push({ id, name }); profiles.active = id; store.set('cb_profiles', profiles);
  P = { name, examDate: examDate || null, created: hoy(), cards:{}, sims:[], days:{}, read:{}, temaTests:{} }; save();
}

function grade(id, ok){
  const now = Date.now(); const c = P.cards[id] || { n:0, ok:0, box:0, due:0, last:null, wrong:0 };
  c.n++; if (ok) { c.ok++; c.box = Math.min(5, c.box + 1); } else { c.wrong++; c.box = 1; }
  c.due = now + (ok ? BOX_DIAS[c.box] : 0) * DAY - (ok ? 3600e3 : 0); // margen de 1 h
  c.last = ok ? 1 : 0; c.t = now; P.cards[id] = c;
  const d = P.days[hoy()] ||= { n:0, ok:0, sen:0, tema:0 }; d.n++; if (ok) d.ok++; if (id.startsWith('sen-')) d.sen++;
  save();
}

/* ---------- Métricas ---------- */
function temaStats(n){
  const ids = n === 'S' ? DB.senales.map(s=>'sen-'+s.code) : DB.byTema[n] || [];
  let seen=0, mast=0, ok=0, tot=0, wrongNow=0;
  for (const id of ids){ const c = P.cards[id]; if (!c) continue; seen++; tot+=c.n; ok+=c.ok; if (c.box>=3) mast++; if (c.last===0) wrongNow++; }
  const total = ids.length;
  const acc = tot ? ok/tot : 0;
  return { total, seen, mast, acc, wrongNow, pctSeen: total ? seen/total : 0, pctMast: total ? mast/total : 0,
    trabajado: total>0 && seen/total >= .8 && acc >= .85 };
}
const dueIds = () => Object.entries(P.cards).filter(([id,c]) => c.due <= Date.now() && (DB.q[id] || id.startsWith('sen-'))).sort((a,b)=>a[1].box-b[1].box).map(([id])=>id);
const wrongIds = () => Object.entries(P.cards).filter(([id,c]) => c.last===0 && (DB.q[id] || id.startsWith('sen-'))).sort((a,b)=>b[1].wrong-a[1].wrong).map(([id])=>id);
function streak(){ let s=0; let d=new Date(); if (!(P.days[hoy(d)]?.n >= 20)) d = new Date(d - DAY); while (P.days[hoy(d)]?.n >= 20){ s++; d = new Date(d - DAY); } return s; }
function simStreak(){ let s=0; for (let i=P.sims.length-1;i>=0;i--){ if (P.sims[i].fallos<=2) s++; else break; } return s; }
function readiness(){
  const ids = Object.keys(DB.q); if (!ids.length) return { pct:0 };
  let seen=0, mast=0; for (const id of ids){ const c=P.cards[id]; if (c){ seen++; if (c.box>=3) mast++; } }
  const last = P.sims.slice(-5);
  const v = f => f<=2 ? 1 : f===3 ? .75 : Math.max(0, .75 - (f-3)*.15);
  const sim = last.length ? last.reduce((a,s)=>a+v(s.fallos),0)/5 : 0;
  const pct = Math.round(100*(.2*seen/ids.length + .3*mast/ids.length + .5*sim));
  return { pct, cov:seen/ids.length, mast:mast/ids.length, sim };
}
function temasTrabajados(){ return TEMAS.filter(t => DB.byTema[t.n]?.length && temaStats(t.n).trabajado).length; }
function temasConPreguntas(){ return TEMAS.filter(t => DB.byTema[t.n]?.length).length; }
function daysLeft(){ if (!P.examDate) return null; return Math.ceil((new Date(P.examDate) - new Date(hoy()))/DAY); }
function dailyGoal(){
  const dl = daysLeft(); const unseen = Object.keys(DB.q).filter(id=>!P.cards[id]).length + DB.senales.filter(s=>!P.cards['sen-'+s.code]).length;
  if (!dl || dl <= 0) return 60;
  return Math.max(40, Math.min(160, Math.ceil((unseen*1.6 + 300)/Math.max(1,dl-2))));
}

/* ---------- Selección de preguntas ---------- */
function pickWeighted(ids, k, r=Math.random){
  const now = Date.now();
  const w = ids.map(id => { const c = P.cards[id]; let s = !c ? 3 : c.last===0 ? 4 : c.due<=now ? 2.2 : c.box>=4 ? .3 : .8; return { id, s: s*(0.5 + r()) }; });
  return w.sort((a,b)=>b.s-a.s).slice(0,k).map(x=>x.id);
}
function buildSim(seed){
  const r = seed ? rngFrom(seed) : Math.random;
  const temas = TEMAS.filter(t => DB.byTema[t.n]?.length);
  const nSen = DB.senales.length ? 4 : 0, nBank = EXAM_N - nSen;
  const weights = temas.map(t => Math.sqrt(DB.byTema[t.n].length) * (PESO[t.n]||1));
  const W = weights.reduce((a,b)=>a+b,0);
  // reparto proporcional
  let quota = temas.map((t,i)=>Math.floor(nBank*weights[i]/W));
  let rest = nBank - quota.reduce((a,b)=>a+b,0);
  const order = shuffle(temas.map((t,i)=>i), r); for (let i=0; rest>0; i=(i+1)%order.length){ quota[order[i]]++; rest--; }
  let ids = [];
  temas.forEach((t,i) => { const pool = DB.byTema[t.n]; const take = seed ? shuffle(pool, r).slice(0,quota[i]) : pickWeighted(pool, quota[i], r); ids.push(...take); });
  const sen = shuffle(DB.senales, r).slice(0,nSen).map(s=>'sen-'+s.code);
  ids = shuffle([...ids, ...sen], r);
  return ids;
}

/* ---------- Navegación ---------- */
let view = { name:'home' }; const hist = [];
function go(name, args={}, push=true){ if (push && view.name !== name) hist.push(view); view = { name, ...args }; render(); window.scrollTo(0,0); }
function back(){ const v = hist.pop() || { name:'home' }; view = v; render(); }
const TABS = [['home','🏠','Hoy'],['temas','📚','Temas'],['senales','🚸','Señales'],['examen','📝','Examen'],['progreso','📈','Progreso']];
function renderTabs(){
  const root = ['home','temas','senales','examen','progreso'];
  const active = root.includes(view.name) ? view.name : (view.tab || '');
  $('#tabs').innerHTML = view.name==='quiz' && view.s.mode==='exam' && !view.s.done ? '' :
    TABS.map(([k,i,l]) => `<button class="${active===k?'on':''}" onclick="hist.length=0;go('${k}',{},false)"><span class="i">${i}</span>${l}</button>`).join('');
}
function header(title, showBack, extra=''){
  $('#top').innerHTML = `${showBack?'<button class="back" onclick="back()">‹</button>':''}<h1>${title}</h1>${extra}`;
}
function toast(msg){ const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(),2200); }

function render(){
  if (!P && view.name !== 'onboarding') view = { name:'onboarding' };
  (VIEWS[view.name] || VIEWS.home)();
  renderTabs();
}

const pct = x => Math.round(x*100)+'%';
const bar = (x, cls='') => `<div class="bar ${cls}"><i style="width:${Math.round(Math.min(1,x)*100)}%"></i></div>`;

/* ---------- Vistas ---------- */
const VIEWS = {};

VIEWS.onboarding = () => {
  header('Carnet B · Teórico', false);
  $('#app').innerHTML = `
  <div class="card center"><div style="font-size:56px">🚗</div><h2>Saca el teórico rápido</h2>
  <p class="muted">${DB.total} preguntas tipo DGT del temario oficial, ${DB.senales.length} señales con imagen, simulacros de examen y repaso inteligente de tus fallos.</p></div>
  <div class="card"><label>¿Cómo te llamas?</label><input id="nm" placeholder="Tu nombre" autocomplete="given-name">
  <label>Fecha prevista del examen teórico (opcional)</label><input id="ed" type="date" min="${hoy()}">
  <p class="small muted">Si no la sabes aún, déjala vacía. La app te marca un objetivo diario según la fecha.</p>
  <button class="btn" onclick="(()=>{const n=$('#nm').value.trim(); if(!n){toast('Escribe tu nombre');return;} newProfile(n,$('#ed').value); hist.length=0; go('metodo',{first:true},false);})()">Empezar</button>
  ${profiles.list.length?`<button class="btn ghost" onclick="go('perfiles')">Usar un perfil existente</button>`:''}</div>`;
};

VIEWS.home = () => {
  header(`Hola, ${esc(P.name)} 👋`, false, `<button class="back" onclick="go('ajustes')">⚙︎</button>`);
  const R = readiness(), dl = daysLeft(), goal = dailyGoal(), d = P.days[hoy()] || {n:0,ok:0,sen:0};
  const tt = temasTrabajados(), tc = temasConPreguntas(), ss = simStreak();
  const fase = tt < tc ? 1 : ss < 5 ? 2 : 3;
  const faseTxt = ['', 'Fase 1 · Aprender los temas', 'Fase 2 · Simulacros y repaso', 'Fase 3 · ¡Listo para examinarte!'][fase];
  const next = ORDEN.find(n => DB.byTema[n]?.length && !temaStats(n).trabajado);
  const due = dueIds().length;
  const simHoy = P.sims.some(s => s.date.slice(0,10) === hoy());
  const temaHoy = (P.days[hoy()]?.tema||0) > 0;
  const tasks = [];
  if (next) tasks.push({ ic:'📖', t:`Tema ${next}: ${TEMAS.find(t=>t.n===next).t}`, s:'Lee la chuleta y haz el test del tema hasta superar el 85 %', done:temaHoy, a:`go('tema',{n:${next}})` });
  if (due) tasks.push({ ic:'🔁', t:`Repaso espaciado (${due})`, s:'Preguntas que toca repasar hoy para no olvidarlas', done:false, a:`startRepaso()` });
  else tasks.push({ ic:'🔁', t:'Repaso espaciado', s:'Al día. ¡Bien!', done:true, a:`startRepaso()` });
  const senStats = temaStats('S');
  if (senStats.pctMast < .9) tasks.push({ ic:'🚸', t:'15 señales del día', s:`${pct(senStats.pctMast)} de las señales dominadas`, done:(d.sen||0)>=15, a:`startSenales()` });
  if (tt >= Math.ceil(tc/2) || fase>1) tasks.push({ ic:'📝', t:'Simulacro de examen DGT', s:'30 preguntas · 30 min · máximo 3 fallos', done:simHoy, a:`startSim()` });
  $('#app').innerHTML = `
  <div class="card"><div class="row">
    <div class="ring" style="--p:${R.pct};--c:${R.pct>=85?'var(--ok)':'var(--pri)'}"><div><b>${R.pct}%</b><span class="small muted">preparado</span></div></div>
    <div style="flex:1"><span class="pill ${fase===3?'ok':''}">${faseTxt}</span>
      <p class="small" style="margin:8px 0 4px"><b>${tt}/${tc}</b> temas dominados · <b>${ss}/5</b> simulacros seguidos con ≤2 fallos</p>
      <p class="small muted" style="margin:0">🔥 Racha: <b>${streak()}</b> días${dl!=null?` · ⏳ Examen en <b>${dl}</b> días`:''}</p>
    </div></div>
    <div style="margin-top:14px"><div class="row small" style="justify-content:space-between"><span>Objetivo de hoy</span><b>${d.n}/${goal} preguntas</b></div>${bar(d.n/goal, d.n>=goal?'ok':'')}</div>
  </div>
  <div class="card"><h2>Tu plan de hoy</h2>
    ${tasks.map(t=>`<div class="task ${t.done?'done':''}" onclick="${t.a}"><span class="ic">${t.done?'✅':t.ic}</span><div class="grow"><b>${t.t}</b><div class="small muted">${t.s}</div></div><span class="muted">›</span></div>`).join('')}
  </div>
  <div class="grid2">
    <button class="tile" onclick="startRapido()"><span class="big">⚡</span><b>Test rápido</b><span class="small muted">10 preguntas mezcladas</span></button>
    <button class="tile" onclick="startFallos()"><span class="big">🎯</span><b>Mis fallos</b><span class="small muted">${wrongIds().length} pendientes</span></button>
    <button class="tile" onclick="go('reto')"><span class="big">🤝</span><b>Reto con amigo</b><span class="small muted">Mismo examen, a ver quién gana</span></button>
    <button class="tile" onclick="go('metodo')"><span class="big">🧭</span><b>El método</b><span class="small muted">Cómo aprobar a la primera</span></button>
  </div>`;
};

VIEWS.temas = () => {
  header('Temas', false);
  $('#app').innerHTML = `<p class="small muted">Ordenados por prioridad: los primeros son los que más preguntas dan en el examen. Un tema está <b>dominado</b> cuando has visto el 80 % de sus preguntas con un 85 % de aciertos.</p>
  <div class="card list">${ORDEN.map(n => { const t = TEMAS.find(x=>x.n===n); const st = temaStats(n); const has = st.total>0;
    return `<div class="item" onclick="${has?`go('tema',{n:${n}})`:`toast('Tema en preparación')`}"><div class="num ${st.trabajado?'done':''}">${st.trabajado?'✓':n}</div>
    <div class="grow"><div class="t">${t.t}</div><div class="small muted">${has?`${st.total} preguntas · ${pct(st.pctSeen)} vistas · ${st.seen?pct(st.acc):'–'} aciertos`:'Próximamente'}</div>${has?bar(st.pctMast, st.trabajado?'ok':''):''}</div><span class="muted">›</span></div>`; }).join('')}</div>`;
};

VIEWS.tema = () => {
  const n = view.n, t = TEMAS.find(x=>x.n===n), info = DB.temaInfo[n] || {}, st = temaStats(n);
  header(`Tema ${n}`, true); view.tab='temas';
  $('#app').innerHTML = `<div class="card"><h2>${t.t}</h2>
    <div class="grid2 small" style="margin:10px 0"><div>Vistas<br><b>${st.seen}/${st.total}</b></div><div>Aciertos<br><b>${st.seen?pct(st.acc):'–'}</b></div><div>Dominadas<br><b>${st.mast}</b></div><div>Falladas ahora<br><b>${st.wrongNow}</b></div></div>
    ${bar(st.pctMast, st.trabajado?'ok':'')}
    ${st.trabajado?'<p class="pill ok" style="margin-top:10px">Tema dominado ✓</p>':''}
    <button class="btn ${P.read[n]?'sec':''}" onclick="go('chuleta',{n:${n}})">📄 ${P.read[n]?'Repasar':'Leer'} la chuleta del tema</button>
    <button class="btn ${P.read[n]?'':'sec'}" onclick="startTema(${n},15)">✏️ Test del tema (15 preguntas)</button>
    <button class="btn ghost" onclick="startTema(${n},999)">Todas las preguntas del tema (${st.total})</button>
    ${st.wrongNow?`<button class="btn ghost" onclick="startList(wrongIds().filter(id=>DB.q[id]?.tema===${n}),'Fallos del tema ${n}')">Repetir mis fallos de este tema (${st.wrongNow})</button>`:''}
    ${n===8?`<button class="btn ghost" onclick="go('senales')">🚸 Ir al módulo de señales con imágenes</button>`:''}
  </div>
  <p class="small muted center">Consejo: haz primero el test aunque no hayas leído (activa la memoria), luego lee la chuleta y repite.</p>`;
};

VIEWS.chuleta = () => {
  const n = view.n, t = TEMAS.find(x=>x.n===n), info = DB.temaInfo[n] || {};
  header(`Chuleta · Tema ${n}`, true); view.tab='temas';
  P.read[n] = hoy(); save();
  $('#app').innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${t.t}</h2><button class="speak" onclick="speak([...document.querySelectorAll('.chuleta li')].map(x=>x.textContent).join('. '))">🔊 Escuchar</button></div>
    <h3>Lo que tienes que saber</h3><ul class="chuleta">${(info.resumen||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>
    ${(info.trampas||[]).length?`<h3>⚠️ Trampas típicas del examen</h3><ul class="chuleta">${info.trampas.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}
  </div><button class="btn" onclick="startTema(${n},15)">Hacer el test del tema</button>`;
};

VIEWS.senales = () => {
  header('Señales', false);
  const st = temaStats('S'); const f = view.f || 'Todas';
  const list = DB.senales.filter(s => f==='Todas' || s.tipo===f);
  $('#app').innerHTML = `<div class="card"><h2>${DB.senales.length} señales oficiales</h2>
    <p class="small muted" style="margin-top:0">Dominadas: ${st.mast} · Vistas: ${st.seen} · Aciertos: ${st.seen?pct(st.acc):'–'}</p>${bar(st.pctMast)}
    <button class="btn" onclick="startSenales()">🎯 Test de señales (15)</button>
    <div class="grid2"><button class="btn sec" onclick="go('flash',{f:'${f}',i:0,show:false})">🃏 Tarjetas</button><button class="btn sec" onclick="startSenales('${f}')">Test solo ${f==='Todas'?'mezcla':f.toLowerCase()}</button></div></div>
  <div class="seg">${['Todas','Peligro','Reglamentación','Indicación'].map(x=>`<button class="${x===f?'on':''}" onclick="go('senales',{f:'${x}'},false)">${x==='Reglamentación'?'Reglam.':x}</button>`).join('')}</div>
  <div class="sgrid">${list.map(s=>{ const c=P.cards['sen-'+s.code]; return `<div class="s" onclick="go('flash',{f:'${f}',i:${list.indexOf(s)},show:true})"><img loading="lazy" src="${s.img}" alt="${s.code}">${s.code} ${c?(c.box>=3?'✅':c.last===0?'❌':''):''}</div>`; }).join('')}</div>`;
};

VIEWS.flash = () => {
  header('Tarjetas de señales', true); view.tab='senales';
  const list = DB.senales.filter(s => view.f==='Todas' || s.tipo===view.f); const i = ((view.i%list.length)+list.length)%list.length; const s = list[i];
  $('#app').innerHTML = `<p class="small muted center">${i+1} / ${list.length} · Toca la tarjeta para ver el significado</p>
  <div class="card flash" onclick="view.show=!view.show;render()"><img src="${s.img}" alt="">
    ${view.show?`<h2 style="margin-top:14px">${s.code} · ${s.tipo}</h2><p>${esc(s.desc)}</p>`:'<p class="muted" style="margin-top:18px">¿Qué significa?</p>'}</div>
  ${view.show?`<div class="grid2"><button class="btn ko" onclick="grade('sen-${s.code}',false);view.i++;view.show=false;render()">No la sabía</button><button class="btn ok" onclick="grade('sen-${s.code}',true);view.i++;view.show=false;render()">La sabía</button></div>`:
  `<div class="grid2"><button class="btn ghost" onclick="view.i--;view.show=false;render()">‹ Anterior</button><button class="btn sec" onclick="view.show=true;render()">Ver respuesta</button></div>`}`;
};

VIEWS.examen = () => {
  header('Examen', false);
  const last = P.sims.slice(-10);
  $('#app').innerHTML = `<div class="card"><h2>Simulacro oficial DGT</h2>
    <p class="small muted" style="margin-top:0">30 preguntas · 30 minutos · 3 opciones · apruebas con <b>3 fallos como máximo</b>. No ves si aciertas hasta corregir, igual que en el examen real.</p>
    <button class="btn" onclick="startSim()">Empezar simulacro</button>
    <button class="btn sec" onclick="go('reto')">🤝 Reto con un amigo (mismo examen)</button></div>
  <div class="card"><h2>Tus simulacros</h2>${last.length?simChart(last):'<p class="muted small">Aún no has hecho ninguno.</p>'}
    <p class="small">Meta para presentarte: <b>5 simulacros seguidos con 2 fallos o menos</b>. Llevas <b>${simStreak()}</b>.</p></div>
  <div class="card"><h2>📹 Pregunta con vídeo</h2><p class="small">Desde finales de 2025 la DGT está metiendo en el examen una pregunta de <b>percepción del riesgo</b> con un vídeo corto (rotondas, cruces, incorporaciones, adelantamientos, distracciones). Puedes verlo hasta 3 veces y después salen la pregunta y las opciones. Practica gratis con los vídeos oficiales:</p>
    <a class="btn ghost" style="text-align:center;text-decoration:none" href="https://www.dgt.es/muevete-con-seguridad/conviertete-en-un-buen-conductor/test-de-prediccion-de-riesgos/" target="_blank" rel="noopener">Test de predicción de riesgos (DGT) ↗</a></div>`;
};
function simChart(list){
  const w=300,h=130,bw=w/list.length; const max=Math.max(8,...list.map(s=>s.fallos));
  const y = v => h-18 - (v/max)*(h-30);
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
  <line x1="0" x2="${w}" y1="${y(3)}" y2="${y(3)}" stroke="var(--ko)" stroke-dasharray="4 4" stroke-width="1"/>
  <text x="${w-2}" y="${y(3)-4}" text-anchor="end" font-size="10" fill="var(--ko)">límite 3 fallos</text>
  ${list.map((s,i)=>`<rect x="${i*bw+bw*.2}" y="${y(s.fallos)}" width="${bw*.6}" height="${h-18-y(s.fallos)}" rx="3" fill="${s.fallos<=2?'var(--ok)':s.fallos===3?'var(--warn)':'var(--ko)'}"/>
  <text x="${i*bw+bw/2}" y="${y(s.fallos)-3}" text-anchor="middle" font-size="10" fill="var(--ink)">${s.fallos}</text>
  <text x="${i*bw+bw/2}" y="${h-4}" text-anchor="middle" font-size="9" fill="var(--muted)">${s.date.slice(8,10)}/${s.date.slice(5,7)}</text>`).join('')}</svg>`;
}

VIEWS.reto = () => {
  header('Reto con un amigo', true); view.tab='examen';
  $('#app').innerHTML = `<div class="card"><h2>¿Quién saca menos fallos?</h2>
    <p class="small muted" style="margin-top:0">Crea un reto y pásale el código a tu amigo. Los dos haréis exactamente el mismo examen de 30 preguntas. Cuenta como simulacro.</p>
    <button class="btn" onclick="(()=>{const c=Array.from({length:6},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join('');startSim(c);})()">Crear reto nuevo</button></div>
  <div class="card"><label>¿Tienes un código de reto?</label><input id="rc" placeholder="Ej.: K7PQ2M" style="text-transform:uppercase" maxlength="8">
    <button class="btn sec" onclick="(()=>{const c=$('#rc').value.trim().toUpperCase(); if(c.length<4){toast('Código no válido');return;} startSim(c);})()">Hacer ese reto</button></div>
  ${P.sims.filter(s=>s.code).slice(-5).reverse().map(s=>`<div class="card small">Reto <b>${s.code}</b> · ${s.date.slice(0,10)} · <b>${s.fallos} fallos</b> ${s.fallos<=3?'✅':'❌'}</div>`).join('')}`;
};

VIEWS.progreso = () => {
  header('Progreso', false);
  const R = readiness(), sen = temaStats('S'), tt = temasTrabajados(), tc = temasConPreguntas(), ss = simStreak();
  const total = Object.values(P.cards).reduce((a,c)=>a+c.n,0), ok = Object.values(P.cards).reduce((a,c)=>a+c.ok,0);
  const days = Array.from({length:14},(_,i)=>hoy(new Date(Date.now()-(13-i)*DAY)));
  const mx = Math.max(20,...days.map(d=>P.days[d]?.n||0));
  const checks = [
    [tt===tc && tc>0, `Todos los temas dominados (${tt}/${tc})`],
    [sen.pctMast>=.85, `85 % de las señales dominadas (${pct(sen.pctMast)})`],
    [ss>=5, `5 simulacros seguidos con ≤2 fallos (${ss}/5)`],
    [dueIds().length<=15, `Repaso al día (${dueIds().length} pendientes)`],
  ];
  const peor = TEMAS.filter(t=>DB.byTema[t.n]?.length).map(t=>({t,st:temaStats(t.n)})).filter(x=>x.st.seen>=5).sort((a,b)=>a.st.acc-b.st.acc).slice(0,4);
  $('#app').innerHTML = `<div class="card center"><div class="ring" style="margin:0 auto;--p:${R.pct};--c:${R.pct>=85?'var(--ok)':'var(--pri)'}"><div><b>${R.pct}%</b><span class="small muted">preparado</span></div></div>
    <p class="small muted">Se calcula con lo que has visto (20 %), lo que dominas (30 %) y tus 5 últimos simulacros (50 %).</p></div>
  <div class="card"><h2>¿Listo para pedir examen?</h2>${checks.map(([y,t])=>`<div class="check"><span class="b ${y?'y':''}">${y?'✓':''}</span><span>${t}</span></div>`).join('')}
    <p class="small ${checks.every(c=>c[0])?'':'muted'}">${checks.every(c=>c[0])?'🎉 <b>Cumples todo. Pide fecha de examen.</b>':'Cuando estén los 4 en verde, estás listo.'}</p></div>
  <div class="card"><h2>Últimos 14 días</h2><svg class="chart" viewBox="0 0 280 110" preserveAspectRatio="none">${days.map((d,i)=>{const v=P.days[d]?.n||0; const hh=v/mx*85; return `<rect x="${i*20+3}" y="${95-hh}" width="14" height="${hh}" rx="3" fill="${v>=dailyGoal()?'var(--ok)':'var(--pri)'}"/><text x="${i*20+10}" y="107" font-size="8" text-anchor="middle" fill="var(--muted)">${d.slice(8)}</text>`;}).join('')}</svg>
    <p class="small muted">${total} respuestas en total · ${total?pct(ok/total):'–'} de aciertos · ${P.sims.length} simulacros</p></div>
  ${peor.length?`<div class="card"><h2>Temas más flojos</h2>${peor.map(x=>`<div class="task" onclick="go('tema',{n:${x.t.n}})"><div class="grow"><b>${x.t.t}</b><div class="small muted">${pct(x.st.acc)} aciertos</div></div><span class="muted">›</span></div>`).join('')}</div>`:''}`;
};

VIEWS.metodo = () => {
  header('El método', !view.first);
  $('#app').innerHTML = `
  <div class="card"><h2>🎯 El examen</h2><ul class="chuleta">
    <li><b>30 preguntas</b>, 3 opciones cada una, <b>30 minutos</b>. Apruebas con <b>3 fallos como máximo</b>.</li>
    <li>Se hace en ordenador. Desde finales de 2025 se está añadiendo <b>una pregunta con vídeo</b> de percepción del riesgo (se puede ver hasta 3 veces).</li>
    <li>Según PONS Seguridad Vial, <b>4 de cada 10 fallos son de límites de velocidad</b>. Le siguen prioridad de paso, adelantamientos, señales, distancias y alcohol.</li>
  </ul></div>
  <div class="card"><h2>🧭 El sistema en 3 fases</h2>
    <h3>Fase 1 · Aprender (días 1-10)</h3><p class="small">Un tema o dos al día en el orden de la app. Para cada tema: <b>test primero</b>, después la <b>chuleta</b>, y repite el test hasta pasar del 85 %. Además, 15 señales al día.</p>
    <h3>Fase 2 · Simulacros (días 8-18)</h3><p class="small">Un simulacro al día como mínimo, cronometrado. Lo que falles entra solo en el <b>repaso espaciado</b>: te vuelve a salir al día siguiente, a los 3, 7, 14 y 30 días hasta que no se te olvide.</p>
    <h3>Fase 3 · Listo</h3><p class="small">Cuando hagas <b>5 simulacros seguidos con 2 fallos o menos</b>, todos los temas en verde y las señales dominadas, pide fecha. Ese margen de un fallo te cubre los nervios del día del examen.</p>
    <p class="small muted">Con 1,5-2 h al día se suele llegar en 2-3 semanas. Con 30 min al día, unos 2 meses.</p></div>
  <div class="card"><h2>🧠 Por qué funciona</h2><ul class="chuleta small">
    <li><b>Recordar es mejor que releer</b>: hacer test (recuperación activa) fija la memoria mucho más que leer el libro varias veces.</li>
    <li><b>Repaso espaciado</b>: repasar justo antes de olvidar ahorra horas.</li>
    <li><b>Ataca tus fallos</b>: la app te pone más preguntas de lo que fallas y menos de lo que ya dominas.</li>
    <li><b>Poco y todos los días</b> rinde más que un atracón el fin de semana. Mantén la racha 🔥.</li></ul></div>
  <div class="card"><h2>✍️ Trucos para el día del examen</h2><ul class="chuleta small">
    <li>Lee la pregunta <b>entera y despacio</b>: el tipo de vía (urbana, autovía, convencional) y el vehículo cambian la respuesta.</li>
    <li>Cuidado con <b>"siempre", "nunca", "solo"</b> y con las excepciones.</li>
    <li>Tienes 1 minuto por pregunta: si dudas, marca la que creas y <b>vuelve al final</b>.</li>
    <li>Revisa todas antes de entregar. El resultado sale en la app <b>miDGT</b> en más o menos 1 hora.</li></ul></div>
  <div class="card"><h2>📋 Trámites (comprueba en la DGT)</h2><ul class="chuleta small">
    <li>Edad mínima: 18 años. Necesitas el <b>certificado psicotécnico</b> de un centro de reconocimiento.</li>
    <li>Tasa DGT 2026: unos <b>94,05 €</b> (teórico y práctico). Incluye <b>2 convocatorias</b>; si suspendes las dos, hay que pagar otra tasa.</li>
    <li>El teórico aprobado <b>vale 2 años</b> para sacar el práctico.</li>
    <li>En Tenerife el cuello de botella es el <b>examen práctico</b> (hay mucha lista de espera): apúntate a la autoescuela y empieza las clases prácticas cuanto antes, en paralelo con el teórico.</li></ul></div>
  ${view.first?`<button class="btn" onclick="hist.length=0;go('home',{},false)">¡Vamos! Empezar el plan</button>`:''}`;
};

VIEWS.ajustes = () => {
  header('Ajustes', true);
  $('#app').innerHTML = `<div class="card"><label>Nombre</label><input id="nm" value="${esc(P.name)}">
    <label>Fecha del examen teórico</label><input id="ed" type="date" value="${P.examDate||''}">
    <button class="btn" onclick="P.name=$('#nm').value.trim()||P.name;P.examDate=$('#ed').value||null;profiles.list.find(p=>p.id===profiles.active).name=P.name;store.set('cb_profiles',profiles);save();toast('Guardado');back()">Guardar</button></div>
  <div class="card"><h2>Copia de seguridad</h2><p class="small muted" style="margin-top:0">Tu progreso se guarda solo en este móvil. Si cambias de móvil o borras el navegador, descarga antes una copia.</p>
    <button class="btn sec" onclick="exportar()">⬇️ Descargar copia</button>
    <label class="btn ghost" style="text-align:center">⬆️ Restaurar copia<input type="file" accept=".json" class="hidden" onchange="importar(this.files[0])"></label></div>
  <div class="card"><button class="btn ghost" onclick="go('perfiles')">👥 Cambiar de perfil / añadir otro</button>
    <button class="btn ghost" onclick="go('metodo')">🧭 Ver el método</button></div>
  <div class="card small muted">Preguntas originales elaboradas a partir del temario oficial de la DGT (Teórica abreviada, lectura fácil, dic. 2023) y actualizadas con la reforma del Reglamento de Circulación de octubre de 2026 y la baliza V-16. Señales: imágenes del manual oficial de la DGT. Esta app no es oficial de la DGT.<br>${DB.total} preguntas · ${DB.senales.length} señales</div>`;
};

VIEWS.perfiles = () => {
  header('Perfiles', true);
  $('#app').innerHTML = `<div class="card list">${profiles.list.map(p=>`<div class="item" onclick="profiles.active='${p.id}';store.set('cb_profiles',profiles);loadProfile();hist.length=0;go('home',{},false)"><div class="num">${esc(p.name[0]||'?')}</div><div class="grow t">${esc(p.name)} ${p.id===profiles.active?'<span class="pill">activo</span>':''}</div></div>`).join('')}</div>
  <button class="btn sec" onclick="P=null;profiles.active=null;go('onboarding',{},false)">➕ Añadir perfil en este móvil</button>`;
};

/* ---------- Sesiones de preguntas ---------- */
function startSession(ids, title, mode='practice', extra={}){
  ids = ids.filter(id => getQ(id));
  if (!ids.length) { toast('No hay preguntas para esto ahora mismo'); return; }
  const r = extra.seed ? rngFrom(extra.seed+1) : Math.random;
  const qs = ids.map(id => { const q = getQ(id, r); const locked = q.o.some(o => /anterior|ambas|todas las|ninguna de/i.test(o));
    return { ...q, ord: locked || q.gen && false ? [0,1,2] : shuffle([0,1,2], r) }; });
  const s = { mode, title, qs, i:0, ans:Array(qs.length).fill(null), start:Date.now(), done:false, ...extra };
  if (mode==='exam') s.limit = s.start + EXAM_MIN*60e3;
  go('quiz', { s, tab: extra.tab || 'home' });
}
function startTema(n,k){ const ids = DB.byTema[n]; const s = k>=ids.length ? shuffle(ids) : pickWeighted(ids,k); P.days[hoy()] ||= {n:0,ok:0,sen:0,tema:0}; startSession(s, `Tema ${n}`, 'practice', { tema:n, tab:'temas' }); }
function startRepaso(){ const d = dueIds(); if (!d.length) { toast('No tienes repasos pendientes hoy 👌'); return; } startSession(d.slice(0,25), 'Repaso espaciado'); }
function startFallos(){ startList(wrongIds(), 'Mis fallos'); }
function startList(ids,t){ startSession(shuffle(ids).slice(0,30), t); }
function startRapido(){ startSession(pickWeighted(Object.keys(DB.q),10), 'Test rápido'); }
function startSenales(f){ const pool = DB.senales.filter(s=>!f||f==='Todas'||s.tipo===f).map(s=>'sen-'+s.code); startSession(pickWeighted(pool,15), 'Test de señales','practice',{tab:'senales'}); }
function startSim(code){ const seed = code ? hashStr(code) : 0; startSession(buildSim(seed), code?`Reto ${code}`:'Simulacro DGT', 'exam', { seed, code, tab:'examen' }); }

let timerInt = null;
VIEWS.quiz = () => {
  const s = view.s; clearInterval(timerInt);
  if (s.done) return renderResults(s);
  const q = s.qs[s.i], a = s.ans[s.i], exam = s.mode==='exam';
  const answered = !exam && a!=null;
  header(esc(s.title), true, exam?`<span class="timer" id="tm"></span>`:'');
  const L = 'ABC';
  const optHtml = q.ord.map((oi, k) => {
    const txt = q.o[oi]; const isImg = /^img\//.test(txt);
    let cls = ''; if (exam && a===oi) cls='sel';
    if (answered){ if (oi===q.c) cls='ok'; else if (a===oi) cls='ko'; }
    return `<button class="opt ${cls}" onclick="answer(${oi})" ${answered?'disabled':''}><span class="l">${L[k]}</span><span>${isImg?`<img src="${txt}" alt="opción ${L[k]}">`:esc(txt)}</span></button>`;
  }).join('');
  const temaName = q.tema==='S' ? 'Señales' : `Tema ${q.tema}`;
  $('#app').innerHTML = `<div class="qhead"><span>Pregunta ${s.i+1} de ${s.qs.length}</span><span>${temaName}${q.d===3?' · <span class="pill warn">difícil</span>':''}</span></div>
  ${exam?`<div class="dots">${s.qs.map((_,k)=>`<span class="${s.ans[k]!=null?'a':''} ${k===s.i?'cur':''}" onclick="view.s.i=${k};render()">${k+1}</span>`).join('')}</div>`:bar(s.i/s.qs.length)}
  <div class="card"><div class="qtext">${q.gen?q.p:esc(q.p)}</div>${q.img?`<img class="qimg" src="${q.img}" alt="señal">`:''}
  ${optHtml}
  ${answered?`<div class="expl ${a===q.c?'ok':'ko'}"><b>${a===q.c?'✅ ¡Correcto!':'❌ Incorrecto'}</b><br>${esc(q.e||'')}${q.nota?`<br><span class="small"><b>🆕 ${esc(q.nota)}</b></span>`:''}${q.pag?`<br><span class="small muted">Temario, pág. ${q.pag}</span>`:''}</div>`:''}
  <div class="row" style="justify-content:space-between;margin-top:8px"><button class="speak" onclick="speakQ()">🔊 Leer</button>${!q.gen && !exam?`<span class="small muted">Dificultad ${'●'.repeat(q.d||1)}${'○'.repeat(3-(q.d||1))}</span>`:''}</div></div>
  ${exam ? `<div class="grid2"><button class="btn ghost" ${s.i===0?'disabled':''} onclick="view.s.i--;render()">‹ Anterior</button>${s.i<s.qs.length-1?`<button class="btn" onclick="view.s.i++;render()">Siguiente ›</button>`:`<button class="btn ok" onclick="finishExam()">Corregir</button>`}</div>
     <button class="btn ghost" onclick="finishExam()">Terminar y corregir (${s.ans.filter(x=>x!=null).length}/${s.qs.length} respondidas)</button>`
   : answered ? `<button class="btn" onclick="nextQ()">${s.i<s.qs.length-1?'Siguiente ›':'Ver resultado'}</button>` : ''}`;
  if (exam){ const tick = () => { const left = Math.max(0, s.limit - Date.now()); const el = $('#tm'); if (el){ el.textContent = `⏱ ${Math.floor(left/60e3)}:${String(Math.floor(left/1e3)%60).padStart(2,'0')}`; el.classList.toggle('low', left<5*60e3); } if (!left){ clearInterval(timerInt); toast('¡Tiempo!'); finishExam(true); } }; tick(); timerInt = setInterval(tick, 1000); }
};
function answer(oi){
  const s = view.s, q = s.qs[s.i];
  if (s.mode==='exam'){ s.ans[s.i] = oi; if (s.i < s.qs.length-1) setTimeout(()=>{ s.i++; render(); }, 180); else render(); return; }
  if (s.ans[s.i]!=null) return;
  s.ans[s.i] = oi; grade(q.id, oi===q.c);
  if (s.tema) { const d = P.days[hoy()]; d.tema = (d.tema||0)+1; save(); }
  render();
  if (navigator.vibrate) navigator.vibrate(oi===q.c ? 15 : [30,40,30]);
}
function nextQ(){ const s = view.s; if (s.i < s.qs.length-1){ s.i++; render(); window.scrollTo(0,0); } else { s.done = true; render(); } }
function finishExam(force){
  const s = view.s; const blank = s.ans.filter(x=>x==null).length;
  if (!force && blank && !confirm(`Te quedan ${blank} sin responder (cuentan como fallo). ¿Corregir ya?`)) return;
  clearInterval(timerInt);
  s.qs.forEach((q,k)=> grade(q.id, s.ans[k]===q.c));
  const fallos = s.qs.filter((q,k)=>s.ans[k]!==q.c).length;
  P.sims.push({ date:new Date().toISOString(), fallos, secs:Math.round((Date.now()-s.start)/1e3), code:s.code||null }); save();
  s.done = true; s.i = 0; render();
}
function renderResults(s){
  header('Resultado', true); clearInterval(timerInt);
  const ok = s.qs.filter((q,k)=>s.ans[k]===q.c).length, fallos = s.qs.length - ok;
  const exam = s.mode==='exam', apto = fallos <= EXAM_MAX_FALLOS;
  const share = s.code ? `Reto Carnet B ${s.code}: he sacado ${fallos} fallos ${apto?'✅':'❌'}. ¿Te atreves? Abre la app → Examen → Reto con un amigo y mete el código ${s.code}` : '';
  $('#app').innerHTML = `<div class="card center">
    ${exam?`<div class="big-res" style="color:${apto?'var(--ok)':'var(--ko)'}">${apto?'APTO':'NO APTO'}</div><p><b>${fallos}</b> fallos de ${s.qs.length} ${fallos<=2?'· ¡con margen! 💪':fallos===3?'· justo en el límite':''}</p><p class="small muted">Tiempo: ${Math.floor((Date.now()-s.start)/60e3)} min</p>`
      :`<div class="big-res">${ok}/${s.qs.length}</div><p>${pct(ok/s.qs.length)} de aciertos ${ok/s.qs.length>=.85?'🎉':''}</p>`}
    ${s.code?`<button class="btn" onclick="shareTxt(${JSON.stringify(share).replace(/"/g,'&quot;')})">📤 Enviar resultado a tu amigo</button>`:''}
    ${fallos?`<button class="btn ${s.code?'sec':''}" onclick="startList(${JSON.stringify(s.qs.filter((q,k)=>s.ans[k]!==q.c).map(q=>q.id)).replace(/"/g,'&quot;')},'Repetir fallos')">🎯 Repetir los ${fallos} fallos</button>`:''}
    <button class="btn ghost" onclick="hist.length=0;go('home',{},false)">Volver al inicio</button></div>
  ${exam?`<div class="card"><h2>Revisión</h2>${s.qs.map((q,k)=>{ const a=s.ans[k]; const good=a===q.c; const t = o=>/^img\//.test(o)?`<img src="${o}" style="height:40px;vertical-align:middle;background:#fff;border-radius:4px">`:esc(o);
    return `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="small"><b>${k+1}.</b> ${good?'✅':'❌'} ${q.gen?q.p:esc(q.p)}</div>${q.img?`<img src="${q.img}" style="height:50px;background:#fff;border-radius:6px;margin:4px 0">`:''}
    ${good?'':`<div class="small" style="color:var(--ko)">Tu respuesta: ${a==null?'(en blanco)':t(q.o[a])}</div>`}<div class="small" style="color:var(--ok)">Correcta: ${t(q.o[q.c])}</div>${good?'':`<div class="small muted">${esc(q.e||'')}</div>`}</div>`; }).join('')}</div>`:''}`;
}
function shareTxt(t){ if (navigator.share) navigator.share({ text:t, url:location.href.split('#')[0] }).catch(()=>{}); else window.open('https://wa.me/?text='+encodeURIComponent(t+' '+location.href.split('#')[0])); }

/* ---------- Voz ---------- */
function speak(t){ if (!('speechSynthesis' in window)) return toast('Tu móvil no permite lectura en voz alta'); speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t.replace(/<[^>]+>/g,'')); u.lang='es-ES'; u.rate=1; speechSynthesis.speak(u); }
function speakQ(){ const s=view.s, q=s.qs[s.i]; const L='ABC'; speak(q.p + '. ' + q.ord.map((oi,k)=>/^img\//.test(q.o[oi])?'':`${L[k]}: ${q.o[oi]}`).join('. ')); }

/* ---------- Copia de seguridad ---------- */
function exportar(){ const b = new Blob([JSON.stringify({ v:1, profile:P })], { type:'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `carnet-b-${P.name}-${hoy()}.json`; a.click(); }
function importar(f){ if (!f) return; f.text().then(t => { const d = JSON.parse(t); if (!d.profile?.cards) throw 0; if (!confirm('Esto sustituye el progreso de este perfil por el de la copia. ¿Seguir?')) return; P = d.profile; save(); toast('Copia restaurada'); hist.length=0; go('home',{},false); }).catch(()=>toast('Archivo no válido')); }

/* ---------- Arranque ---------- */
window.addEventListener('popstate', () => {});
(async function init(){
  await loadData(); loadProfile();
  view = P ? { name:'home' } : { name:'onboarding' };
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
