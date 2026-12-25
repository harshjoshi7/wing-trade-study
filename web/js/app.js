// The page: scrolling stretches one wing, shows the air around it and sends all 1,350 study designs into a chart;
// then the reader shapes a wing by hand. Every number comes from wing.js, the checked port of the Python study.
import { evaluate, atLimits, paretoMask } from './wing.js';
import { CONFIG } from './config.js';
import { Studio, makeWing } from './scene.js';

const $ = id => document.getElementById(id), LIM = CONFIG.constraints.eta_cl_peak_max, KEYS = ['AR', 'taper', 'sweep_deg', 'twist_deg'];
const S = { design: { AR: 11, taper: 0.4, sweep_deg: 5, twist_deg: -2 }, cond: { ...CONFIG.condition }, look: 'plain', r: null, study: null, studyState: 'initial', dirty: true };
const fmt = (v, d = 0) => Number.isFinite(v) ? v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, cv = $('canvas'), studio = new Studio(cv), has3d = !!studio.renderer;
if (!has3d) { $('no3d').hidden = false; $('flat').hidden = false; document.body.classList.add('no3d'); }
let W = 1, H = 1;

// ---- your wing ----
const SL = {
  AR: ['design', 'Aspect ratio', 4, 16, 0.1, v => fmt(v, 1)], taper: ['design', 'Taper', 0.1, 1, 0.01, v => fmt(v, 2)],
  sweep_deg: ['design', 'Sweep', 0, 35, 0.5, v => fmt(v, 1) + '°'], twist_deg: ['design', 'Tip twist', -6, 2, 0.1, v => fmt(v, 1) + '°'],
  mass_kg: ['cond', 'Aircraft mass', 2000, 9000, 50, v => fmt(v) + ' kg'], S: ['cond', 'Wing area', 15, 40, 0.5, v => fmt(v, 1) + ' m²'],
  V: ['cond', 'Cruise speed', 50, 140, 1, v => `${fmt(v)} m/s (${fmt(v * 1.943844)} kt)`], h: ['cond', 'Altitude', 0, 6000, 100, v => fmt(v) + ' m'],
  n_load: ['cond', 'Manoeuvre load factor', 1.5, 4.4, 0.1, v => fmt(v, 1) + ' g'], t_c: ['cond', 'Thickness to chord', 0.08, 0.18, 0.005, v => fmt(v * 100, 1) + ' %'],
};
const say = (k, v) => { $('s_' + k).value = v; $('v_' + k).textContent = SL[k][5](+v); $('s_' + k).setAttribute('aria-valuetext', SL[k][5](+v)); };
let condTimer = 0;
for (const [k, [grp, name, lo, hi, st]] of Object.entries(SL)) {
  const row = document.createElement('div'); row.className = 'sl';
  row.innerHTML = `<label for="s_${k}">${name}<span id="v_${k}"></span></label><input type="range" id="s_${k}" min="${lo}" max="${hi}" step="${st}">`;
  $(grp === 'design' ? 'designSliders' : 'condSliders').append(row); say(k, S[grp][k]);
  row.querySelector('input').oninput = e => {
    S[grp][k] = +e.target.value; say(k, S[grp][k]); S.dirty = true;
    if (grp === 'cond') { clearTimeout(condTimer); stretch.clear(); invalidateStudy('The flight changed, so all wings are calculated again.'); condTimer = setTimeout(runStudy, 450); }
  };
}
function setDesign(d) { for (const k of KEYS) { S.design[k] = d[k]; say(k, d[k]); } S.dirty = true; }
$('resetCond').onclick = () => { Object.assign(S.cond, CONFIG.condition); for (const k in SL) if (SL[k][0] === 'cond') say(k, S.cond[k]); clearTimeout(condTimer); stretch.clear(); S.dirty = true; runStudy(); };
document.querySelectorAll('[name=look]').forEach(i => { i.onchange = () => { S.look = i.value; }; });

// how each edge of the study grid is described
const edge = (k, f) => Math[f](...CONFIG.grid[k]);
const LIMIT_TEXT = {
  AR: { low: `lowest aspect ratio (${edge('AR', 'min')})`, high: `highest aspect ratio (${edge('AR', 'max')})` }, taper: { low: `lowest taper (${edge('taper', 'min')})`, high: `highest taper (${edge('taper', 'max')})` },
  sweep_deg: { low: `least sweep (${edge('sweep_deg', 'min')}°)`, high: `most sweep (${edge('sweep_deg', 'max')}°)` }, twist_deg: { low: `most washout (${edge('twist_deg', 'min')}°)`, high: `least washout (${edge('twist_deg', 'max')}°)` },
};
function solve() {
  const r = S.r = evaluate(S.design, S.cond, CONFIG.mesh, true); studio.shape(r._wing); studio.result(r, S.cond, S.cond.CL_stall_check); shapeOf = 'mine';
  report(); drawChart();
}
function report() {
  const r = S.r; if (!r) return;
  $('out').innerHTML = [['Span', fmt(r.b_m, 2) + ' m'], ['Root chord', fmt(r.c_root_m, 2) + ' m'], ['Cruise CL', fmt(r.CL, 3)], ['Angle of attack', fmt(r.alpha_deg, 2) + '°'], ['Lift slope', fmt(r.CLalpha_per_rad, 3) + ' /rad'], ['Span efficiency e', fmt(r.e, 4)],
    ['Profile CD0', fmt(r.CD0 * 1e4, 1) + ' counts'], ['Induced CDi', fmt(r.CDi * 1e4, 1) + ' counts'], ['Wing L/D', fmt(r.L_over_D, 1)], ['Cruise wing drag', fmt(r.drag_N) + ' N'], ['Root bending moment', fmt(r.M_root_Nm / 1000, 1) + ' kN m'], ['Bending material', fmt(r.bending_mass_kg, 1) + ' kg'], ['Mach', fmt(r.Mach, 3)], ['Reynolds number (MAC)', fmt(r.Re_mac / 1e6, 1) + ' million']]
    .map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  $('key').innerHTML = [['Cruise drag', fmt(r.drag_N), 'N'], ['Bending material', fmt(r.bending_mass_kg, 1), 'kg'], ['Lift to drag', fmt(r.L_over_D, 1), ''], ['Span', fmt(r.b_m, 1), 'm']].map(([k, v, u]) => `<div><dt>${k}</dt><dd>${v}<small>${u}</small></dd></div>`).join('');
  // the guideline is a load shape, not a stall prediction: the model is linear and inviscid
  const ok = r.eta_cl_max <= LIM, ext = r.linear_extrapolation === 1, at = `${fmt(r.eta_cl_max * 100)}% of the half-span`;
  $('feas').className = ok && !ext ? '' : 'warn';
  $('feas').textContent = (ext ? `This wing would cruise at a lift coefficient of ${fmt(r.CL, 2)}, above the ${fmt(S.cond.CL_stall_check, 1)} the study checks. The model has no stall, so these numbers are not physical. ` : '') + `Lift peaks at ${at}, ${ok ? 'inside' : 'outside'} the 70% guideline.`;
  $('air1').textContent = `The wing leaves a vortex behind each tip. Making them costs ${fmt(100 * r.CDi / (r.CD0 + r.CDi))}% of the cruise drag of this wing.`;
  $('air2').textContent = `Orange parts carry the most for their size. Here that is ${at}. The study wants it inside 70%, so that a stall is more likely to start at the root.`;
  $('pull').textContent = `${fmt(S.cond.n_load, 1)} g`;
  $('tagPeak').textContent = `Lift peaks at ${fmt(r.eta_cl_max * 100)}%`; $('tagLoad').textContent = `${fmt(studio.rootLoad / 1000, 1)} kN per metre`;
  let head = has3d ? 'Pull the corners' : 'Your wing', dom;
  if (studyCurrent()) {
    const n = S.study.filter(q => q.feasible && q.drag_N <= r.drag_N && q.bending_mass_kg <= r.bending_mass_kg && (q.drag_N < r.drag_N || q.bending_mass_kg < r.bending_mass_kg)).length;
    head = n ? `${fmt(n)} wing${n > 1 ? 's' : ''} beat${n > 1 ? '' : 's'} yours` : ok && !ext ? 'Nothing in the study beats yours' : 'Light, but loaded at the tips'; if (!n && ext) head = 'Outside what the model covers';
    dom = n ? `${n > 1 ? 'They have' : 'It has'} less drag, or less material, and are no worse on the other.`.replace(n > 1 ? '' : 'are', n > 1 ? '' : 'is') : ok ? 'No design is better on both drag and material.' : 'No design is better on both counts, but this one misses the guideline.';
    if (has3d) dom += ' Pull the green corners to change it.';
  } else dom = S.studyState === 'failed' ? 'There is no comparison because the study failed.' : 'The comparison follows when all wings are calculated.';
  $('verdict').textContent = head; $('dom').textContent = dom;
  $('chosen').textContent = `Your wing: ${fmt(r.drag_N)} N of drag, ${fmt(r.bending_mass_kg, 1)} kg of material, ${fmt(r.b_m, 1)} m span. Click any wing to take it.`;
  const lim = Object.entries(atLimits(S.design, CONFIG.grid)).map(([k, side]) => LIMIT_TEXT[k][side]);
  race();
  $('lim').textContent = lim.length ? `At the edge of the study: ${lim.join(', ')}. A better value could lie outside it.` : '';
}

// ---- the study, in the background ----
// Every study is bound to the flight it was run for (S.studyKey). A change clears it at once, also while the restart
// waits, and messages of a superseded worker are ignored. studyState: initial | pending | running | done | empty | failed
let workers = [], studyId = 0;
const condKey = c => JSON.stringify(c), studyCurrent = () => !!S.study && S.studyKey === condKey(S.cond) && (S.studyState === 'done' || S.studyState === 'empty');
function setStudyState(state, text) {
  S.studyState = state; $('dsStatus').textContent = text; $('dsRetry').hidden = state !== 'failed';
  for (const id of ['pLowDrag', 'pKnee', 'pLight']) $(id).hidden = state !== 'done';
  report(); placeAll();
}
function stopWorker() { workers.forEach(w => w.terminate()); workers = []; }
function invalidateStudy(msg) { studyId++; stopWorker(); S.study = S.studyKey = null; setStudyState('pending', msg); }
function studyFailed(id, why) { if (id !== studyId) return; stopWorker(); S.study = S.studyKey = null; setStudyState('failed', `The study could not run: ${why}. Run it again, or change the flight further down.`); }
function runStudy() {
  stopWorker(); const id = ++studyId, cond = { ...S.cond }, key = condKey(cond); S.study = S.studyKey = null;
  setStudyState('running', 'Calculating 1,350 wings.');
  // the designs are shared out by aspect ratio, so a computer with several cores finishes sooner
  const n = clamp((navigator.hardwareConcurrency || 2) - 1, 1, 4), share = [...Array(n)].map((_, i) => CONFIG.grid.AR.slice(Math.round(9 * i / n), Math.round(9 * (i + 1) / n))), parts = share.map(() => null), did = share.map(() => 0);
  const current = e => e.data.id === id && id === studyId && key === condKey(S.cond);
  try { share.forEach((AR, i) => {
    const w = new Worker(new URL('./study-worker.js', import.meta.url), { type: 'module' }); workers.push(w);
    w.onmessage = e => {
      if (!current(e)) return;
      if (e.data.progress) { did[i] = e.data.progress * AR.length / 9; $('dsStatus').textContent = `Calculating them now: ${Math.round(100 * did.reduce((a, b) => a + b))}%.`; }
      if (!e.data.done) return;
      if (!Array.isArray(e.data.rows) || !e.data.rows.length) return studyFailed(id, 'the worker returned no designs');
      parts[i] = e.data.rows; if (parts.every(Boolean)) finish(parts.flat(), key);
    };
    w.onerror = e => { e.preventDefault?.(); studyFailed(id, e.message || 'the background worker stopped with an error'); };
    w.onmessageerror = () => studyFailed(id, 'a worker message could not be read');
    w.postMessage({ id, cond, grid: { ...CONFIG.grid, AR }, mesh: CONFIG.mesh, etaMax: LIM });
  }); } catch (err) { studyFailed(id, `the background worker could not start (${err.message})`); }
}
function finish(rs, key) {
  stopWorker(); const ok = rs.filter(r => r.feasible), m = paretoMask(ok.map(r => [r.drag_N, r.bending_mass_kg])); rs.forEach(r => { r.pareto = 0; }); ok.forEach((r, i) => { r.pareto = m[i] ? 1 : 0; });   // the best trades of all parts together
  S.study = rs; S.studyKey = key; const np = rs.filter(r => r.pareto).length, nx = rs.filter(r => r.linear_extrapolation).length;
  setStudyState(np ? 'done' : 'empty', (np ? `The ${np} green ones are the best trades: you cannot cut drag without adding material. Pale ones miss the loading guideline.` : 'None of them meets the loading guideline for this flight, so there is no best trade.') + (nx ? ` For ${nx} of them the linear model is extrapolated.` : ''));
}
$('dsRetry').onclick = () => { clearTimeout(condTimer); runStudy(); };
// three designs worth naming: least drag, least material, and the best trade nearest the ideal corner
function bests() {
  const fr = (studyCurrent() ? S.study : []).filter(r => r.pareto); if (!fr.length) return null;
  const d = fr.map(r => r.drag_N), m = fr.map(r => r.bending_mass_kg), [d0, d1, m0, m1] = [Math.min(...d), Math.max(...d), Math.min(...m), Math.max(...m)], far = r => Math.hypot((r.drag_N - d0) / (d1 - d0 || 1), (r.bending_mass_kg - m0) / (m1 - m0 || 1)), least = f => fr.reduce((a, b) => (f(b) < f(a) ? b : a));
  return { low: least(r => r.drag_N), light: least(r => r.bending_mass_kg), knee: least(far) };
}
for (const [id, k] of [['pLowDrag', 'low'], ['pKnee', 'knee'], ['pLight', 'light']]) $(id).onclick = () => { const b = bests(); if (b) setDesign(b[k]); };

// ---- the duel: six rivals from the study, each harder to beat than the last ----
// A rival is always a wing that others in the study beat on both counts, so every round can be won.
const FIELD = [260, 120, 50, 20, 6, 1], beats = (a, b) => a.drag_N < b.drag_N && a.bending_mass_kg < b.bending_mass_kg;
const duel = { on: false, won: false, rival: null, key: null, pulls: 0, level: (() => { try { return clamp(Math.floor(+localStorage.getItem('wing-duel')) || 0, 0, FIELD.length); } catch { return 0; } })() };
function pickRival() {
  const ok = S.study.filter(r => r.feasible && !r.linear_extrapolation), best = ok.filter(r => r.pareto), start = S.r;
  // how many wings beat it, and it should be a wing that yours does not beat yet
  const pool = ok.filter(r => !r.pareto && best.some(q => beats(q, r)) && !(start.eta_cl_max <= LIM && beats(start, r))).map(r => ({ r, n: ok.reduce((n, q) => n + beats(q, r), 0) }));
  const want = FIELD[Math.min(duel.level, FIELD.length - 1)]; pool.sort((a, b) => Math.abs(a.n - want) - Math.abs(b.n - want)); return pool[0]?.r ?? null;
}
function newRound() {
  if (!studyCurrent() || !S.r) return; if (duel.level >= FIELD.length) duel.level = 0;
  Object.assign(duel, { rival: pickRival(), key: S.studyKey, pulls: 0, won: false }); duel.on = !!duel.rival; report();
}
function race() {
  if (duel.on && (S.studyState !== 'done' || duel.key !== condKey(S.cond))) duel.on = false;                          // another flight: the old rival no longer counts
  const r = S.r, q = duel.rival, go = $('duelGo'), n = Math.min(duel.level + 1, FIELD.length); go.disabled = S.studyState !== 'done';
  $('panel').classList.toggle('racing', duel.on); $('yours').classList.toggle('racing', duel.on);
  if (!duel.on) { go.hidden = false; go.textContent = duel.level >= FIELD.length ? 'Race all six again' : duel.level ? `Race rival ${n} of ${FIELD.length}` : 'Race a rival wing'; $('duelSay').textContent = duel.level >= FIELD.length ? 'You beat all six rivals.' : 'Beat it on drag and on material at once.'; $('duelWants').innerHTML = ''; return; }
  const wants = [[r.drag_N < q.drag_N, `Drag under ${fmt(q.drag_N)} N`], [r.bending_mass_kg < q.bending_mass_kg, `Material under ${fmt(q.bending_mass_kg, 1)} kg`], [r.eta_cl_max <= LIM && r.linear_extrapolation !== 1, 'Inside the 70% guideline']];
  if (!duel.won && wants.every(w => w[0])) { duel.won = true; duel.at = duel.pulls; duel.level++; try { localStorage.setItem('wing-duel', duel.level); } catch { /* private window: not kept */ } }
  $('duelWants').innerHTML = wants.map(([ok, t]) => `<li class="${ok ? 'ok' : ''}">${t}</li>`).join(''); go.hidden = !duel.won;
  const c = duel.at ? ` after ${duel.at} change${duel.at > 1 ? 's' : ''}` : '';
  if (duel.won) { go.textContent = duel.level >= FIELD.length ? 'Race all six again' : 'Next rival'; $('duelSay').textContent = duel.level >= FIELD.length ? `That was the last one${c}.` : `Rival ${duel.level} beaten${c}.`; }
  else $('duelSay').textContent = `Rival ${n} of ${FIELD.length}${has3d ? ', the dashed outline' : ''}.`;
}
$('duelGo').onclick = newRound;
$('designSliders').addEventListener('change', () => { duel.pulls++; });

// ---- the chart: every wing at its drag and its material ----
const grid = KEYS.reduce((all, k) => all.flatMap(d => CONFIG.grid[k].map(v => ({ ...d, [k]: v }))), [{}]);
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return p * [1, 2, 2.5, 5, 10].find(m => m * p >= v * 0.999); };
let ax = null, box = null, hover = -1;
function axes() {
  const rows = S.study; if (!rows) { ax = null; return; }
  const top = $('all').querySelector('.top').offsetHeight, low = $('picks').offsetHeight, pad = parseFloat(getComputedStyle($('all').querySelector('.pin')).paddingTop), big = W > 760;
  box = { x: big ? 96 : 44, y: pad + top + (big ? 26 : 34), w: W - (big ? 160 : 62) }; box.h = innerHeight - pad - low - (big ? 62 : 58) - box.y;
  const one = (k, px, want) => { const v = rows.map(r => r[k]), lo = Math.min(...v), hi = Math.max(...v), gap = 0.05 * (hi - lo || 1), st = nice((hi - lo + 2 * gap) / Math.max(2, Math.round(px / want))); return { a: lo - gap, b: hi + gap, st }; };
  ax = { x: one('drag_N', box.w, big ? 150 : 90), y: one('bending_mass_kg', box.h, big ? 80 : 70) };
}
const X = v => box.x + (v - ax.x.a) / (ax.x.b - ax.x.a) * box.w, Y = v => box.y + box.h - (v - ax.y.a) / (ax.y.b - ax.y.a) * box.h;
function placeAll() {
  axes(); const sw = studio.swarm;
  if (ax && sw) S.study.forEach((r, i) => sw.place(i, X(r.drag_N), Y(r.bending_mass_kg), r.pareto ? 2 : r.feasible ? 1 : 0));
  if (sw) { sw.mat.uniforms.area.value = S.cond.S; sw.mat.uniforms.k.value = (W > 760 ? 1.5 : 0.95) * Math.sqrt(25 / S.cond.S); }
  drawChart();
}
function drawChart() {
  const svg = $('axes'), r = S.r; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); const sw = studio.swarm;
  if (!ax) { svg.innerHTML = ''; if (sw) { sw.at.kind.setX(1350, -1); sw.done(); } return flat(); }
  const o = [], base = box.y + box.h;
  for (let v = Math.ceil(ax.x.a / ax.x.st) * ax.x.st; v <= ax.x.b; v += ax.x.st) o.push(`<path class="grid" d="M${X(v)} ${box.y}V${base}"/><text x="${X(v)}" y="${base + 20}" text-anchor="middle">${fmt(v)}</text>`);
  for (let v = Math.ceil(ax.y.a / ax.y.st) * ax.y.st; v <= ax.y.b; v += ax.y.st) o.push(`<path class="grid" d="M${box.x} ${Y(v)}H${box.x + box.w}"/><text x="${box.x - 8}" y="${Y(v) + 5}" text-anchor="end">${fmt(v)}</text>`);
  o.push(`<text x="${W > 760 ? box.x - 40 : 12}" y="${box.y - 12}">Bending material, kg</text><text x="${box.x + box.w}" y="${base + 42}" text-anchor="end">Cruise drag, newtons</text>`);
  if (r) {
    const x = clamp(X(r.drag_N), box.x, box.x + box.w), y = clamp(Y(r.bending_mass_kg), box.y, base), off = Math.abs(x - X(r.drag_N)) + Math.abs(y - Y(r.bending_mass_kg)) > 1, right = x < box.x + box.w * 0.7;
    if (sw) { sw.place(1350, x, y, 3, S.design); sw.done(); }
    o.push(`<text x="${x + (right ? 1 : -1) * (r.b_m * (W > 760 ? 1.6 : 1) + 8)}" y="${y + 5}" text-anchor="${right ? 'start' : 'end'}" style="font-size:17px;font-weight:800;paint-order:stroke;stroke:#f4f6f7;stroke-width:6px">${off ? 'Your wing, off the chart' : 'Your wing'}</text>`);
  }
  svg.innerHTML = o.join(''); flat();
}
function flat(mine = part('yours') > -0.12) {                                                      // the same chart without WebGL
  if (has3d) return; const c = $('flat'), g = c.getContext('2d'), k = 1.5; c.width = W; c.height = H; if (!ax && !mine) return;
  const wing = (d, x, y, k) => { const w = makeWing(d, S.cond), h = w.b / 2, m = w.c_root / 2; g.beginPath(); [[-h, w.x_le(h)], [0, 0], [h, w.x_le(h)], [h, w.x_le(h) + w.chord(h)], [0, w.c_root], [-h, w.x_le(h) + w.chord(h)]].forEach(([s, a], i) => g[i ? 'lineTo' : 'moveTo'](x + s * k, y + (a - m) * k)); g.fill(); };
  if (mine) { g.fillStyle = '#22272d'; return wing(S.design, W / 2, H * 0.4, W * 0.8 / 20 * Math.sqrt(25 / S.cond.S)); }
  for (const [kind, col] of [[r => !r.feasible, '#c2c8ce'], [r => r.feasible && !r.pareto, '#707b87'], [r => r.pareto, '#00794c']]) { g.fillStyle = col; S.study.filter(kind).forEach(r => wing(r, X(r.drag_N), Y(r.bending_mass_kg), k)); }
  if (S.r) { g.fillStyle = '#14171a'; wing(S.design, clamp(X(S.r.drag_N), box.x, box.x + box.w), clamp(Y(S.r.bending_mass_kg), box.y, box.y + box.h), 2 * k); }
}
const near = (x, y, max) => { let best = -1, d = max; if (ax) S.study.forEach((r, i) => { const m = Math.hypot((X(r.drag_N) - x) / 1.5, Y(r.bending_mass_kg) - y) - (r.pareto ? 4 : 0); if (m < d) { d = m; best = i; } }); return best; };

// ---- the scroll: where the camera stands along the page ----
const spot = {}, hand = { az: 0, el: 0, v: 0, on: false }, caps = [...document.querySelectorAll('.cap')], stretch = new Map();
let side = null, views = [], pos = scrollY, before = performance.now(), shapeOf = '', solved = 0, landed = 0;
function measure() {
  W = $('stage').clientWidth; H = $('stage').clientHeight; studio.size(W, H); if (studio.swarm) studio.swarm.form(grid);
  for (const s of document.querySelectorAll('main > section')) spot[s.id] = [s.offsetTop, s.offsetTop + s.offsetHeight - innerHeight];
  placeAll(); aim();
}
function aim() {
  const big = W > 760, area = Math.sqrt(S.cond.S / 25), at = (id, f) => mix(...spot[id], f), max = 18.7 * area, V = (y, az, el, wide, tall, ox, oy, o = {}) => ({ y, az, el, wide, tall, ox, oy, x: 0, roll: 0, tint: 0, load: 0, air: 0, wing: 1, swarm: 0, ...o });
  const top = [0, big ? 40 : 52, max * (big ? 1.12 : 1.06), max * 0.42, 0, big ? -0.02 : 0.02], wake = big ? [152, 17, max * 1.05, max * 0.6, 0, -0.2] : [158, 24, max * 0.9, max * 0.6, 0, -0.06], lift = [big ? 24 : 16, 26, max * (big ? 1.02 : 0.98), max * 0.6, 0, big ? -0.1 : -0.02];
  views = [V(0, big ? 58 : 48, 13, max * (big ? 0.6 : 0.5), max * 0.4, big ? 0.34 : 0, big ? -0.26 : -0.12, { roll: big ? -9 : -14 }), V(at('span', 0.02), ...top), V(at('span', 0.94), ...top),
    V(at('air', 0.08), ...wake, { air: 1 }), V(at('air', 0.42), wake[0] + 40, wake[1], ...wake.slice(2), { air: 1 }), V(at('air', 0.62), ...lift, { tint: 1, load: 1 }), V(at('air', 0.95), lift[0] - 45, ...lift.slice(1), { tint: 1, load: 1 }),
    V(at('all', 0), 0, 64, max * 5, max, 0, 0, { wing: 0, swarm: 1 }), V(at('all', 0.98), 0, 64, max * 5, max, 0, 0, { wing: 0, swarm: 1 }),
    V(at('yours', 0.1), 0, 78, max * (big ? 1.32 : 1.16), max * (big ? 0.8 : 0.6), 0, big ? 0.1 : 0.12), V(at('yours', 1), 0, 78, max * (big ? 1.32 : 1.16), max * (big ? 0.8 : 0.6), 0, big ? 0.1 : 0.12)];
}
function viewAt(y) {
  if (y <= views[0].y) return { ...views[0] };
  for (let i = 1; i < views.length; i++) if (y <= views[i].y) { const a = views[i - 1], b = views[i], t = ease((y - a.y) / Math.max(1, b.y - a.y)), v = {}; for (const k in a) v[k] = mix(a[k], b[k], t); return v; }
  return { ...views.at(-1) };
}
const part = (id, y = pos) => (y - spot[id][0]) / Math.max(1, spot[id][1] - spot[id][0]);
const inChart = () => part('all') > 0.3 && part('all') < 1.05 && ax;
cv.onpointerdown = e => { hand.down = [e.clientX, e.clientY]; if (inChart()) return; hand.on = true; hand.x = e.clientX; hand.y = e.clientY; cv.setPointerCapture(e.pointerId); };
cv.onpointermove = e => {
  if (hand.on) { hand.v = (e.clientX - hand.x) * 0.3; hand.az -= hand.v; hand.el = clamp(hand.el + (e.clientY - hand.y) * 0.2, -40, 60); hand.x = e.clientX; hand.y = e.clientY; return; }
  hover = inChart() ? near(e.clientX, e.clientY, 16) : -1; cv.classList.toggle('pick', hover >= 0);
};
cv.onpointerup = cv.onpointercancel = e => { hand.on = false; if (e.type === 'pointerup' && inChart() && hand.down && Math.hypot(e.clientX - hand.down[0], e.clientY - hand.down[1]) < 8) { const i = near(e.clientX, e.clientY, e.pointerType === 'touch' ? 30 : 18); if (i >= 0) setDesign(S.study[i]); } };
cv.onpointerleave = () => { hover = -1; };

// the green corners: front tip corner for span and sweep, rear one for span and taper
const corner = k => { const w = S.r._wing, h = w.b / 2; return studio.screen(studio.spots.limit.clone().set(-h, 0, -(w.x_le(h) + (k === 'rear' ? w.chord(h) : 0)))); };
for (const g of document.querySelectorAll('#grips i')) {
  g.onpointerdown = e => { e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add('on'); const p = corner(g.dataset.g); g.off = [e.clientX - p[0], e.clientY - p[1]]; };
  g.onpointerup = g.onpointercancel = () => { if (g.classList.contains('on')) duel.pulls++; g.classList.remove('on'); };
  g.onpointermove = e => {
    if (!g.classList.contains('on')) return; const q = studio.pointer(e.clientX - g.off[0], e.clientY - g.off[1]); if (!q) return;
    const d = S.design, area = S.cond.S, s = Math.max(1, Math.abs(q[0])), cl = (k, v) => { const [, , lo, hi, st] = SL[k]; return +(Math.round(clamp(v, lo, hi) / st) * st).toFixed(3); }, AR = cl('AR', (2 * s) ** 2 / area), b = Math.sqrt(AR * area);
    if (g.dataset.g === 'tip') { const cr = 2 * area / (b * (1 + d.taper)); return setDesign({ ...d, AR, sweep_deg: cl('sweep_deg', Math.atan((q[1] - 0.25 * cr * (1 - d.taper)) / (b / 2)) * 180 / Math.PI) }); }
    let best = d.taper, err = 1e9; for (let t = 0.1; t <= 1.0001; t += 0.01) { const w = makeWing({ ...d, AR, taper: t }, S.cond), m = Math.abs(w.x_le(b / 2) + w.chord(b / 2) - q[1]); if (m < err) { err = m; best = t; } }
    setDesign({ ...d, AR, taper: cl('taper', best) });
  };
}

// one wing stretched by the scroll, with its own solved numbers
const start = { AR: 6, taper: 0.4, sweep_deg: 0, twist_deg: -2 };
const solvedAt = AR => { const k = AR.toFixed(1); if (!stretch.has(k)) stretch.set(k, evaluate({ ...start, AR: +k }, S.cond, CONFIG.mesh)); return stretch.get(k); };
let told = '';
function figures(AR) {
  const k = AR.toFixed(1); if (k === told) return; told = k;
  const r = solvedAt(AR), r0 = solvedAt(6), pc = (a, b) => { const p = Math.round(100 * (a / b - 1)); return p ? `${Math.abs(p)}% ${p > 0 ? 'more' : 'less'}` : ''; };
  for (const [id, v, u] of [['b', fmt(r.b_m, 1), 'm'], ['d', fmt(r.drag_N), 'N'], ['m', fmt(r.bending_mass_kg), 'kg']]) $('f_' + id).innerHTML = `${v}<small>${u}</small>`;
  $('g_b').textContent = pc(r.b_m, r0.b_m); $('g_d').textContent = pc(r.drag_N, r0.drag_N); $('g_m').textContent = pc(r.bending_mass_kg, r0.bending_mass_kg);
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - before) / 1000); before = now;
  pos = calm ? scrollY : pos + (scrollY - pos) * (1 - Math.exp(-dt * 8)); if (Math.abs(scrollY - pos) < 0.3) pos = scrollY;
  if (!hand.on) { hand.az -= hand.v; hand.v *= Math.exp(-dt * 4); hand.az *= Math.exp(-dt * 0.3); hand.el *= Math.exp(-dt * 0.5); }
  if (S.dirty && now - solved > 40) { S.dirty = false; solved = now; solve(); aim(); }
  const sp = part('span'), air = part('air'), all = part('all'), mine = part('yours');
  figures(mix(6, 14, clamp((sp - 0.12) / 0.8)));
  caps[0].style.opacity = clamp(Math.min((air - 0.03) / 0.07, (0.44 - air) / 0.06)); caps[1].style.opacity = caps[2].style.opacity = clamp(Math.min((air - 0.56) / 0.06, 1 - (pos - spot.air[1]) / (0.4 * H)));
  const want = ax ? clamp((all - 0.06) / 0.34) : 0; landed = calm ? want : landed + (want - landed) * (1 - Math.exp(-dt * 5)); if (studio.swarm) { studio.swarm.t = landed; studio.swarm.mat.uniforms.hover.value = hover; }
  const leave = clamp(1 - (pos - spot.all[1]) / (0.35 * H)); $('axes').style.opacity = (has3d ? clamp((landed - 0.75) / 0.25) : clamp((all + 0.1) / 0.1)) * leave; $('flat').style.opacity = clamp((all + 0.1) / 0.1);
  if (!has3d) { if (side !== mine > -0.12) { side = mine > -0.12; flat(side); } return; }
  if (pos > spot.more[0] + 4) return;                                   // the dark section covers the picture
  // which wing stands in the studio
  if (air < -0.05) { const a = calm ? 1 : clamp(1 - (0.12 - sp) * 6), d = { ...start, AR: mix(6, 14, clamp((sp - 0.12) / 0.8)) }, back = mix(9, d.AR, clamp(a)), key = 's' + back.toFixed(3); if (shapeOf !== key) { studio.shape(makeWing({ ...d, AR: back }, S.cond)); shapeOf = key; } }
  else if (shapeOf !== 'mine' && S.r) { studio.shape(S.r._wing); shapeOf = 'mine'; }
  const v = viewAt(pos); v.az += hand.az; v.el = clamp(v.el + hand.el, -25, 89);
  if (mine > 0) { v.tint = Math.max(v.tint, S.look === 'lift' ? 1 : 0); v.load = v.tint; v.air = S.look === 'air' ? 1 : v.air; }
  studio.show(v, dt, now);
  const tag = clamp(Math.min(v.tint, caps[1].style.opacity)); $('tags').style.opacity = tag;
  if (tag > 0 && studio.spots) for (const [id, p, dy] of [['tagPeak', studio.spots.peak, -44], ['tagLoad', studio.spots.load, -40]]) { const [x, y] = studio.screen(p), w = $(id).offsetWidth; $(id).style.transform = `translate(${clamp(x - w / 2, 8, W - w - 8)}px,${y + dy}px)`; }
  const g = clamp(Math.min((mine + 0.05) / 0.12, 1)) * (has3d ? 1 : 0); $('grips').style.opacity = g; $('grips').classList.toggle('live', g > 0.5);
  $('ghost').style.opacity = duel.on ? g : 0;
  if (g > 0 && duel.on) {                                               // the rival's outline, laid over your wing
    const w = duel.shape?.r === duel.rival ? duel.shape.w : (duel.shape = { r: duel.rival, w: makeWing(duel.rival, S.cond) }).w, h = w.b / 2, at = (s, x) => studio.screen(studio.spots.limit.clone().set(s, 0, -x)).slice(0, 2).map(q => q.toFixed(1)).join(' ');
    $('ghost').firstElementChild.setAttribute('d', `M${[[-h, w.x_le(h)], [0, 0], [h, w.x_le(h)], [h, w.x_le(h) + w.chord(h)], [0, w.c_root], [-h, w.x_le(h) + w.chord(h)]].map(q => at(...q)).join('L')}Z`);
  }
  if (g > 0) { const a = corner('tip'), b = corner('rear'), gap = Math.max(0, 34 - Math.abs(a[1] - b[1])) / 2, s = Math.sign(b[1] - a[1]) || 1; document.querySelectorAll('#grips i').forEach((e, i) => { const p = i ? b : a; e.style.transform = `translate(${p[0]}px,${p[1] + (i ? 1 : -1) * s * gap}px)`; }); }
}
const n = grid.length; $('intro').textContent = `${fmt(n)} wings, all for the same ${fmt(S.cond.mass_kg)} kg aircraft. Scroll to see what changes.`;
measure(); solve(); S.dirty = false; aim(); runStudy(); addEventListener('resize', measure); document.fonts?.ready.then(measure);
document.querySelector('.go').onclick = e => { e.preventDefault(); scrollTo({ top: mix(...spot.yours, 0.5), behavior: calm ? 'auto' : 'smooth' }); };
requestAnimationFrame(frame);
window.__app = { S, at: spot };
