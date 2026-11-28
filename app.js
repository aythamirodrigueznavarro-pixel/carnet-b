/* Carnet B · Teórico DGT — app de estudio (PWA, sin servidor).
   Método: 1) temario + test de cada tema; 2) exámenes completos a diario hasta 0 fallos;
   3) luz verde solo con todos los exámenes a 0 fallos y 3 simulacros sorpresa perfectos. */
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
const PESO = {8:1.6,10:1.7,11:1.5,12:1.6,3:1.3,18:1.1,19:1.2}; // peso en simulacros sorpresa
const BOX_DIAS = [0,1,3,7,14,30];
const EXAM_N = 30, EXAM_MIN = 30, EXAM_MAX_FALLOS = 3, EXAM_SEN = 4;
const SORPRESA_CERO = 3; // simulacros sorpresa seguidos a 0 fallos para la luz verde

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Fecha local (Canarias), no UTC: si no, la racha y el "hoy" se descuadran de noche.
const hoy = (d=new Date()) => new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const DAY = 864e5;

/* ---------- Datos ---------- */
const DB = { q:{}, byTema:{}, temaInfo:{}, senales:[], total:0, version:'0', loadErrors:0, examenes:[] };
const getJSON = f => fetch(f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });

async function loadData(){
  let files;
  try { const m = await getJSON('data/index.json'); files = m.files; DB.version = m.version; }
  catch(e){ files = TEMAS.map(t => `tema_${String(t.n).padStart(2,'0')}.json`); }
  TEMAS.forEach(t => DB.byTema[t.n] = []);
  const res = await Promise.allSettled(files.map(f => getJSON('data/'+f)));
  res.forEach((r,i) => {
    if (r.status !== 'fulfilled') { DB.loadErrors++; return; }
    const d = r.value, n = d.tema; if (!DB.byTema[n]) return;
    if (!/_[a-z]\.json$/.test(files[i])) DB.temaInfo[n] = d; // resumen y trampas vienen del archivo principal
    for (const q of d.preguntas || []) {
      if (!q || !Array.isArray(q.o) || q.o.length !== 3 || DB.q[q.id]) continue;
      q.tema = n; DB.q[q.id] = q; DB.byTema[n].push(q.id);
    }
  });
  try { DB.senales = await getJSON('data/senales.json'); } catch(e){ DB.senales = []; DB.loadErrors++; }
  DB.total = Object.keys(DB.q).length;
  buildNumbered();
}

/* ---------- Azar con semilla ---------- */
function rngFrom(seed){ let a = seed>>>0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a>>>15, 1 | a); t = t + Math.imul(t ^ t>>>7, 61 | t) ^ t; return ((t ^ t>>>14)>>>0)/4294967296; }; }
const hashStr = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h,16777619); } return h>>>0; };
const shuffle = (a, r=Math.random) => { a=[...a]; for (let i=a.length-1;i>0;i--){ const j=Math.floor(r()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; };

/* ---------- Exámenes numerados (fijos, como los libros de test) ----------
   Cada pregunta del banco sale al menos en un examen; cada examen mezcla todos los temas
   en proporción y lleva 4 preguntas de señales. */
function buildNumbered(){
  const items = [];
  for (const t of TEMAS) {
    const ids = shuffle([...DB.byTema[t.n]].sort(), rngFrom(hashStr('num-'+t.n)));
    ids.forEach((id,k) => items.push({ id, key:(k+0.5)/ids.length + (hashStr(id)%997)/1e7 }));
  }
  items.sort((a,b) => a.key - b.key);
  const per = EXAM_N - (DB.senales.length ? EXAM_SEN : 0);
  const N = items.length ? Math.ceil(items.length/per) : 0;
  const sen = shuffle(DB.senales.map(s=>'sen-'+s.code).sort(), rngFrom(hashStr('num-sen')));
  DB.examenes = [];
  for (let i=0; i<N; i++) {
    const bank = items.slice(i*per, (i+1)*per).map(x=>x.id);
    for (let j=0; bank.length<per && j<items.length; j++) if (!bank.includes(items[j].id)) bank.push(items[j].id);
    const s4 = sen.length ? Array.from({length:EXAM_SEN}, (_,k) => sen[(i*EXAM_SEN+k) % sen.length]) : [];
    DB.examenes.push(shuffle([...bank, ...s4], rngFrom(hashStr('ex-'+(i+1)))));
  }
}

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
  set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){ if (!store.warned) { store.warned = true; setTimeout(()=>toast('No se puede guardar el progreso (¿navegación privada?)'), 0); } } }
};
let profiles = store.get('cb_profiles', { active:null, list:[] });
let P = null; // progreso del perfil activo
function fixProfile(p){
  ['cards','days','read','temaTests','numEx','badges'].forEach(k => { if (!p[k] || typeof p[k] !== 'object' || Array.isArray(p[k])) p[k] = {}; });
  if (!Array.isArray(p.sims)) p.sims = [];
  if (!Array.isArray(p.dudas)) p.dudas = [];
  p.dgtOk = !!p.dgtOk;
  if (![5,10,15,20].includes(p.goalEx)) p.goalEx = 10;
  if (p.examDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.examDate)) p.examDate = null;
  p.name = String(p.name || 'Yo').slice(0,30);
  return p;
}
function loadProfile(){ P = profiles.active ? store.get('cb_p_'+profiles.active, null) : null; if (P) fixProfile(P); }
function save(){ if (profiles.active) store.set('cb_p_'+profiles.active, P); }
function newProfile(name, examDate){
  const id = Date.now().toString(36);
  profiles.list.push({ id, name }); profiles.active = id; store.set('cb_profiles', profiles);
  P = fixProfile({ name, examDate: examDate || null, created: hoy() }); save();
}
const dayRec = () => P.days[hoy()] ||= { n:0, ok:0, sen:0, tema:0, ex:0, ex0:0 };

function grade(id, ok){
  const now = Date.now(); const c = P.cards[id] || { n:0, ok:0, box:0, due:0, last:null, wrong:0 };
  // Solo sube de caja si tocaba repasarla: repetir el mismo test 3 veces el mismo día no la da por dominada.
  const tocaba = c.box === 0 || c.due <= now;
  c.n++;
  if (ok) { c.ok++; if (tocaba) { c.box = Math.min(5, c.box + 1); c.due = now + BOX_DIAS[c.box]*DAY - 3600e3; } }
  else { c.wrong++; c.box = 1; c.due = now + 12*3600e3; } // vuelve en el repaso de mañana (y ya está en "Mis fallos")
  c.last = ok ? 1 : 0; c.t = now; P.cards[id] = c;
  const d = dayRec(); d.n++; if (ok) d.ok++; if (id.startsWith('sen-')) d.sen++;
  save();
}

/* ---------- Métricas ---------- */
function temaStats(n){
  const ids = n === 'S' ? DB.senales.map(s=>'sen-'+s.code) : DB.byTema[n] || [];
  let seen=0, mast=0, wrongNow=0;
  for (const id of ids){ const c = P.cards[id]; if (!c) continue; seen++; if (c.box>=3) mast++; if (c.last===0) wrongNow++; }
  const total = ids.length;
  const acc = seen ? (seen - wrongNow)/seen : 0; // aciertos en el último intento de cada pregunta
  return { total, seen, mast, acc, wrongNow, pctSeen: total ? seen/total : 0, pctMast: total ? mast/total : 0,
    trabajado: total>0 && seen/total >= .8 && acc >= .85 };
}
const dueIds = () => Object.entries(P.cards).filter(([id,c]) => c.due <= Date.now() && (DB.q[id] || id.startsWith('sen-'))).sort((a,b)=>a[1].box-b[1].box).map(([id])=>id);
const wrongIds = () => Object.entries(P.cards).filter(([id,c]) => c.last===0 && (DB.q[id] || id.startsWith('sen-'))).sort((a,b)=>b[1].wrong-a[1].wrong).map(([id])=>id);
function streak(){ const act = d => (P.days[hoy(d)]?.n||0) >= 20; let s=0; let d=new Date(); if (!act(d)) d = new Date(d - DAY); while (act(d)){ s++; d = new Date(d - DAY); } return s; }
function temasTrabajados(){ return TEMAS.filter(t => DB.byTema[t.n]?.length && temaStats(t.n).trabajado).length; }
function temasConPreguntas(){ return TEMAS.filter(t => DB.byTema[t.n]?.length).length; }
function daysLeft(){ if (!P.examDate) return null; const d = Math.round((new Date(P.examDate+'T12:00') - new Date(hoy()+'T12:00'))/DAY); return d >= 0 ? d : null; }

// El semáforo: PROHIBIDO EXAMINARSE hasta cumplir las tres condiciones.
function semaforo(){
  const tc = temasConPreguntas(), tt = temasTrabajados();
  const N = DB.examenes.length;
  let zero = 0, tried = 0, near = 0;
  for (let i=1; i<=N; i++){ const e = P.numEx[i]; if (!e) continue; tried++; if (e.best===0) zero++; else if (e.best<=3) near++; }
  let rz = 0; for (let i=P.sims.length-1; i>=0; i--){ const s = P.sims[i]; if (s.num) continue; if (s.fallos===0) rz++; else break; }
  const dgt = !!P.dgtOk; // simulador oficial de la DGT con 0 fallos (lo marca el alumno)
  const ok = tc>0 && tt===tc && N>0 && zero===N && rz>=SORPRESA_CERO && dgt;
  const pct = Math.round(100*(.2*(tc?tt/tc:0) + .5*(N?(zero + near*.5 + (tried-zero-near)*.15)/N:0) + .2*Math.min(rz,SORPRESA_CERO)/SORPRESA_CERO + .1*dgt));
  return { ok, tt, tc, zero, tried, near, N, rz, dgt, pct: ok ? 100 : Math.min(99, pct) };
}
function nextExamNum(){
  const N = DB.examenes.length; if (!N) return 0;
  for (let i=1;i<=N;i++) if (!P.numEx[i]) return i;                 // primero, los que no has hecho
  let best = 0, worst = -1;                                          // después, el peor que no esté a 0
  for (let i=1;i<=N;i++){ const e = P.numEx[i]; if (e.best>0 && (e.last ?? e.best) > worst){ worst = e.last ?? e.best; best = i; } }
  return best || 0;
}

/* ---------- Logros ---------- */
const BADGES = [
  ['primer','🚀','Primer examen hecho', S => P.sims.length >= 1],
  ['cero1','🎯','Primer examen con 0 fallos', S => P.sims.some(x=>x.fallos===0)],
  ['dia5','💪','5 exámenes en un día', S => Object.values(P.days).some(d=>(d.ex||0)>=5)],
  ['dia10','🦾','10 exámenes en un día', S => Object.values(P.days).some(d=>(d.ex||0)>=10)],
  ['racha3','🔥','3 días seguidos estudiando', S => streak()>=3],
  ['racha7','🌋','7 días seguidos estudiando', S => streak()>=7],
  ['cero10','💎','10 exámenes en verde', S => S.zero>=10],
  ['mitad','🟡','La mitad de los exámenes en verde', S => S.N && S.zero>=S.N/2],
  ['todos','🟢','Todos los exámenes en verde', S => S.N && S.zero===S.N],
  ['temas','📖','Todos los temas superados', S => S.tc && S.tt===S.tc],
  ['senales','🚸','85 % de las señales dominadas', S => temaStats('S').pctMast>=.85],
  ['preg1000','🧠','1.000 preguntas respondidas', S => Object.values(P.cards).reduce((a,c)=>a+c.n,0)>=1000],
  ['listo','🏁','LUZ VERDE: preparado para el examen', S => S.ok],
];
function checkBadges(){
  const S = semaforo(), nuevos = [];
  for (const [id,ic,t,f] of BADGES) if (!P.badges[id] && f(S)) { P.badges[id] = hoy(); nuevos.push(`${ic} ${t}`); }
  if (nuevos.length) save();
  return nuevos;
}

/* ---------- Selección de preguntas ---------- */
function pickWeighted(ids, k, r=Math.random){
  const now = Date.now();
  const w = ids.map(id => { const c = P.cards[id]; let s = !c ? 3 : c.last===0 ? 4 : c.due<=now ? 2.2 : c.box>=4 ? .3 : .8; return { id, s: s*(0.5 + r()) }; });
  return w.sort((a,b)=>b.s-a.s).slice(0,k).map(x=>x.id);
}
// Simulacro sorpresa: muestra al azar de todo el banco, como el examen real.
function buildSim(seed){
  const r = seed ? rngFrom(seed) : Math.random;
  const temas = TEMAS.filter(t => DB.byTema[t.n]?.length);
  const nSen = DB.senales.length ? EXAM_SEN : 0, nBank = EXAM_N - nSen;
  const weights = temas.map(t => Math.sqrt(DB.byTema[t.n].length) * (PESO[t.n]||1));
  const W = weights.reduce((a,b)=>a+b,0);
  let quota = temas.map((t,i)=>Math.floor(nBank*weights[i]/W));
  let rest = nBank - quota.reduce((a,b)=>a+b,0);
  const order = shuffle(temas.map((t,i)=>i), r); for (let i=0; rest>0; i=(i+1)%order.length){ quota[order[i]]++; rest--; }
  let ids = [];
  temas.forEach((t,i) => { ids.push(...shuffle(DB.byTema[t.n], r).slice(0,quota[i])); });
  const sen = shuffle(DB.senales, r).slice(0,nSen).map(s=>'sen-'+s.code);
  return shuffle([...ids, ...sen], r);
}

/* ---------- Navegación ---------- */
let view = { name:'home' }; const hist = [];
let timerInt = null;
function go(name, args={}, push=true){
  if (push && view.name !== name) { hist.push(view); try { history.pushState({ cb:1 }, ''); } catch(e){} }
  view = { name, ...args }; render(); window.scrollTo(0,0);
}
// El botón ‹ usa el historial del navegador, así el Atrás de Android y el gesto de iOS hacen lo mismo.
function back(){ if (hist.length) history.back(); else doBack(); }
function doBack(){ clearInterval(timerInt); const v = hist.pop() || { name:'home' }; view = v; render(); }
window.addEventListener('popstate', () => doBack());
function goHome(){ hist.length = 0; go('home', {}, false); }
const TABS = [['home','🏠','Hoy'],['temas','📚','Temas'],['examen','📝','Exámenes'],['senales','🚸','Señales'],['progreso','📈','Progreso']];
function renderTabs(){
  const root = TABS.map(t=>t[0]);
  const active = root.includes(view.name) ? view.name : (view.tab || '');
  const hide = !P || view.name==='onboarding' || (view.name==='quiz' && view.s.mode==='exam' && !view.s.done);
  $('#tabs').innerHTML = hide ? '' :
    TABS.map(([k,i,l]) => `<button class="${active===k?'on':''}" onclick="hist.length=0;go('${k}',{},false)"><span class="i">${i}</span>${l}</button>`).join('');
}
function header(title, showBack, extra=''){
  $('#top').innerHTML = `${showBack?'<button class="back" aria-label="Atrás" onclick="back()">‹</button>':''}<h1>${title}</h1>${extra}`;
}
function toast(msg, ms=2400){ const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(),ms); }

function render(){
  if (window.__reloadPending && view.name === 'home') { location.reload(); return; }
  clearInterval(timerInt);
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (!P && view.name !== 'onboarding' && view.name !== 'perfiles') view = { name:'onboarding' };
  (VIEWS[view.name] || VIEWS.home)();
  renderTabs();
}

const pct = x => Math.round(x*100)+'%';
const bar = (x, cls='') => `<div class="bar ${cls}"><i style="width:${Math.round(Math.max(0,Math.min(1,x))*100)}%"></i></div>`;
const MOTIVA = [
  'El examen no se aprueba el día del examen: se aprueba hoy, test a test.',
  'Cada fallo que corriges hoy es un fallo que no tendrás en la DGT.',
  '0 fallos no es suerte: es repetición. Y repetir se te da bien.',
  'Esta vez es distinto: no te presentas hasta que la app te dé luz verde.',
  'Un examen más que ayer. Eso es todo lo que hace falta.',
  'Los que aprueban no son más listos: han hecho más exámenes.',
  'Si te sale mal, mejor aquí que en la DGT. Repítelo y sigue.',
  'Cuando llegues al examen ya habrás visto todas las trampas.',
];
const motiva = () => MOTIVA[(hashStr(hoy()+P.name) + (P.sims.length)) % MOTIVA.length];

/* ---------- Vistas ---------- */
const VIEWS = {};

VIEWS.onboarding = () => {
  header('Carnet B · Teórico', false);
  $('#app').innerHTML = `
  <div class="card center"><div style="font-size:56px">🚗</div><h2>Esta vez, sí</h2>
  <p class="muted">${DB.total} preguntas tipo DGT, ${DB.examenes.length} exámenes completos, ${DB.senales.length} señales con imagen. La app te dirá cuándo estás preparado: hasta entonces, <b>prohibido examinarse</b>.</p></div>
  <div class="card"><label for="nm">¿Cómo te llamas?</label><input id="nm" placeholder="Tu nombre" autocomplete="given-name" maxlength="30">
  <label for="ed">Fecha del próximo examen teórico (si ya la tienes)</label><input id="ed" type="date" min="${hoy()}">
  <button class="btn" onclick="(()=>{const n=$('#nm').value.trim(); if(!n){toast('Escribe tu nombre');return;} newProfile(n,$('#ed').value); hist.length=0; go('metodo',{first:true},false);})()">Empezar</button>
  ${profiles.list.length?`<button class="btn ghost" onclick="go('perfiles')">Usar un perfil existente</button>`:''}</div>`;
};

function semaforoCard(S){
  if (S.ok) return `<div class="card sema ok"><div class="sema-t">✅ ¿ESTÁS PREPARADO PARA EL EXAMEN?</div>
    <p>Has sacado <b>0 fallos en los ${S.N} exámenes</b> y en <b>${SORPRESA_CERO} simulacros sorpresa seguidos</b>. Ya puedes pedir fecha.</p>
    <p class="small">Hasta el día del examen: un simulacro sorpresa al día para no perder el ritmo.</p>
    <button class="btn ok" onclick="shareTxt(statusText())">📤 Decírselo a mi familia</button></div>`;
  const row = (y, t, x) => `<div class="check"><span class="b ${y?'y':''}">${y?'✓':''}</span><div class="grow"><span>${t}</span>${y?'':bar(x)}</div></div>`;
  return `<div class="card sema ko"><div class="sema-t">⛔ PROHIBIDO EXAMINARSE</div>
    <p class="small" style="margin:4px 0 10px">No pidas fecha hasta tener las cuatro cosas en verde:</p>
    ${row(S.tt===S.tc, `Temas superados: <b>${S.tt}/${S.tc}</b>`, S.tc?S.tt/S.tc:0)}
    ${row(S.zero===S.N, `Exámenes con 0 fallos: <b>${S.zero}/${S.N}</b>`, S.N?S.zero/S.N:0)}
    ${row(S.rz>=SORPRESA_CERO, `Simulacros sorpresa seguidos con 0 fallos: <b>${Math.min(S.rz,SORPRESA_CERO)}/${SORPRESA_CERO}</b>`, Math.min(S.rz,SORPRESA_CERO)/SORPRESA_CERO)}
    <div class="check"><span class="b ${S.dgt?'y':''}">${S.dgt?'✓':''}</span><div class="grow"><span>Simulador oficial de la DGT con 0 fallos</span>
      <span class="small"><a href="${LINKS.dgt}" target="_blank" rel="noopener">Hacerlo ↗</a> · <a href="#" onclick="toggleDgt();return false">${S.dgt?'Desmarcar':'Ya lo he hecho con 0 fallos'}</a></span></div></div>
  </div>`;
}

VIEWS.home = () => {
  header(`Hola, ${esc(P.name)} 👋`, false, `<button class="back" aria-label="Ajustes" onclick="go('ajustes')">⚙︎</button>`);
  const S = semaforo(), d = P.days[hoy()] || {}, dl = daysLeft(), goal = P.goalEx;
  const exHoy = d.ex || 0, fase = S.tt < S.tc ? 1 : 2;
  const next = ORDEN.find(n => DB.byTema[n]?.length && !temaStats(n).trabajado);
  const due = dueIds().length, wr = wrongIds().length, pend = pendingExam(), nx = nextExamNum();
  const tasks = [];
  if (pend) { const left = Math.max(0, Math.round((pend.limit - Date.now())/60e3)); tasks.push({ ic:'⏸️', t:`Tienes un examen a medias`, s:`${esc(pend.title)} · ${pend.ans.filter(x=>x!=null).length}/${pend.qs.length} respondidas · ${left} min`, a:'resumeExam()' }); }
  if (fase === 1 && next) tasks.push({ ic:'📖', t:`Tema ${next}: ${TEMAS.find(t=>t.n===next).t}`, s:'Chuleta + test del tema hasta superar el 85 %', done:(d.tema||0)>0, a:`go('tema',{n:${next}})` });
  if (S.N && (fase === 2 || S.tt >= Math.ceil(S.tc/2))) {
    if (nx) tasks.push({ ic:'📝', t:`Exámenes de hoy: ${exHoy}/${goal}`, s:`Siguiente: Examen ${nx}${P.numEx[nx]?` (último: ${P.numEx[nx].last} fallos)`:''}`, done:exHoy>=goal, a:`startExamen(${nx})` });
    else tasks.push({ ic:'🎲', t:`Simulacros sorpresa: ${Math.min(S.rz,SORPRESA_CERO)}/${SORPRESA_CERO} seguidos a 0`, s:'Todos los exámenes en verde: ahora, sorpresa sin fallos', done:S.rz>=SORPRESA_CERO, a:'startSim()' });
  }
  if (S.N && S.zero >= S.N/2 && !S.dgt) tasks.push({ ic:'🏛️', t:'Simulador oficial de la DGT', s:'Hazlo y, cuando saques 0 fallos, márcalo en el semáforo', a:`window.open('${LINKS.dgt}','_blank')` });
  if (wr) tasks.push({ ic:'🎯', t:`Repite tus fallos (${wr})`, s:'Lo que fallaste en exámenes y tests. Hasta dejarlo a cero.', a:'startFallos()' });
  if (due) tasks.push({ ic:'🔁', t:`Repaso espaciado (${due})`, s:'Para no olvidar lo que ya sabías', a:'startRepaso()' });
  const sen = temaStats('S'); if (sen.pctMast < .85) tasks.push({ ic:'🚸', t:'15 señales', s:`${pct(sen.pctMast)} de las señales dominadas`, done:(d.sen||0)>=15, a:'startSenales()' });
  $('#app').innerHTML = `${semaforoCard(S)}
  <div class="card"><div class="row">
    <div class="ring" style="--p:${S.pct};--c:${S.ok?'var(--ok)':S.pct>=60?'var(--warn)':'var(--ko)'}"><div><b>${S.pct}%</b><span class="small muted">preparado</span></div></div>
    <div style="flex:1">
      <p class="small" style="margin:0 0 6px">📝 Hoy: <b>${exHoy}/${goal}</b> exámenes${d.ex0?` · <b>${d.ex0}</b> con 0 fallos`:''}</p>${bar(exHoy/goal, exHoy>=goal?'ok':'')}
      <p class="small muted" style="margin:8px 0 0">🔥 Racha: <b>${streak()}</b> días${dl!=null?` · ⏳ Examen en <b>${dl}</b> días`:''}</p>
    </div></div>
    <p class="small motiva">${esc(motiva())}</p>
  </div>
  <div class="card"><h2>Tu plan de hoy</h2>
    ${tasks.map(t=>`<div class="task ${t.done?'done':''}" onclick="${t.a}"><span class="ic">${t.done?'✅':t.ic}</span><div class="grow"><b>${t.t}</b><div class="small muted">${t.s}</div></div><span class="muted">›</span></div>`).join('')}
  </div>
  <div class="grid2">
    <button class="tile" onclick="go('examen')"><span class="big">📝</span><b>Exámenes</b><span class="small muted">${S.zero}/${S.N} en verde</span></button>
    <button class="tile" onclick="go('reto')"><span class="big">🤝</span><b>Reto con amigo</b><span class="small muted">Mismo examen, a ver quién gana</span></button>
    <button class="tile" onclick="startDificiles()"><span class="big">🧨</span><b>Preguntas trampa</b><span class="small muted">Las difíciles, mezcladas</span></button>
    <button class="tile" onclick="go('numeros')"><span class="big">🔢</span><b>Números clave</b><span class="small muted">Todos los datos en una hoja</span></button>
  </div>
  <button class="btn ghost" onclick="go('metodo')">🧭 El método para aprobar a la primera</button>
  ${DB.loadErrors?`<div class="card small" style="border:2px solid var(--ko)">⚠️ No se han podido cargar todas las preguntas. Conéctate a internet y <a href="#" onclick="location.reload();return false">recarga la app</a>.</div>`:''}`;
  dailyMessage(S);
};

// Mensaje del día al abrir la app: prohibido examinarse… o ¿estás preparado?
function dailyMessage(S){
  if (P.lastMsg === hoy()) return;
  P.lastMsg = hoy(); save();
  const left = Math.max(0, P.goalEx - (P.days[hoy()]?.ex||0));
  const body = S.ok
    ? `<div class="sema-t" style="color:var(--ok)">✅ ¿Estás preparado para el examen?</div><p>Has demostrado que puedes hacerlo con <b>0 fallos</b>. Pide fecha y, hasta entonces, un simulacro sorpresa al día.</p>
       <button class="btn ok" onclick="closeModal();shareTxt(statusText())">📤 Decírselo a mi familia</button>`
    : `<div class="sema-t" style="color:var(--ko)">⛔ Hoy todavía NO puedes examinarte</div>
       <p>${S.tt<S.tc?`Te quedan <b>${S.tc-S.tt} temas</b> por superar y`:'Te quedan'} <b>${S.N-S.zero} exámenes</b> por sacar con 0 fallos.</p>
       <p>🎯 Tu misión de hoy: <b>${left} exámenes</b>.</p><p class="small muted">${esc(motiva())}</p>
       <button class="btn" onclick="closeModal()">¡A por ello!</button>`;
  const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="card">${body}</div>`;
  m.onclick = e => { if (e.target === m) closeModal(); };
  document.body.appendChild(m);
}
function toggleDgt(){
  if (!P.dgtOk && !confirm('¿Has hecho los cuestionarios del simulador oficial de la DGT y has sacado 0 fallos en todos? Sé sincero: es para ti.')) return;
  P.dgtOk = !P.dgtOk; save(); const nb = checkBadges(); render(); if (nb.length) toast('🏅 '+nb.join(' · '), 3500);
}
function addDuda(){ const el = $('#duda'); const t = el.value.trim(); if (!t) return; P.dudas.unshift({ t: t.slice(0,500), d: hoy(), ok:false }); save(); render(); }
function closeModal(){ document.querySelectorAll('.modal').forEach(x=>x.remove()); }
function statusText(){
  const S = semaforo(), d = P.days[hoy()] || {};
  return S.ok
    ? `🏁 Carnet B · ${P.name}: ¡ESTOY PREPARADO! 0 fallos en los ${S.N} exámenes y en ${SORPRESA_CERO} simulacros sorpresa seguidos. Ya puedo pedir fecha para el teórico.`
    : `📝 Carnet B · ${P.name}: ${S.zero}/${S.N} exámenes con 0 fallos · ${S.tt}/${S.tc} temas superados · hoy ${d.ex||0} exámenes · racha ${streak()} días. Semáforo: ⛔ todavía prohibido examinarse (preparado al ${S.pct} %).`;
}

// Hoja con todos los datos numéricos de las chuletas (velocidades, tasas, distancias, edades, puntos…).
VIEWS.numeros = () => {
  header('Números clave', true);
  const q = (view.q || '').toLowerCase();
  const blocks = ORDEN.map(n => { const t = TEMAS.find(x=>x.n===n); const r = (DB.temaInfo[n]?.resumen || []).filter(x => /\d/.test(x) && (!q || x.toLowerCase().includes(q)));
    return r.length ? `<div class="card"><h2>${t.t}</h2><ul class="chuleta">${r.map(x=>`<li>${esc(x).replace(/(\d[\d.,]*\s?(?:km\/h|kilómetros por hora|metros|m\b|mg\/l|g\/l|años|puntos|%|horas|días|meses|kg|kilos|cm|mm|segundos|€|euros)?)/g,'<b>$1</b>')}</li>`).join('')}</ul></div>` : ''; }).join('');
  $('#app').innerHTML = `<p class="small muted">Velocidades, tasas, distancias, edades, plazos y puntos: lo que más se falla. Repásalo antes de cada tanda de exámenes.</p>
  <input id="nq" placeholder="Buscar: alcohol, 120, niños…" value="${esc(view.q||'')}" oninput="clearTimeout(window.__nq);window.__nq=setTimeout(()=>{view.q=this.value;render();const e=document.getElementById('nq');e.focus();e.setSelectionRange(e.value.length,e.value.length)},300)">
  ${blocks || '<p class="muted center">Nada con esa búsqueda.</p>'}`;
};

VIEWS.temas = () => {
  header('Temas', false);
  $('#app').innerHTML = `<p class="small muted">Paso 1 del método: supera el test de cada tema (85 % de aciertos con el 80 % de sus preguntas vistas). Están ordenados por lo que más cae.</p>
  <div class="card list">${ORDEN.map(n => { const t = TEMAS.find(x=>x.n===n); const st = temaStats(n); const has = st.total>0;
    return `<div class="item" onclick="${has?`go('tema',{n:${n}})`:`toast('Tema en preparación')`}"><div class="num ${st.trabajado?'done':''}">${st.trabajado?'✓':n}</div>
    <div class="grow"><div class="t">${t.t}</div><div class="small muted">${has?`${st.total} preguntas · ${pct(st.pctSeen)} vistas · ${st.seen?pct(st.acc):'–'} aciertos`:'Próximamente'}</div>${has?bar(Math.min(st.pctSeen/.8,1)*Math.min(st.acc/.85,1), st.trabajado?'ok':''):''}</div><span class="muted">›</span></div>`; }).join('')}</div>`;
};

VIEWS.tema = () => {
  const n = view.n, t = TEMAS.find(x=>x.n===n), st = temaStats(n);
  header(`Tema ${n}`, true); view.tab='temas';
  $('#app').innerHTML = `<div class="card"><h2>${t.t}</h2>
    <div class="grid2 small" style="margin:10px 0"><div>Vistas<br><b>${st.seen}/${st.total}</b></div><div>Aciertos<br><b>${st.seen?pct(st.acc):'–'}</b></div><div>Dominadas<br><b>${st.mast}</b></div><div>Falladas ahora<br><b>${st.wrongNow}</b></div></div>
    ${bar(Math.min(st.pctSeen/.8,1)*Math.min(st.acc/.85,1), st.trabajado?'ok':'')}
    ${st.trabajado?'<p class="pill ok" style="margin-top:10px">Tema superado ✓</p>':''}
    <button class="btn ${P.read[n]?'sec':''}" onclick="go('chuleta',{n:${n}})">📄 ${P.read[n]?'Repasar':'Leer'} la chuleta del tema</button>
    <button class="btn ${P.read[n]?'':'sec'}" onclick="startTema(${n},20)">✏️ Test del tema (20 preguntas)</button>
    <button class="btn ghost" onclick="startTema(${n},999)">Todas las preguntas del tema (${st.total})</button>
    ${st.wrongNow?`<button class="btn ghost" onclick="startList(wrongIds().filter(id=>DB.q[id]?.tema===${n}),'Fallos del tema ${n}')">Repetir mis fallos de este tema (${st.wrongNow})</button>`:''}
    ${n===8?`<button class="btn ghost" onclick="go('senales')">🚸 Ir al módulo de señales con imágenes</button>`:''}
  </div>`;
};

VIEWS.chuleta = () => {
  const n = view.n, t = TEMAS.find(x=>x.n===n), info = DB.temaInfo[n] || {};
  header(`Chuleta · Tema ${n}`, true); view.tab='temas';
  P.read[n] = hoy(); save();
  $('#app').innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${t.t}</h2><button class="speak" onclick="speak([...document.querySelectorAll('.chuleta li')].map(x=>x.textContent).join('. '))">🔊 Escuchar</button></div>
    <h3>Lo que tienes que saber</h3><ul class="chuleta">${(info.resumen||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>
    ${(info.trampas||[]).length?`<h3>⚠️ Trampas típicas del examen</h3><ul class="chuleta">${info.trampas.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}
  </div><button class="btn" onclick="startTema(${n},20)">Hacer el test del tema</button>`;
};

VIEWS.senales = () => {
  header('Señales', false);
  const st = temaStats('S'); const f = view.f || 'Todas';
  const list = senalesDe(f);
  const nNuevas = DB.senales.filter(s=>s.nueva).length;
  $('#app').innerHTML = `<div class="card"><h2>${DB.senales.length} señales oficiales</h2>
    <p class="small muted" style="margin-top:0">Dominadas: ${st.mast} · Vistas: ${st.seen} · Aciertos: ${st.seen?pct(st.acc):'–'}</p>${bar(st.pctMast)}
    <button class="btn" onclick="startSenales()">🎯 Test de señales (15)</button>
    <div class="grid2"><button class="btn sec" onclick="go('flash',{f:'${f}',i:0,show:false})">🃏 Tarjetas</button><button class="btn sec" onclick="startSenales('${f}')">Test solo ${f==='Todas'?'mezcla':f.toLowerCase()}</button></div></div>
  ${nNuevas?`<div class="card small" style="border:2px solid var(--warn)">🆕 <b>${nNuevas} señales nuevas</b> del catálogo oficial de 2025 (Real Decreto 465/2025): patinetes, zonas de bajas emisiones, carretera 2+1, controles de velocidad… Pueden caer en el examen. <a href="#" onclick="go('senales',{f:'Nuevas'},false);return false">Verlas</a> · <a href="#" onclick="startSenales('Nuevas');return false">Test</a></div>`:''}
  <div class="seg">${['Todas','Peligro','Reglamentación','Indicación','Nuevas'].map(x=>`<button class="${x===f?'on':''}" onclick="go('senales',{f:'${x}'},false)">${x==='Reglamentación'?'Reglam.':x==='Indicación'?'Indic.':x==='Nuevas'?'🆕 2025':x}</button>`).join('')}</div>
  <div class="sgrid">${list.map((s,k)=>{ const c=P.cards['sen-'+s.code]; return `<div class="s" onclick="go('flash',{f:'${f}',i:${k},show:true})"><img loading="lazy" src="${s.img}" alt="${s.code}">${s.code} ${c?(c.box>=3?'✅':c.last===0?'❌':''):''}</div>`; }).join('')}</div>`;
};

VIEWS.flash = () => {
  header('Tarjetas de señales', true); view.tab='senales';
  const list = senalesDe(view.f);
  if (!list.length) { $('#app').innerHTML = '<p class="muted center">No hay señales cargadas.</p>'; return; }
  const i = ((view.i%list.length)+list.length)%list.length; const s = list[i];
  $('#app').innerHTML = `<p class="small muted center">${i+1} / ${list.length} · Toca la tarjeta para ver el significado</p>
  <div class="card flash" onclick="view.show=!view.show;render()"><img src="${s.img}" alt="">
    ${view.show?`<h2 style="margin-top:14px">${s.code} · ${s.tipo}</h2><p>${esc(s.desc)}</p>`:'<p class="muted" style="margin-top:18px">¿Qué significa?</p>'}</div>
  ${view.show?`<div class="grid2"><button class="btn ko" onclick="grade('sen-${s.code}',false);view.i++;view.show=false;render()">No la sabía</button><button class="btn ok" onclick="grade('sen-${s.code}',true);view.i++;view.show=false;render()">La sabía</button></div>`:
  `<div class="grid2"><button class="btn ghost" onclick="view.i--;view.show=false;render()">‹ Anterior</button><button class="btn sec" onclick="view.show=true;render()">Ver respuesta</button></div>`}`;
};

VIEWS.examen = () => {
  header('Exámenes', false);
  const S = semaforo(), nx = nextExamNum(), last = P.sims.slice(-12);
  const cell = i => { const e = P.numEx[i]; const cls = !e ? '' : e.best===0 ? 'ok' : e.best<=3 ? 'warn' : 'ko';
    return `<button class="ex ${cls}" onclick="startExamen(${i})" aria-label="Examen ${i}">${i}${e?`<small>${e.best===0?'✓':e.last+'✗'}</small>`:''}</button>`; };
  const pend = pendingExam();
  $('#app').innerHTML = `${pend?`<div class="card" style="border:2px solid var(--warn)"><b>⏸️ ${esc(pend.title)} a medias</b><div class="small muted">${pend.ans.filter(x=>x!=null).length}/${pend.qs.length} respondidas · ${Math.max(0,Math.round((pend.limit-Date.now())/60e3))} min restantes</div><button class="btn" onclick="resumeExam()">Continuar</button></div>`:''}
  <div class="card"><h2>Los ${S.N} exámenes</h2>
    <p class="small muted" style="margin-top:0">30 preguntas · 30 minutos. Hazlos todos y <b>repite cada uno hasta sacar 0 fallos</b>. Verde = 0 fallos, ámbar = de 1 a 3, rojo = suspenso.</p>
    <div class="row small" style="justify-content:space-between"><span>En verde</span><b>${S.zero}/${S.N}</b></div>${bar(S.N?S.zero/S.N:0,'ok')}
    ${nx?`<button class="btn" onclick="startExamen(${nx})">▶︎ Siguiente: Examen ${nx}</button>`:`<p class="pill ok" style="margin-top:12px">¡Todos en verde! Ahora, simulacros sorpresa 👇</p>`}
    <div class="exgrid">${Array.from({length:S.N},(_,k)=>cell(k+1)).join('')}</div></div>
  <div class="card"><h2>🎲 Simulacro sorpresa</h2>
    <p class="small muted" style="margin-top:0">30 preguntas al azar de todo el banco, combinadas de forma distinta cada vez. Es la prueba de verdad: para la luz verde necesitas <b>${SORPRESA_CERO} seguidos con 0 fallos</b>. Llevas <b>${Math.min(S.rz,SORPRESA_CERO)}</b>.</p>
    <button class="btn ${nx?'sec':''}" onclick="startSim()">Hacer un simulacro sorpresa</button>
    <button class="btn ghost" onclick="go('reto')">🤝 Reto con un amigo (mismo examen)</button></div>
  <div class="card"><h2>Tus últimos exámenes</h2>${last.length?simChart(last):'<p class="muted small">Aún no has hecho ninguno.</p>'}</div>
  ${fuerasCard()}`;
};
// Práctica oficial y externa (no se copian preguntas de otras webs: se enlazan).
const LINKS = {
  dgt: 'https://www.dgt.es/.galleries/enlaces/sede/permisos/test-examen.html',
  revista: 'https://revista.dgt.es/es/test/index.shtml',
  riesgo: 'https://www.dgt.es/muevete-con-seguridad/conviertete-en-un-buen-conductor/test-de-prediccion-de-riesgos/',
  todotest: 'https://www.todotest.com',
  practicatest: 'https://practicatest.com/tests/permiso-B',
  lf: 'https://www.dgt.es/nuestros-servicios/permisos-de-conducir/accesibilidad/',
};
const ext = (k, t, sub) => `<a class="task" href="${LINKS[k]}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><span class="ic">↗</span><div class="grow"><b>${t}</b><div class="small muted">${sub}</div></div></a>`;
function fuerasCard(){
  return `<div class="card"><h2>🌐 Practica también fuera de la app</h2>
    <p class="small muted" style="margin-top:0">Otras preguntas, otras redacciones: así compruebas que lo entiendes y no que te lo sabes de memoria.</p>
    ${ext('dgt','Simulador oficial de la DGT','Gratis y sin registro. Mismo formato que el examen real. Hazlo con 0 fallos.')}
    ${ext('revista','Tests de la Revista DGT','15 preguntas por número, con imágenes y solución.')}
    ${ext('riesgo','Vídeos de predicción de riesgos (DGT)','21 vídeos reales: glorietas, ciudad, autovía. Por si cae la pregunta con vídeo.')}
    ${ext('todotest','Todotest (web y app)','Gratis con registro: tests de la DGT y por temas. No hace falta comprar packs.')}
    ${ext('practicatest','PracticaTest','Un examen nuevo gratis cada día.')}
    <p class="small muted">Si allí te sale algo que no entiendes, apúntalo en <b>Progreso → Mis dudas</b> y pregúntalo en la autoescuela.</p></div>`;
}
function simChart(list){
  const w=300,h=130,bw=w/list.length; const max=Math.max(8,...list.map(s=>s.fallos));
  const y = v => h-18 - (v/max)*(h-30);
  return `<svg class="chart" viewBox="0 0 ${w} ${h}">
  <line x1="0" x2="${w}" y1="${y(3)}" y2="${y(3)}" stroke="var(--ko)" stroke-dasharray="4 4" stroke-width="1"/>
  <text x="${w-2}" y="${y(3)-4}" text-anchor="end" font-size="10" fill="var(--ko)">límite DGT: 3 fallos</text>
  ${list.map((s,i)=>`<rect x="${i*bw+bw*.2}" y="${y(Math.max(s.fallos,.15))}" width="${bw*.6}" height="${h-18-y(Math.max(s.fallos,.15))}" rx="3" fill="${s.fallos===0?'var(--ok)':s.fallos<=3?'var(--warn)':'var(--ko)'}"/>
  <text x="${i*bw+bw/2}" y="${y(s.fallos)-3}" text-anchor="middle" font-size="10" fill="var(--ink)">${s.fallos}</text>
  <text x="${i*bw+bw/2}" y="${h-4}" text-anchor="middle" font-size="9" fill="var(--muted)">${s.num?'E'+s.num:s.code?'R':'S'}</text>`).join('')}</svg>
  <p class="small muted">E = examen numerado · S = sorpresa · R = reto</p>`;
}

VIEWS.reto = () => {
  header('Reto con un amigo', true); view.tab='examen';
  $('#app').innerHTML = `<div class="card"><h2>¿Quién saca menos fallos?</h2>
    <p class="small muted" style="margin-top:0">Crea un reto y pásale el código a tu amigo. Los dos haréis exactamente el mismo examen de 30 preguntas. Cuenta como simulacro sorpresa.</p>
    <button class="btn" onclick="startSim(newRetoCode())">Crear reto nuevo</button></div>
  <div class="card"><label for="rc">¿Tienes un código de reto?</label><input id="rc" placeholder="Ej.: K7PQ2M" style="text-transform:uppercase" maxlength="6" autocapitalize="characters" autocomplete="off">
    <button class="btn sec" onclick="(()=>{const c=$('#rc').value.trim().toUpperCase().replace(/[^A-Z0-9]/g,''); const v=checkReto(c); if(v){toast(v,4000);return;} startSim(c);})()">Hacer ese reto</button></div>
  ${P.sims.filter(s=>s.code).slice(-5).reverse().map(s=>`<div class="card small">Reto <b>${esc(s.code)}</b> · ${esc(s.day||String(s.date).slice(0,10))} · <b>${s.fallos} fallos</b> ${s.fallos===0?'🏆':s.fallos<=3?'✅':'❌'}</div>`).join('')}`;
};
// Código de reto: 5 letras al azar + 1 de control que depende también de la versión de las preguntas,
// para detectar erratas o que un móvil tenga otra versión (darían exámenes distintos).
const RETO_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const retoCheck = b => RETO_ABC[hashStr(b + '|' + DB.version + '|' + DB.total) % 32];
function newRetoCode(){ const b = Array.from({length:5},()=>RETO_ABC[Math.floor(Math.random()*32)]).join(''); return b + retoCheck(b); }
function checkReto(c){
  if (!/^[A-Z2-9]{6}$/.test(c)) return 'El código tiene 6 letras o números';
  if (retoCheck(c.slice(0,5)) !== c[5]) return 'Código incorrecto, o vuestras apps tienen versiones distintas: cerrad y abrid la app los dos y volved a probar';
  return '';
}

VIEWS.progreso = () => {
  header('Progreso', false);
  const S = semaforo(), sen = temaStats('S');
  const total = Object.values(P.cards).reduce((a,c)=>a+c.n,0), ok = Object.values(P.cards).reduce((a,c)=>a+c.ok,0);
  const days = Array.from({length:14},(_,i)=>hoy(new Date(Date.now()-(13-i)*DAY)));
  const mx = Math.max(P.goalEx,...days.map(d=>P.days[d]?.ex||0));
  const peor = TEMAS.filter(t=>DB.byTema[t.n]?.length).map(t=>({t,st:temaStats(t.n)})).filter(x=>x.st.seen>=5 && x.st.acc<.95).sort((a,b)=>a.st.acc-b.st.acc).slice(0,4);
  $('#app').innerHTML = `${semaforoCard(S)}
  <button class="btn sec" onclick="shareTxt(statusText())">📤 Enviar mi progreso a mi familia</button>
  <div class="card"><h2>Exámenes por día (últimos 14)</h2><svg class="chart" viewBox="0 0 280 110">${days.map((d,i)=>{const v=P.days[d]?.ex||0; const hh=v/mx*80; return `<rect x="${i*20+3}" y="${95-hh}" width="14" height="${hh}" rx="3" fill="${v>=P.goalEx?'var(--ok)':'var(--pri)'}"/>${v?`<text x="${i*20+10}" y="${92-hh}" font-size="8" text-anchor="middle" fill="var(--ink)">${v}</text>`:''}<text x="${i*20+10}" y="107" font-size="8" text-anchor="middle" fill="var(--muted)">${d.slice(8)}</text>`;}).join('')}</svg>
    <p class="small muted">${P.sims.length} exámenes · ${total} respuestas · ${total?pct(ok/total):'–'} de aciertos · señales dominadas ${pct(sen.pctMast)}</p></div>
  <div class="card"><h2>📝 Mis dudas</h2><p class="small muted" style="margin-top:0">Apunta aquí lo que no entiendas (de la app, de Todotest, del simulador de la DGT…) y pregúntalo en la autoescuela.</p>
    <textarea id="duda" rows="2" maxlength="500" placeholder="Ej.: ¿en una glorieta quién tiene preferencia si…?"></textarea>
    <button class="btn sec" onclick="addDuda()">Apuntar duda</button>
    ${P.dudas.map((x,k)=>`<div class="check"><span class="b ${x.ok?'y':''}" onclick="P.dudas[${k}].ok=!P.dudas[${k}].ok;save();render()" style="cursor:pointer">${x.ok?'✓':''}</span><div class="grow"><span style="${x.ok?'text-decoration:line-through;opacity:.6':''}">${esc(x.t)}</span><span class="small muted">${esc(x.d)} · <a href="#" onclick="P.dudas.splice(${k},1);save();render();return false">borrar</a></span></div></div>`).join('')}</div>
  <div class="card"><h2>🏅 Logros</h2><div class="badges">${BADGES.map(([id,ic,t])=>`<div class="badge ${P.badges[id]?'on':''}"><span>${ic}</span>${t}</div>`).join('')}</div></div>
  ${peor.length?`<div class="card"><h2>Temas más flojos</h2>${peor.map(x=>`<div class="task" onclick="go('tema',{n:${x.t.n}})"><div class="grow"><b>${x.t.t}</b><div class="small muted">${pct(x.st.acc)} aciertos</div></div><span class="muted">›</span></div>`).join('')}</div>`:''}`;
};

VIEWS.metodo = () => {
  header('El método', !view.first);
  $('#app').innerHTML = `
  <div class="card sema ko"><div class="sema-t">⛔ La regla de oro</div><p>Mientras el semáforo de la app esté en rojo, <b>prohibido examinarse</b>. No se pide fecha hasta tener luz verde. Así se acaba ir al examen a ver si suena la flauta.</p></div>
  <div class="card"><h2>🧭 El método en 3 pasos</h2>
    <h3>1 · El temario (unos días)</h3><p class="small">Tema a tema: lee la <b>chuleta</b> y haz el <b>test del tema</b> hasta superar el 85 %. Las 15 señales del día, también.</p>
    <h3>2 · Exámenes, exámenes, exámenes</h3><p class="small">Hay <b>${DB.examenes.length} exámenes</b> completos de 30 preguntas. Haz <b>${P?P.goalEx:10} al día</b>: uno detrás de otro, y <b>el que no salga con 0 fallos se repite</b>. Después de cada examen, repite tus fallos y lee la explicación: no memorices la letra, entiende el porqué.</p>
    <h3>3 · Luz verde</h3><p class="small">Cuando tengas <b>todos los exámenes con 0 fallos</b>, <b>${SORPRESA_CERO} simulacros sorpresa seguidos con 0 fallos</b> (preguntas mezcladas de otra forma, para comprobar que lo sabes y no que te lo has aprendido de memoria) y el <b>simulador oficial de la DGT con 0 fallos</b>, la app te preguntará: <b>¿estás preparado?</b> Entonces sí: pide fecha.</p>
    <h3>➕ Cada día, además</h3><p class="small">Un examen en <b>Todotest</b> o <b>PracticaTest</b> (gratis): otras preguntas y otras redacciones. Lo que no entiendas, a <b>Mis dudas</b>.</p></div>
  <div class="card sema ok" style="border-color:var(--warn);background:var(--warn-soft)"><div class="sema-t" style="color:var(--warn)">📖 Muy importante: examen en lectura fácil</div>
    <p class="small">La DGT tiene una versión del examen teórico del B en <b>lectura fácil</b>, con preguntas más claras, para quien tiene dificultades de comprensión lectora. También se puede pedir <b>audio que lee las preguntas</b> y <b>más tiempo</b>. Hay que pedirlo <b>antes</b> de cada examen: lo solicita la autoescuela (o la Jefatura de Tráfico si vas por libre). Si estudias con el temario en lectura fácil, <b>pregunta en la autoescuela si os lo han pedido</b>.</p>
    <a class="btn ghost" style="text-align:center;text-decoration:none" href="${LINKS.lf}" target="_blank" rel="noopener">Accesibilidad en los exámenes (DGT) ↗</a></div>
  <div class="card"><h2>🤔 ¿Por qué 0 fallos si la DGT permite 3?</h2><p class="small">Porque el día del examen los nervios suelen costar 2 o 3 fallos. Si en casa sacas 0, allí te sobra margen. Si en casa sacas 3, allí suspendes.</p></div>
  <div class="card"><h2>🎯 El examen de la DGT</h2><ul class="chuleta small">
    <li><b>30 preguntas</b> con 3 opciones, <b>30 minutos</b>, máximo <b>3 fallos</b>. Se hace en ordenador y la nota sale en la app <b>miDGT</b>.</li>
    <li>La DGT anunció que añadirá <b>una pregunta con vídeo</b> de percepción del riesgo, pero a noviembre de 2026 <b>no está confirmado</b> que ya salga. Por si acaso, practica con los vídeos oficiales (pestaña Exámenes).</li>
    <li>Según PONS Seguridad Vial, <b>4 de cada 10 fallos son de límites de velocidad</b>. Le siguen preferencia, adelantamientos, señales, distancias y alcohol.</li>
    <li>Desde octubre de 2026 hay normas nuevas (ciclistas, carril de emergencia, nieve, cinturón): están en el <b>Tema 19</b>.</li></ul></div>
  <div class="card"><h2>✍️ Trucos para no caer en las trampas</h2><ul class="chuleta small">
    <li>Lee la pregunta <b>entera, despacio y dos veces</b>. Marca mentalmente: ¿qué <b>vía</b>? (ciudad, travesía, carretera, autovía) ¿qué <b>vehículo</b>? ¿de día o de noche?</li>
    <li><b>"Puede"</b> no es lo mismo que <b>"debe"</b>. Ojo con <b>"NO"</b>, <b>"salvo"</b>, <b>"siempre"</b>, <b>"solo"</b>: cambian la respuesta.</li>
    <li>No elijas la opción más larga ni la que "suena mejor": en esta app eso ya no funciona, y en la DGT tampoco.</li>
    <li>1 minuto por pregunta. Si dudas, marca la que creas y vuelve al final. Revisa todo antes de entregar.</li></ul></div>
  <div class="card"><h2>📋 Trámites (comprueba en la DGT)</h2><ul class="chuleta small">
    <li>Tasa DGT 2026: unos <b>94,05 €</b> (teórico y práctico), con <b>2 convocatorias</b>. El teórico aprobado <b>vale 2 años</b>.</li>
    <li>Si os cuesta entender cómo están escritas las preguntas, preguntad en la autoescuela o en Tráfico por el <b>examen en lectura fácil</b> de la DGT.</li>
    <li>En Tenerife el cuello de botella es el <b>examen práctico</b>: empezad las clases prácticas cuanto antes, en paralelo.</li></ul></div>
  ${view.first?`<button class="btn" onclick="goHome()">¡Vamos! Empezar</button>`:''}`;
};

VIEWS.ajustes = () => {
  header('Ajustes', true);
  $('#app').innerHTML = `<div class="card"><label for="nm">Nombre</label><input id="nm" value="${esc(P.name)}" maxlength="30">
    <label for="ed">Fecha del examen teórico</label><input id="ed" type="date" value="${esc(P.examDate||'')}">
    <label for="ge">Exámenes al día</label><select id="ge">${[5,10,15,20].map(v=>`<option value="${v}" ${P.goalEx===v?'selected':''}>${v} exámenes (${v*30} preguntas, ~${Math.round(v*20/60*10)/10} h)</option>`).join('')}</select>
    <button class="btn" onclick="P.name=$('#nm').value.trim().slice(0,30)||P.name;P.examDate=$('#ed').value||null;P.goalEx=+$('#ge').value;const pr=profiles.list.find(p=>p.id===profiles.active);if(pr)pr.name=P.name;store.set('cb_profiles',profiles);save();toast('Guardado');back()">Guardar</button></div>
  <div class="card"><h2>Copia de seguridad</h2><p class="small muted" style="margin-top:0">El progreso se guarda solo en este móvil. Antes de cambiar de móvil o borrar el navegador, guarda una copia.</p>
    <button class="btn sec" onclick="exportar()">⬇️ Guardar copia</button>
    <label class="btn ghost" style="text-align:center">⬆️ Restaurar copia<input type="file" accept=".json,application/json" class="hidden" onchange="importar(this)"></label></div>
  <div class="card"><button class="btn ghost" onclick="go('perfiles')">👥 Cambiar de perfil / añadir otro</button>
    <button class="btn ghost" onclick="go('metodo')">🧭 Ver el método</button></div>
  <div class="card small muted">Preguntas originales elaboradas a partir del temario oficial de la DGT (Teórica abreviada, lectura fácil, dic. 2023), actualizadas con la baliza V-16 (2026) y la reforma del Reglamento General de Circulación (RD 518/2026, en vigor desde el 1-10-2026). Señales: imágenes del manual oficial de la DGT. Esta app no es oficial de la DGT.<br>${DB.total} preguntas · ${DB.examenes.length} exámenes · ${DB.senales.length} señales · versión ${esc(DB.version)}</div>`;
};

VIEWS.perfiles = () => {
  header('Perfiles', true);
  $('#app').innerHTML = `<div class="card list">${profiles.list.map(p=>`<div class="item" onclick="switchProfile('${esc(p.id)}')"><div class="num">${esc((p.name||'?')[0])}</div><div class="grow t">${esc(p.name)} ${p.id===profiles.active?'<span class="pill">activo</span>':''}</div></div>`).join('')}</div>
  <button class="btn sec" onclick="P=null;profiles.active=null;store.set('cb_profiles',profiles);go('onboarding',{},false)">➕ Añadir perfil en este móvil</button>`;
};
function switchProfile(id){ profiles.active = id; store.set('cb_profiles', profiles); loadProfile(); goHome(); }

/* ---------- Sesiones de preguntas ---------- */
function startSession(ids, title, mode='practice', extra={}){
  ids = ids.filter(id => getQ(id));
  if (!ids.length) { toast('No hay preguntas para esto ahora mismo'); return; }
  const r = extra.seed ? rngFrom(extra.seed+1) : Math.random;
  const qs = ids.map(id => { const q = getQ(id, r); return { ...q, ord: shuffle([0,1,2], r) }; });
  const s = { mode, title, qs, i:0, ans:Array(qs.length).fill(null), start:Date.now(), done:false, ...extra };
  if (mode==='exam') { s.limit = s.start + EXAM_MIN*60e3; saveExam(s); }
  go('quiz', { s, tab: extra.tab || 'home' });
}
// Examen a medias: se guarda para poder seguir si se cierra la app o se recarga.
const examKey = () => 'cb_exam_' + profiles.active;
function saveExam(s){ store.set(examKey(), s); }
function pendingExam(){ const s = store.get(examKey(), null); return s && !s.done && Array.isArray(s.qs) && s.qs.length ? s : null; }
function resumeExam(){
  const s = pendingExam(); if (!s) return;
  go('quiz', { s, tab:'examen' });
  if (Date.now() >= s.limit) { toast('Se acabó el tiempo de ese examen'); finishExam(true); }
}
function startExamen(n){ if (!DB.examenes[n-1]) return; startSession(DB.examenes[n-1], `Examen ${n}`, 'exam', { num:n, tab:'examen' }); }
function startTema(n,k){ const ids = DB.byTema[n]; const s = k>=ids.length ? shuffle(ids) : pickWeighted(ids,k); startSession(s, `Tema ${n}`, 'practice', { tema:n, tab:'temas' }); }
function startRepaso(){ const d = dueIds(); if (!d.length) { toast('No tienes repasos pendientes hoy 👌'); return; } startSession(d.slice(0,25), 'Repaso espaciado'); }
function startFallos(){ const w = wrongIds(); if (!w.length) { toast('¡No tienes fallos pendientes! 💪'); return; } startList(w, 'Mis fallos'); }
function startList(ids,t){ startSession(shuffle(ids).slice(0,30), t); }
function startDificiles(){ const pool = Object.values(DB.q).filter(q=>q.d===3).map(q=>q.id); startSession(pickWeighted(pool.length>=15?pool:Object.keys(DB.q),15), 'Preguntas trampa'); }
function senalesDe(f){ return DB.senales.filter(s => !f || f==='Todas' || (f==='Nuevas' ? s.nueva : s.tipo===f)); }
function startSenales(f){ const pool = senalesDe(f).map(s=>'sen-'+s.code); startSession(pickWeighted(pool,15), 'Test de señales','practice',{tab:'senales'}); }
function startSim(code){ const seed = code ? hashStr(code) : 0; startSession(buildSim(seed), code?`Reto ${code}`:'Simulacro sorpresa', 'exam', { seed, code, tab:'examen' }); }

VIEWS.quiz = () => {
  const s = view.s;
  if (s.done) return renderResults(s);
  const q = s.qs[s.i], a = s.ans[s.i], exam = s.mode==='exam';
  const answered = !exam && a!=null;
  header(esc(s.title), true, exam?`<span class="timer" id="tm"></span>`:'');
  const L = 'ABC';
  const optHtml = q.ord.map((oi, k) => {
    const txt = q.o[oi]; const isImg = /^img\//.test(txt);
    let cls = ''; if (exam && a===oi) cls='sel';
    if (answered){ if (oi===q.c) cls='ok'; else if (a===oi) cls='ko'; }
    return `<button class="opt ${cls}" onclick="answer(${oi})" ${answered?'disabled':''}><span class="l">${L[k]}</span><span>${isImg?`<img src="${esc(txt)}" alt="opción ${L[k]}">`:esc(txt)}</span></button>`;
  }).join('');
  const temaName = q.tema==='S' ? 'Señales' : `Tema ${q.tema}`;
  $('#app').innerHTML = `<div class="qhead"><span>Pregunta ${s.i+1} de ${s.qs.length}</span><span>${exam?'':temaName}${!exam&&q.d===3?' · <span class="pill warn">difícil</span>':''}</span></div>
  ${exam?`<div class="dots">${s.qs.map((_,k)=>`<span class="${s.ans[k]!=null?'a':''} ${k===s.i?'cur':''}" onclick="view.s.i=${k};render()">${k+1}</span>`).join('')}</div>`:bar(s.i/s.qs.length)}
  <div class="card"><div class="qtext">${q.gen?q.p:esc(q.p)}</div>${q.img?`<img class="qimg" src="${esc(q.img)}" alt="señal">`:''}
  ${optHtml}
  ${answered?`<div class="expl ${a===q.c?'ok':'ko'}"><b>${a===q.c?'✅ ¡Correcto!':'❌ Incorrecto'}</b><br>${esc(q.e||'')}${q.nota?`<br><span class="small"><b>🆕 ${esc(q.nota)}</b></span>`:''}${q.pag?`<br><span class="small muted">Temario, pág. ${esc(q.pag)}</span>`:''}</div>`:''}
  <div class="row" style="justify-content:space-between;margin-top:8px"><button class="speak" onclick="speakQ()">🔊 Leer</button>${!q.gen && !exam?`<span class="small muted">Dificultad ${'●'.repeat(q.d||1)}${'○'.repeat(3-(q.d||1))}</span>`:''}</div></div>
  ${exam ? `<div class="grid2"><button class="btn ghost" ${s.i===0?'disabled':''} onclick="view.s.i--;render()">‹ Anterior</button>${s.i<s.qs.length-1?`<button class="btn" onclick="view.s.i++;render();window.scrollTo(0,0)">Siguiente ›</button>`:`<button class="btn ok" onclick="finishExam()">Corregir</button>`}</div>
     <button class="btn ghost" onclick="finishExam()">Terminar y corregir (${s.ans.filter(x=>x!=null).length}/${s.qs.length} respondidas)</button>
     <p class="small muted center">Si sales, el examen queda guardado y el tiempo sigue corriendo.</p>`
   : answered ? `<button class="btn" onclick="nextQ()">${s.i<s.qs.length-1?'Siguiente ›':'Ver resultado'}</button>` : ''}`;
  if (exam){ const tick = () => { const left = Math.max(0, s.limit - Date.now()); const el = $('#tm'); if (el){ el.textContent = `⏱ ${Math.floor(left/60e3)}:${String(Math.floor(left/1e3)%60).padStart(2,'0')}`; el.classList.toggle('low', left<5*60e3); } if (!left && view.s===s && !s.done){ clearInterval(timerInt); toast('¡Tiempo!'); finishExam(true); } }; tick(); timerInt = setInterval(tick, 1000); }
};
function answer(oi){
  const s = view.s, q = s.qs[s.i];
  if (s.mode==='exam'){ const idx = s.i; s.ans[idx] = oi; saveExam(s);
    // idx evita que un doble toque salte dos preguntas (o se salga del examen en la última)
    if (idx < s.qs.length-1) setTimeout(()=>{ if (view.s===s && !s.done && s.i===idx) { s.i++; render(); window.scrollTo(0,0); } }, 200); else render(); return; }
  if (s.ans[s.i]!=null) return;
  s.ans[s.i] = oi; grade(q.id, oi===q.c);
  if (s.tema) { dayRec().tema++; save(); }
  render();
  if (navigator.vibrate) navigator.vibrate(oi===q.c ? 15 : [30,40,30]);
}
function nextQ(){ const s = view.s; if (s.i < s.qs.length-1){ s.i++; render(); window.scrollTo(0,0); } else { s.done = true; s.newBadges = checkBadges(); render(); } }
function finishExam(force){
  const s = view.s; if (!s || s.done) return;
  const blank = s.ans.filter(x=>x==null).length;
  if (!force && blank && !confirm(`Te quedan ${blank} sin responder (cuentan como fallo). ¿Corregir ya?`)) return;
  clearInterval(timerInt);
  s.qs.forEach((q,k)=> grade(q.id, s.ans[k]===q.c));
  const fallos = s.qs.filter((q,k)=>s.ans[k]!==q.c).length;
  s.fallos = fallos;
  if (s.num) { const e = P.numEx[s.num] ||= { best:99, tries:0 }; e.tries++; e.last = fallos; e.best = Math.min(e.best, fallos); e.day = hoy(); }
  const d = dayRec(); d.ex = (d.ex||0)+1; if (!fallos) d.ex0 = (d.ex0||0)+1;
  P.sims.push({ date:new Date().toISOString(), day:hoy(), fallos, secs:Math.round((Math.min(Date.now(), s.limit||Date.now())-s.start)/1e3), code:s.code||null, num:s.num||null });
  if (P.sims.length > 400) P.sims = P.sims.slice(-400);
  save();
  localStorage.removeItem(examKey());
  s.done = true; s.i = 0; s.newBadges = checkBadges();
  render(); window.scrollTo(0,0);
  if (!fallos) confetti();
}
function renderResults(s){
  header('Resultado', true);
  const ok = s.qs.filter((q,k)=>s.ans[k]===q.c).length, fallos = s.qs.length - ok;
  const exam = s.mode==='exam', S = semaforo();
  const nx = nextExamNum();
  const share = s.code ? `Reto Carnet B ${s.code}: he sacado ${fallos} fallos ${fallos===0?'🏆':fallos<=3?'✅':'❌'}. ¿Te atreves? Abre la app → Exámenes → Reto con un amigo y mete el código ${s.code}` : '';
  let head;
  if (!exam) head = `<div class="big-res">${ok}/${s.qs.length}</div><p>${pct(ok/s.qs.length)} de aciertos ${ok/s.qs.length>=.85?'🎉':''}</p>`;
  else if (fallos===0) head = `<div class="big-res" style="color:var(--ok)">🏆 ¡0 FALLOS!</div><p><b>¡Perfecto!</b> ${s.num?`Examen ${s.num} en verde (${S.zero}/${S.N}).`:`Simulacro sorpresa perfecto (${Math.min(S.rz,SORPRESA_CERO)}/${SORPRESA_CERO} seguidos).`}</p>`;
  else if (fallos<=EXAM_MAX_FALLOS) head = `<div class="big-res" style="color:var(--warn)">${fallos} ${fallos===1?'fallo':'fallos'}</div><p>En la DGT sería apto, <b>pero aquí la regla es 0 fallos</b>. Repite tus fallos y vuelve a por ${s.num?'este examen':'otro'}.</p>`;
  else head = `<div class="big-res" style="color:var(--ko)">${fallos} fallos</div><p>Suspenso, sin dramas: <b>mejor aquí que en la DGT</b>. Mira la revisión, repite los fallos y vuelve a intentarlo.</p>`;
  $('#app').innerHTML = `<div class="card center">${head}
    ${exam?`<p class="small muted">Tiempo: ${Math.max(1,Math.round(((s.limit?Math.min(Date.now(),s.limit):Date.now())-s.start)/60e3))} min</p>`:''}
    ${(s.newBadges||[]).length?`<div class="newbadge">🏅 ¡Nuevo logro!<br>${s.newBadges.map(esc).join('<br>')}</div>`:''}
    ${S.ok?`<p class="pill ok">✅ Luz verde: ¿estás preparado para el examen?</p>`:exam?`<p class="pill ko">⛔ Prohibido examinarse · ${S.zero}/${S.N} exámenes en verde</p>`:''}
    ${s.code?`<button class="btn" onclick="shareTxt(${esc(JSON.stringify(share))})">📤 Enviar resultado a tu amigo</button>`:''}
    ${fallos?`<button class="btn" onclick="startList(${esc(JSON.stringify(s.qs.filter((q,k)=>s.ans[k]!==q.c).map(q=>q.id)))},'Repetir fallos')">🎯 Repetir mis ${fallos} fallos ahora</button>`:''}
    ${exam&&s.num&&fallos?`<button class="btn sec" onclick="startExamen(${s.num})">🔁 Repetir el Examen ${s.num}</button>`:''}
    ${exam&&nx&&nx!==s.num?`<button class="btn ${fallos?'ghost':''}" onclick="startExamen(${nx})">▶︎ Siguiente: Examen ${nx}</button>`:''}
    ${exam&&!nx?`<button class="btn sec" onclick="startSim()">🎲 Otro simulacro sorpresa</button>`:''}
    <button class="btn ghost" onclick="goHome()">Volver al inicio</button></div>
  ${exam?`<div class="card"><h2>Revisión</h2>${s.qs.map((q,k)=>{ const a=s.ans[k]; const good=a===q.c; const t = o=>/^img\//.test(o)?`<img src="${esc(o)}" style="height:40px;vertical-align:middle;background:#fff;border-radius:4px">`:esc(o);
    return `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="small"><b>${k+1}.</b> ${good?'✅':'❌'} ${q.gen?q.p:esc(q.p)}</div>${q.img?`<img src="${esc(q.img)}" style="height:50px;background:#fff;border-radius:6px;margin:4px 0">`:''}
    ${good?'':`<div class="small" style="color:var(--ko)">Tu respuesta: ${a==null?'(en blanco)':t(q.o[a])}</div>`}<div class="small" style="color:var(--ok)">Correcta: ${t(q.o[q.c])}</div>${good?'':`<div class="small muted">${esc(q.e||'')}</div>`}</div>`; }).join('')}</div>`:''}`;
}
function shareTxt(t){ const url = location.href.split('#')[0]; if (navigator.share) navigator.share({ text:t, url }).catch(()=>{}); else window.open('https://wa.me/?text='+encodeURIComponent(t+' '+url)); }
function confetti(){
  const box = document.createElement('div'); box.className = 'confetti';
  const colors = ['#11895b','#0f5bd7','#ffb547','#d23b3b','#7c4dff','#00b8d4'];
  for (let i=0;i<90;i++){ const p = document.createElement('i'); p.style.left = Math.random()*100+'vw'; p.style.background = colors[i%colors.length];
    p.style.animationDelay = Math.random()*.6+'s'; p.style.animationDuration = 1.8+Math.random()*1.6+'s'; p.style.transform = `rotate(${Math.random()*360}deg)`; box.appendChild(p); }
  document.body.appendChild(box); setTimeout(()=>box.remove(), 4200);
  if (navigator.vibrate) navigator.vibrate([40,60,40,60,120]);
}

/* ---------- Voz ---------- */
function speak(t){ if (!('speechSynthesis' in window)) return toast('Tu móvil no permite lectura en voz alta'); speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t.replace(/<[^>]+>/g,'')); u.lang='es-ES'; u.rate=1; speechSynthesis.speak(u); }
function speakQ(){ const s=view.s, q=s.qs[s.i]; const L='ABC'; speak(q.p + '. ' + q.ord.map((oi,k)=>/^img\//.test(q.o[oi])?'':`${L[k]}: ${q.o[oi]}`).join('. ')); }

/* ---------- Copia de seguridad ---------- */
async function exportar(){
  const name = `carnet-b-${P.name.replace(/[^\wáéíóúñ-]/gi,'')}-${hoy()}.json`;
  const blob = new Blob([JSON.stringify({ v:1, profile:P })], { type:'application/json' });
  // En el iPhone con la app instalada, compartir (Guardar en Archivos / WhatsApp) funciona mejor que descargar.
  try { const f = new File([blob], name, { type:'application/json' }); if (navigator.canShare?.({ files:[f] })) { await navigator.share({ files:[f], title:'Copia Carnet B' }); return; } } catch(e){ if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 5000);
}
function importar(input){
  const f = input.files[0]; input.value = ''; if (!f) return;
  f.text().then(t => { const d = JSON.parse(t); if (!d.profile?.cards) throw 0;
    if (!confirm('Esto sustituye el progreso de este perfil por el de la copia. ¿Seguir?')) return;
    const name = P.name; P = fixProfile({ ...d.profile, name: d.profile.name || name });
    const pr = profiles.list.find(p=>p.id===profiles.active); if (pr) pr.name = P.name; store.set('cb_profiles', profiles);
    save(); toast('Copia restaurada'); goHome(); }).catch(()=>toast('Archivo no válido'));
}

/* ---------- Arranque ---------- */
(async function init(){
  if ('serviceWorker' in navigator) {
    const hadCtrl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(()=>{});
    // Cuando llega una versión nueva, recarga sola salvo en mitad de un test.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadCtrl) return;
      if (view.name === 'quiz' && !view.s?.done) { toast('Hay una versión nueva: se aplicará al volver al inicio'); window.__reloadPending = true; }
      else location.reload();
    });
  }
  await loadData(); loadProfile();
  try { history.replaceState({ cb:0 }, ''); } catch(e){}
  view = P ? { name:'home' } : { name:'onboarding' };
  render();
})();
