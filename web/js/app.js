// Interactive 3D wing trade-study explorer.
// Every number shown comes from wing.js (the validated VLM / drag / structure port); the flow
// particles use the same vortex solution with a smoothed vortex core, for illustration only.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { evaluate, atLimits } from "./wing.js";
import { Chart, outline } from "./chart.js";
import { CONFIG } from "./config.js";

const $ = id => document.getElementById(id);
const LIM = CONFIG.constraints.eta_cl_peak_max;
const MESH = CONFIG.mesh;
const S = {
  design: { AR: 9, taper: 0.4, sweep_deg: 0, twist_deg: -2 },
  cond: { ...CONFIG.condition },
  clView: CONFIG.condition.CL_stall_check,
  show: { flow: true, sheet: true, load: true },
  r: null, study: null, studyState: "initial", dirty: true, framed: false,
};

// ------------------------------------------------------------------ helpers
// body axes (x aft, y starboard, z up) -> three.js (right-handed, y up)
const V3 = (x, y, z) => new THREE.Vector3(-y, z, -x);
const push3 = (arr, x, y, z) => arr.push(-y, z, -x);
const fmt = (v, d) => Number.isFinite(v) ? v.toFixed(d) : "--";
const COL = { lo: new THREE.Color("#2f7fd9"), mid: new THREE.Color("#d9dde3"), hi: new THREE.Color("#ea6a2a") };
function divColor(ratio) {                       // local cl / wing CL: blue below, orange above
  const t = Math.max(-1, Math.min(1, (ratio - 1) / 0.35));
  return t < 0 ? COL.mid.clone().lerp(COL.lo, -t) : COL.mid.clone().lerp(COL.hi, t);
}
// main-view labels: HTML tags above a 3D anchor, joined by a short leader line
const tagsEl = $("tags"), tagSvg = tagsEl.querySelector("svg"), SVGNS = "http://www.w3.org/2000/svg";
let tags = [];
function clearTags() { tags.forEach(t => { t.el.remove(); t.line.remove(); t.dot.remove(); }); tags = []; }
function addTag(obj, at, title, sub, color, lift = 34) {
  const el = document.createElement("div"); el.className = "tag";
  el.innerHTML = `<b>${color ? `<i style="background:${color}"></i>` : ""}${title}</b>${sub ? `<span>${sub}</span>` : ""}`;
  tagsEl.appendChild(el);
  const line = document.createElementNS(SVGNS, "line"), dot = document.createElementNS(SVGNS, "circle"); dot.setAttribute("r", "2.5");
  tagSvg.append(line, dot); tags.push({ el, line, dot, obj, at: at.clone(), lift });
}
const _tv = new THREE.Vector3();
function layoutTags() {
  const w = canvas.clientWidth, h = canvas.clientHeight, placed = [];
  for (const t of tags) {
    _tv.copy(t.at); t.obj.localToWorld(_tv); _tv.project(camera);
    const vis = _tv.z < 1 && Math.abs(_tv.x) < 1.05 && Math.abs(_tv.y) < 1.05;
    [t.el, t.line, t.dot].forEach(e => e.style.display = vis ? "" : "none"); if (!vis) continue;
    if (!t.w) { t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; }
    const x = (_tv.x * 0.5 + 0.5) * w, y = (-_tv.y * 0.5 + 0.5) * h;
    let ty = y - t.lift;                           // lift the tag until it clears the ones already placed
    for (let moved = true, n = 0; moved && n < 8; n++) {
      moved = false;
      for (const q of placed) if (Math.abs(q.x - x) < (q.w + t.w) / 2 + 4 && ty > q.ty - q.h - 4 && ty - t.h < q.ty + 4) { ty = q.ty - q.h - 6; moved = true; }
    }
    placed.push({ x, ty, w: t.w, h: t.h });
    t.el.style.left = x + "px"; t.el.style.top = ty + "px";
    t.line.setAttribute("x1", x); t.line.setAttribute("y1", y); t.line.setAttribute("x2", x); t.line.setAttribute("y2", ty);
    t.dot.setAttribute("cx", x); t.dot.setAttribute("cy", y);
  }
}
function disposeTree(o) {
  o.traverse(n => { n.geometry?.dispose(); const m = n.material; if (m) [m].flat().forEach(x => { x.map?.dispose(); x.dispose(); }); });
}
const naca = (s, t) => 5 * t * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4);

// ------------------------------------------------------------------ main 3D view
const canvas = $("view");
let renderer = null;                                          // stays null without WebGL: the numbers still work
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
} catch { $("no3d").hidden = false; $("tags").hidden = true; }
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 6000);
// the scene sits on the page's own paper: fading lines fade to this colour
const PAPER = new THREE.Color("#fafcf7"), GREEN = new THREE.Color("#17442f");
const fade = s => PAPER.clone().lerp(GREEN, s);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.enableZoom = false;       // the wheel scrolls the page
const bodyFrame = new THREE.Group(); scene.add(bodyFrame);       // rotated by the cruise angle of attack
let dyn = new THREE.Group(); bodyFrame.add(dyn);

// ------------------------------------------------------------------ wing + overlays
function build() {
  const r = evaluate(S.design, S.cond, MESH, true);
  S.r = r;
  const w = r._wing, sol = r._sol, m = sol.mesh, b = w.b;
  bodyFrame.remove(dyn); disposeTree(dyn); clearTags(); dyn = new THREE.Group(); bodyFrame.add(dyn);

  // local cl at the viewing CL
  const aV = sol.alphaForCL(S.clView), Gv = sol.stripGamma(aV);
  const cl = Array.from(Gv, (g, k) => 2 * g / m.chord_mid[k]);
  let pk = 0; m.y_mid.forEach((y, k) => { if (y > 0 && cl[k] > cl[pk]) pk = k; });
  if (!(m.y_mid[pk] > 0)) pk = m.y_mid.findIndex(y => y > 0);
  const etaPk = m.y_mid[pk] / (0.5 * b);
  S.view = { etaPk, clPk: cl[pk] };
  const clEdge = m.y_edges.map((_, i) => i === 0 ? cl[0] : i === m.n_span ? cl[m.n_span - 1] : 0.5 * (cl[i - 1] + cl[i]));

  // surface: NACA 4-digit symmetric section of the chosen t/c at every lattice strip edge
  const NA = 22, sArr = Array.from({ length: NA + 1 }, (_, k) => 0.5 * (1 - Math.cos(Math.PI * k / NA)));
  const ring = []; for (let k = NA; k >= 0; k--) ring.push([sArr[k], 1]); for (let k = 1; k <= NA; k++) ring.push([sArr[k], -1]);
  const nr = ring.length, pos = [], col = [], idx = [];
  const section = (y, s, side) => {
    const c = w.chord(y), th = w.twist(y), dx = (s - 0.25) * c, dz = side * naca(s, w.t_c) * c;
    return [w.x_le(y) + 0.25 * c + dx * Math.cos(th) + dz * Math.sin(th), y, dz * Math.cos(th) - dx * Math.sin(th)];
  };
  m.y_edges.forEach((y, i) => {
    const cc = divColor(clEdge[i] / S.clView);
    for (const [s, side] of ring) { const p = section(y, s, side); push3(pos, ...p); col.push(cc.r, cc.g, cc.b); }
  });
  const ne = m.y_edges.length;
  for (let i = 0; i < ne - 1; i++) for (let k = 0; k < nr - 1; k++) {
    const a = i * nr + k, c2 = a + nr; idx.push(a, c2, a + 1, a + 1, c2, c2 + 1);
  }
  for (const [i, flip] of [[0, false], [ne - 1, true]]) {      // tip caps
    const base = i * nr, cIdx = pos.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < nr; k++) { cx += pos[3 * (base + k)]; cy += pos[3 * (base + k) + 1]; cz += pos[3 * (base + k) + 2]; }
    pos.push(cx / nr, cy / nr, cz / nr); col.push(col[3 * base], col[3 * base + 1], col[3 * base + 2]);
    for (let k = 0; k < nr - 1; k++) flip ? idx.push(cIdx, base + k + 1, base + k) : idx.push(cIdx, base + k, base + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  dyn.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));

  // lattice lines (the actual panels), faint, on the upper surface
  const lat = [];
  const up = (y, s) => section(y, s, 1).map((v, j) => j === 2 ? v + 0.002 * b : v);
  m.y_edges.forEach(y => { push3(lat, ...up(y, 0)); push3(lat, ...up(y, 1)); });
  for (let i = 0; i <= m.n_chord; i++) for (let j = 0; j < ne - 1; j++) {
    const s = Math.min(Math.max(i / m.n_chord, 0.0), 1); push3(lat, ...up(m.y_edges[j], s)); push3(lat, ...up(m.y_edges[j + 1], s));
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lat, 3));
  dyn.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x17442f, transparent: true, opacity: 0.35 })));

  // stall-progression guideline at 2y/b = +-LIM, and the cl peak
  const hz = 0.004 * b;
  for (const sg of [-1, 1]) {
    const y = sg * LIM * 0.5 * b, pts = [];
    for (let k = 0; k <= 12; k++) { const p = up(y, k / 12); push3(pts, p[0], p[1], p[2] + hz); }
    const lgm = new THREE.BufferGeometry(); lgm.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const line = new THREE.Line(lgm, new THREE.LineDashedMaterial({ color: 0x17442f, dashSize: 0.03 * b, gapSize: 0.02 * b }));
    line.computeLineDistances(); dyn.add(line);
    const yp = sg * etaPk * 0.5 * b, ok = etaPk <= LIM, top = up(yp, 0.35);
    const pg = new THREE.BufferGeometry().setFromPoints([V3(top[0], top[1], top[2]), V3(top[0], top[1], top[2] + 0.07 * b)]);
    dyn.add(new THREE.Line(pg, new THREE.LineBasicMaterial({ color: ok ? 0x17442f : 0xc8102e })));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.008 * b, 0.022 * b, 16), new THREE.MeshBasicMaterial({ color: ok ? 0x17442f : 0xc8102e }));
    cone.position.copy(V3(top[0], top[1], top[2] + 0.011 * b)); dyn.add(cone);
    if (sg > 0) {
      addTag(dyn, V3(top[0], top[1], top[2] + 0.07 * b), `Lift peaks here, cl ${fmt(cl[pk], 2)}`, `${fmt(etaPk * 100, 0)} % of the half-span`, null, 18);
      const t = up(y, 1); addTag(dyn, V3(t[0], t[1], t[2]), `${LIM * 100} % guideline`, "", null, 26);
    }
  }

  // span loading at the manoeuvre load factor, with the elliptic loading of the same lift
  if (S.show.load) {
    const l = r._loadN, lmax = Math.max(...l), H = 0.22 * b / lmax, curve = [], drops = [];
    const Ltot = S.cond.n_load * S.cond.mass_kg * 9.80665, l0 = 4 * Ltot / (Math.PI * b), ell = [];
    m.y_mid.forEach((y, k) => {
      const xq = w.x_le(y) + 0.25 * w.chord(y), z0 = 0.06 * w.chord(y);
      push3(curve, xq, y, z0 + l[k] * H);
      if (k % 2 === 0) { push3(drops, xq, y, z0); push3(drops, xq, y, z0 + l[k] * H); }
    });
    for (let k = 0; k <= 80; k++) {
      const y = -0.5 * b + b * k / 80, xq = w.x_le(y) + 0.25 * w.chord(y);
      push3(ell, xq, y, 0.06 * w.chord(y) + l0 * Math.sqrt(Math.max(0, 1 - (2 * y / b) ** 2)) * H);
    }
    const mk = (arr, Ctor, mat) => { const gg = new THREE.BufferGeometry(); gg.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3)); const o = new Ctor(gg, mat); dyn.add(o); return o; };
    mk(curve, THREE.Line, new THREE.LineBasicMaterial({ color: 0x1f6fb5 }));
    mk(drops, THREE.LineSegments, new THREE.LineBasicMaterial({ color: 0x1f6fb5, transparent: true, opacity: 0.35 }));
    mk(ell, THREE.Line, new THREE.LineDashedMaterial({ color: 0x7b4bb3, dashSize: 0.02 * b, gapSize: 0.015 * b })).computeLineDistances();
    const kq = Math.floor(m.n_span / 2);
    addTag(dyn, V3(w.x_le(0) + 0.25 * w.c_root, 0, 0.06 * w.c_root + l[kq] * H), `${fmt(l[kq] / 1000, 1)} kN per metre`, `at the root, pulling ${fmt(S.cond.n_load, 1)} g`, null, 22);
  }

  // trailing vortex sheet (planar wake): one filament per strip edge, brightness = shed strength
  if (S.show.sheet) {
    const Gs = r._cruiseGs, pad = [0, ...Gs, 0], dG = pad.slice(1).map((v, k) => Math.abs(v - pad[k]));
    const mx = Math.max(...dG), sp = [], sc = [];
    m.y_edges.forEach((y, k) => {
      const xt = w.x_le(y) + w.chord(y), s = Math.pow(dG[k] / mx, 0.6);
      push3(sp, xt, y, 0); push3(sp, xt + 1.6 * b, y, 0);
      const near = fade(0.75 * s), end = fade(0.04 * s); sc.push(near.r, near.g, near.b, end.r, end.g, end.b);
    });
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3)); gg.setAttribute("color", new THREE.Float32BufferAttribute(sc, 3));
    dyn.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ vertexColors: true })));
  }

  bodyFrame.rotation.x = -r._alpha;              // show the wing at its cruise angle of attack
  flow.setup(r);
  if (!S.framed) frame();
  updatePanel();
  chart.you = r; drawPlan(); redraw();
}

function frame() {
  const w = S.r._wing, b = w.b;
  const xc = 0.5 * (w.x_le(0.5 * b) + w.chord(0.5 * b)) * 0.5 + 0.25 * w.c_root;
  const far = Math.min(3, Math.max(0.72, 1.5 * canvas.clientHeight / canvas.clientWidth - 0.55));   // a tall, narrow screen needs more distance to show the whole span
  controls.target.copy(V3(xc, 0, 0));
  camera.position.copy(V3(xc - 1.75 * b * far, -1.15 * b * far, 1.0 * b * far));
  S.framed = true;
}

// ------------------------------------------------------------------ flow particles
// Advected through the VLM vortex system at cruise (strips lumped into one horseshoe each,
// Rankine-type core of radius delta to keep speeds finite). Illustrative only.
const flow = (() => {
  const N = 420, T = 10;
  const P = new Float32Array(N * 3), trail = new Float32Array(N * T * 3), age = new Float32Array(N);
  const segPos = new Float32Array(N * (T - 1) * 6), segCol = new Float32Array(N * (T - 1) * 6);
  for (let i = 0; i < N; i++) for (let t = 0; t < T - 1; t++) {
    const a = 1 - t / (T - 1), o = (i * (T - 1) + t) * 6;
    const p = fade(0.6 * a), q = fade(0.6 * (a - 1 / (T - 1))); segCol.set([p.r, p.g, p.b, q.r, q.g, q.b], o);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(segPos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("color", new THREE.BufferAttribute(segCol, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
  lines.frustumCulled = false; bodyFrame.add(lines);
  let A = [], B = [], G = [], ca = 1, sa = 0, b = 10, d2 = 0.01, xmax = 20, x0 = -5;

  function seed(i, anyX) {
    const tip = Math.random() < 0.5, ys = tip ? (0.38 + 0.16 * Math.random()) * b * (Math.random() < 0.5 ? -1 : 1) : (Math.random() - 0.5) * 1.3 * b;
    const x = anyX ? x0 + Math.random() * (xmax - x0) : x0 + Math.random() * 0.05 * b;
    const z = (Math.random() - 0.5) * 0.09 * b + x * sa / ca;    // on the free-stream line through the wing plane
    P[3 * i] = x; P[3 * i + 1] = ys; P[3 * i + 2] = z;
    for (let t = 0; t < T; t++) trail.set([P[3 * i], P[3 * i + 1], P[3 * i + 2]], (i * T + t) * 3);
    age[i] = 0;
  }
  function vel(x, y, z, out) {
    out[0] = ca; out[1] = 0; out[2] = sa;
    for (let j = 0; j < G.length; j++) {
      const g = G[j], a = A[j], bb = B[j];
      // bound segment a -> bb
      const r1x = x - a[0], r1y = y - a[1], r1z = z - a[2], r2x = x - bb[0], r2y = y - bb[1], r2z = z - bb[2];
      const cx = r1y * r2z - r1z * r2y, cy = r1z * r2x - r1x * r2z, cz = r1x * r2y - r1y * r2x;
      const r0x = bb[0] - a[0], r0y = bb[1] - a[1], r0z = bb[2] - a[2], l0 = r0x * r0x + r0y * r0y + r0z * r0z;
      const n1 = Math.hypot(r1x, r1y, r1z) + 1e-9, n2 = Math.hypot(r2x, r2y, r2z) + 1e-9;
      const dot = r0x * (r1x / n1 - r2x / n2) + r0y * (r1y / n1 - r2y / n2) + r0z * (r1z / n1 - r2z / n2);
      let k = g * dot / (4 * Math.PI * (cx * cx + cy * cy + cz * cz + d2 * l0));
      out[0] += cx * k; out[1] += cy * k; out[2] += cz * k;
      // trailing legs (inf -> a reversed, bb -> inf), along +x
      for (const [p, s] of [[a, -1], [bb, 1]]) {
        const rx = x - p[0], ry = y - p[1], rz = z - p[2], f = 1 + rx / (Math.hypot(rx, ry, rz) + 1e-9);
        k = s * g * f / (4 * Math.PI * (ry * ry + rz * rz + d2));
        out[1] += -rz * k; out[2] += ry * k;
      }
    }
  }
  const v = [0, 0, 0];
  return {
    lines,
    setup(r) {
      const m = r._sol.mesh, nc = m.n_chord, w = r._wing;
      A = []; B = []; G = Array.from(r._cruiseGs);
      for (let j = 0; j < m.n_span; j++) {
        const a = [0, 0, 0], bb = [0, 0, 0];
        for (let i = 0; i < nc; i++) for (let q = 0; q < 3; q++) { a[q] += m.A[j * nc + i][q] / nc; bb[q] += m.B[j * nc + i][q] / nc; }
        A.push(a); B.push(bb);
      }
      ca = Math.cos(r._alpha); sa = Math.sin(r._alpha); b = w.b; d2 = (0.06 * w.c_root) ** 2;
      x0 = -0.45 * b; xmax = w.x_le(0.5 * b) + w.chord(0.5 * b) + 1.5 * b;
      for (let i = 0; i < N; i++) seed(i, true);
    },
    step(dt) {
      lines.visible = S.show.flow;
      if (!S.show.flow || !G.length) return;
      const U = 0.55 * b, h = Math.min(dt, 0.05) * U;
      for (let i = 0; i < N; i++) {
        let x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2];
        vel(x, y, z, v);                                  // midpoint (RK2) step
        const xm = x + 0.5 * h * v[0], ym = y + 0.5 * h * v[1], zm = z + 0.5 * h * v[2];
        vel(xm, ym, zm, v);
        x += h * v[0]; y += h * v[1]; z += h * v[2];
        P[3 * i] = x; P[3 * i + 1] = y; P[3 * i + 2] = z;
        trail.copyWithin((i * T + 1) * 3, i * T * 3, (i * T + T - 1) * 3);
        trail[i * T * 3] = x; trail[i * T * 3 + 1] = y; trail[i * T * 3 + 2] = z;
        age[i] += dt;
        if (x > xmax || Math.abs(z) > b || !Number.isFinite(x)) seed(i, false);
        for (let t = 0; t < T - 1; t++) {
          const o = (i * (T - 1) + t) * 6, p = (i * T + t) * 3;
          const live = age[i] * U > 0.02 * b * (t + 1);
          for (let q = 0; q < 2; q++) {
            const pp = live ? p + 3 * q : i * T * 3;
            segPos[o + 3 * q] = -trail[pp + 1]; segPos[o + 3 * q + 1] = trail[pp + 2]; segPos[o + 3 * q + 2] = -trail[pp];
          }
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
})();

// ------------------------------------------------------------------ the chart
const chart = new Chart($("chart"), {
  box: () => {                                                 // plot area inside the paper
    const w = $("chart").clientWidth, narrow = innerWidth <= 900, h = narrow ? $("chart").clientHeight : Math.max(600, Math.min(innerHeight, $("chart").clientHeight));
    const x = narrow ? 50 : 78, y = $("head").offsetTop + $("head").offsetHeight + (narrow ? 46 : 52), right = narrow ? 18 : 382 + 34;
    return { x, y, w: w - x - right, h: h - y - 66 };
  },
  pick: r => setDesign(r),
  hover: (r, e) => {
    const tip = $("tip"); tip.hidden = !r; if (!r) return;
    tip.innerHTML = `<b>${fmt(r.drag_N, 0)} N, ${fmt(r.bending_mass_kg, 1)} kg</b><br>Aspect ratio ${r.AR}, taper ${r.taper}, sweep ${r.sweep_deg}&deg;, tip twist ${r.twist_deg}&deg;<br>` +
      (r.pareto ? "On the trade front" : r.feasible ? "Another design beats it on both" : "Misses the loading guideline") + (r.linear_extrapolation ? ", linear model extrapolated" : "") + ". Click to take it.";
    tip.style.left = Math.min(e.clientX + 16, innerWidth - 310) + "px"; tip.style.top = Math.min(e.clientY + 14, innerHeight - 110) + "px";
  },
});
// the chart and the three labels that sit on the front
function redraw() {
  chart.draw();
  const best = bests(), used = chart.youAt ? [[chart.youAt[0] - 60, chart.youAt[0] + (chart.b.w < 500 ? 110 : 170), chart.youAt[1]]] : [];
  for (const [id, r] of [["pLowDrag", best?.low], ["pKnee", best?.knee], ["pLight", best?.light]]) {
    const el = $(id), here = r && S.r && ["AR", "taper", "sweep_deg", "twist_deg"].every(k => S.design[k] === r[k]);
    el.hidden = !r || here; if (el.hidden) continue;
    const x = chart.X(r.drag_N), half = r.b_m * chart.k / 2 + 8, w = el.offsetWidth, end = chart.b.x + chart.b.w;
    let y = chart.Y(r.bending_mass_kg), left = id === "pKnee" ? x - half - w : x + half;
    if (left + w > end + 14) { left = Math.min(x - w / 2, end + 14 - w); y -= 24; }
    if (id === "pKnee" && left < chart.b.x + 4) { left = x + half; }
    const hit = used.find(([a, b, q]) => left < b && left + w > a && Math.abs(q - y) < 30); if (hit) y = hit[2] + (id === "pKnee" ? 32 : -32);
    el.style.left = left + "px"; el.style.top = y + "px";
  }
}

// ------------------------------------------------------------------ your wing, with corners to pull
const plan = $("plan"), PLAN = {};
{
  const mk = (tag, cls) => { const e = document.createElementNS(SVGNS, tag); e.setAttribute("class", cls); plan.appendChild(e); return e; };
  PLAN.dim = mk("path", "dim"); PLAN.edge = mk("path", "edge");
  PLAN.back = mk("rect", ""); PLAN.back.setAttribute("fill", "#fafcf7"); PLAN.text = mk("text", ""); PLAN.text.setAttribute("text-anchor", "middle");
  PLAN.grips = [0, 1, 2, 3, 4, 5].map(i => {
    const c = mk("circle", "grip"); c.setAttribute("r", 8);
    c.addEventListener("pointerdown", e => {
      e.preventDefault(); c.setPointerCapture(e.pointerId); c.classList.add("on");
      const move = ev => {
        const q = plan.getBoundingClientRect(), s = Math.abs((ev.clientX - q.left - q.width / 2) / PLAN.k), aft = (ev.clientY - q.top - PLAN.y0) / PLAN.k;
        const d = S.design, area = S.cond.S, cl = (k, v) => { const [, , lo, hi, st] = SL[k]; return +(Math.round(Math.min(hi, Math.max(lo, v)) / st) * st).toFixed(3); };
        if (i === 4) {                                          // root trailing edge: the root chord, so taper
          return setDesign({ ...d, taper: cl("taper", 2 * area / (Math.sqrt(d.AR * area) * Math.max(0.1, aft)) - 1) });
        }
        const AR = cl("AR", (2 * s) ** 2 / area), b = Math.sqrt(AR * area), at = (tp, sw) => outline({ AR, taper: tp, sweep_deg: sw }, area).pts;
        if (i === 0 || i === 2) {                               // front tip corner: span and sweep
          const cr = 2 * area / (b * (1 + d.taper)); return setDesign({ ...d, AR, sweep_deg: cl("sweep_deg", Math.atan((aft - 0.25 * cr * (1 - d.taper)) / (b / 2)) * 180 / Math.PI) });
        }
        let best = d.taper, err = 1e9;                          // rear tip corner: span and taper
        for (let t = 0.1; t <= 1.0001; t += 0.01) { const m = Math.abs(at(t, d.sweep_deg)[3][1] - aft); if (m < err) { err = m; best = t; } }
        setDesign({ ...d, AR, taper: cl("taper", best) });
      };
      const end = () => { c.removeEventListener("pointermove", move); c.classList.remove("on"); };
      c.addEventListener("pointermove", move); c.addEventListener("pointerup", end, { once: true }); c.addEventListener("pointercancel", end, { once: true });
    });
    if (i === 1) c.style.display = "none";                       // the root leading edge is the fixed point of the drawing
    return c;
  });
}
function drawPlan() {
  const w = plan.clientWidth, { b, pts } = outline(S.design, S.cond.S);
  const k = PLAN.k = w * 0.74 / Math.sqrt(9 * S.cond.S), y0 = PLAN.y0 = 62, cx = w / 2;       // fixed scale, so a corner stays under the pointer
  const P = pts.map(([s, x]) => [cx + s * k, y0 + x * k]);
  PLAN.edge.setAttribute("d", "M" + P.map(p => p.map(v => v.toFixed(1)).join(" ")).join("L") + "Z");
  P.forEach((p, i) => { PLAN.grips[i].setAttribute("cx", p[0]); PLAN.grips[i].setAttribute("cy", p[1]); });
  const x0 = P[0][0], x1 = P[2][0], label = `${fmt(b, 1)} m`;
  PLAN.dim.setAttribute("d", `M${x0} 20H${x1}M${x0} 11v18M${x1} 11v18`);
  PLAN.text.textContent = label; PLAN.text.setAttribute("x", cx); PLAN.text.setAttribute("y", 26);
  for (const [q, v] of Object.entries({ x: cx - 36, y: 8, width: 72, height: 24 })) PLAN.back.setAttribute(q, v);
  plan.setAttribute("height", 0); plan.style.height = Math.max(120, Math.ceil(Math.max(...P.map(p => p[1])) + 16)) + "px";
}

// ------------------------------------------------------------------ trade study in a worker
// Every study is bound to the flight conditions it was run for (S.studyKey). A change of
// conditions invalidates the study at once (also during the debounce before the worker starts),
// and progress, results and errors from a superseded worker are ignored.
// S.studyState is the single source for every panel that depends on the study:
//   initial | pending (conditions changed, waiting to start) | running | done | empty (done, no
//   design meets the loading guideline) | failed. A superseded run never changes it.
let worker = null, studyId = 0;
const condKey = c => JSON.stringify(c);
const studyCurrent = () => !!S.study && S.studyKey === condKey(S.cond) && (S.studyState === "done" || S.studyState === "empty");
function setStudyState(state, status, progressText = "") {
  S.studyState = state;
  $("dsBox").dataset.state = state;
  $("dsStatus").textContent = status;
  const busy = state === "pending" || state === "running" || state === "initial";
  $("dsProg").hidden = !busy;
  if (busy && state !== "running") $("dsProgB").style.transform = "scaleX(0)";
  if (progressText) $("dsStatus").textContent += " " + progressText;
  $("dsRetry").hidden = state !== "failed";
  if (state !== "done" && state !== "empty") chart.set([], S.cond.S);            // no chart data that is not current
  updatePanel();
}
function stopWorker() { worker?.terminate(); worker = null; }
function invalidateStudy(msg) {
  studyId++; stopWorker();
  S.study = null; S.studyKey = null;
  setStudyState("pending", msg);
}
function studyFailed(id, why) {
  if (id !== studyId) return;                                           // a superseded run failed: ignore
  stopWorker(); S.study = null; S.studyKey = null;
  setStudyState("failed", "Study failed: " + why,
    "The study could not run for these conditions. Run it again, change a condition or go back to the study case.");
}
function runStudy() {
  stopWorker();
  const id = ++studyId, cond = { ...S.cond }, key = condKey(cond);
  S.study = null; S.studyKey = null;
  setStudyState("running", "Calculating 1,350 wings.");
  try {
    worker = new Worker(new URL("./study-worker.js", import.meta.url), { type: "module" });
  } catch (err) {
    return studyFailed(id, "the background worker could not start (" + err.message + ")");
  }
  worker.onmessage = e => {
    if (e.data.id !== id || id !== studyId || key !== condKey(S.cond)) return;   // superseded
    if (e.data.progress) { $("dsStatus").textContent = `Calculating 1,350 wings: ${Math.round(e.data.progress * 100)} %`; $("dsProgB").style.transform = `scaleX(${e.data.progress})`; }
    if (e.data.done) {
      const rs = e.data.rows; stopWorker();
      if (!Array.isArray(rs) || !rs.length) return studyFailed(id, "the worker returned no designs");
      S.study = rs; S.studyKey = key;
      const np = rs.filter(r => r.pareto).length, nx = rs.filter(r => r.linear_extrapolation).length;
      setStudyState(np ? "done" : "empty", np ? `${rs.length.toLocaleString("en-GB")} designs, each drawn at its own shape. The ${np} solid ones are the best trades that meet the loading guideline.`
        : `None of the ${rs.length.toLocaleString("en-GB")} designs meets the loading guideline at these conditions, so there is no trade front.`);
      if (nx) $("dsStatus").textContent += ` For ${nx} of them the linear model is extrapolated.`;
      chart.set(rs, cond.S); redraw();
    }
  };
  worker.onerror = e => { e.preventDefault?.(); studyFailed(id, e.message || "the background worker stopped with an error"); };
  worker.onmessageerror = () => studyFailed(id, "a worker message could not be read");
  worker.postMessage({ id, cond, grid: CONFIG.grid, mesh: MESH, etaMax: LIM });
}

// ------------------------------------------------------------------ panel
const SL = {
  AR: ["design", "Aspect ratio", 4, 16, 0.1, v => fmt(v, 1)],
  taper: ["design", "Taper", 0.1, 1, 0.01, v => fmt(v, 2)],
  sweep_deg: ["design", "Sweep", 0, 35, 0.5, v => fmt(v, 1) + "&deg;"],
  twist_deg: ["design", "Tip twist", -6, 2, 0.1, v => fmt(v, 1) + "&deg;"],
  mass_kg: ["cond", "Aircraft mass", 2000, 9000, 50, v => fmt(v, 0) + " kg"],
  S: ["cond", "Wing area", 15, 40, 0.5, v => fmt(v, 1) + " m&sup2;"],
  V: ["cond", "Cruise speed", 50, 140, 1, v => fmt(v, 0) + " m/s (" + fmt(v * 1.943844, 0) + " kt)"],
  h: ["cond", "Altitude", 0, 6000, 100, v => fmt(v, 0) + " m"],
  n_load: ["cond", "Manoeuvre load factor", 1.5, 4.4, 0.1, v => fmt(v, 1) + " g"],
  t_c: ["cond", "Thickness to chord", 0.08, 0.18, 0.005, v => fmt(v * 100, 1) + " %"],
};
let condTimer = 0;
for (const [k, [grp, name, lo, hi, st, f]] of Object.entries(SL)) {
  const row = document.createElement("div"); row.className = "sl";
  row.innerHTML = `<label for="s_${k}">${name}<span id="v_${k}"></span></label><input type="range" id="s_${k}" min="${lo}" max="${hi}" step="${st}">`;
  $(grp === "design" ? "designSliders" : "condSliders").appendChild(row);
  const inp = row.querySelector("input"), obj = () => grp === "design" ? S.design : S.cond;
  inp.value = obj()[k]; $("v_" + k).innerHTML = f(+inp.value);
  inp.addEventListener("input", () => {
    obj()[k] = +inp.value; $("v_" + k).innerHTML = f(+inp.value); S.dirty = true;
    if (grp === "cond") {
      clearTimeout(condTimer);
      invalidateStudy("The conditions changed, so all wings are calculated again.");   // also after a failure
      condTimer = setTimeout(runStudy, 450);
    }
  });
}
function setDesign(d) {
  for (const k of ["AR", "taper", "sweep_deg", "twist_deg"]) { S.design[k] = d[k]; $("s_" + k).value = d[k]; $("v_" + k).innerHTML = SL[k][5](d[k]); }
  S.dirty = true;
}
const clIn = $("clView");
clIn.addEventListener("input", () => { S.clView = +clIn.value; $("clViewV").textContent = fmt(S.clView, 2); S.dirty = true; });
clIn.value = S.clView; $("clViewV").textContent = fmt(S.clView, 2);
for (const k of ["flow", "sheet", "load"]) $("show_" + k).addEventListener("change", e => { S.show[k] = e.target.checked; S.dirty = true; });
$("resetView").addEventListener("click", () => { S.framed = false; frame(); });
$("resetCond").addEventListener("click", () => {
  Object.assign(S.cond, CONFIG.condition);
  for (const k of Object.keys(SL)) if (SL[k][0] === "cond") { $("s_" + k).value = S.cond[k]; $("v_" + k).innerHTML = SL[k][5](S.cond[k]); }
  clearTimeout(condTimer); invalidateStudy("Back to the study case. All wings are calculated again.");
  S.dirty = true; runStudy();
});
const front = () => (studyCurrent() ? S.study : []).filter(r => r.pareto);
$("dsRetry").addEventListener("click", () => { clearTimeout(condTimer); runStudy(); });
// three designs worth naming: least drag, least material, and the front design nearest the ideal corner
function bests() {
  const fr = front(); if (!fr.length) return null;
  const dn = fr.map(r => r.drag_N), mn = fr.map(r => r.bending_mass_kg);
  const [d0, d1, m0, m1] = [Math.min(...dn), Math.max(...dn), Math.min(...mn), Math.max(...mn)];
  const far = r => Math.hypot((r.drag_N - d0) / (d1 - d0), (r.bending_mass_kg - m0) / (m1 - m0));
  return { low: fr.reduce((a, b) => b.drag_N < a.drag_N ? b : a), light: fr.reduce((a, b) => b.bending_mass_kg < a.bending_mass_kg ? b : a), knee: fr.reduce((a, b) => far(b) < far(a) ? b : a) };
}
for (const [id, k] of [["pLowDrag", "low"], ["pKnee", "knee"], ["pLight", "light"]]) $(id).addEventListener("click", () => { const b = bests(); if (b) setDesign(b[k]); });
const toggleShow = k => { const c = $("show_" + k); c.checked = !c.checked; c.dispatchEvent(new Event("change")); };
addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();
  if (k === "f") toggleShow("flow"); else if (k === "s") toggleShow("sheet"); else if (k === "l") toggleShow("load");
  else if (k === "v") { S.framed = false; frame(); }
});
// how each edge of the study grid is described
const edge = (k, f) => Math[f](...CONFIG.grid[k]);
const LIMIT_TEXT = {
  AR: { low: `lowest aspect ratio (${edge("AR", "min")})`, high: `highest aspect ratio (${edge("AR", "max")})` },
  taper: { low: `lowest taper (${edge("taper", "min")})`, high: `highest taper (${edge("taper", "max")})` },
  sweep_deg: { low: `least sweep (${edge("sweep_deg", "min")}\u00b0)`, high: `most sweep (${edge("sweep_deg", "max")}\u00b0)` },
  twist_deg: { low: `most washout (${edge("twist_deg", "min")}\u00b0)`, high: `least washout (${edge("twist_deg", "max")}\u00b0)` },
};
function updatePanel() {
  const r = S.r; if (!r) return;
  const rows = [
    ["Span", fmt(r.b_m, 2) + " m"], ["Root chord", fmt(r.c_root_m, 2) + " m"],
    ["Cruise CL", fmt(r.CL, 3)], ["Angle of attack", fmt(r.alpha_deg, 2) + "&deg;"],
    ["Lift slope", fmt(r.CLalpha_per_rad, 3) + " /rad"], ["Span efficiency e", fmt(r.e, 4)],
    ["Profile CD0", fmt(r.CD0 * 1e4, 1) + " counts"], ["Induced CDi", fmt(r.CDi * 1e4, 1) + " counts"],
    ["Wing L/D", fmt(r.L_over_D, 1)], ["Cruise wing drag", fmt(r.drag_N, 0) + " N"],
    ["Root bending moment", fmt(r.M_root_Nm / 1000, 1) + " kN m"], ["Bending material", fmt(r.bending_mass_kg, 1) + " kg"],
    ["Mach / Re (MAC)", fmt(r.Mach, 3) + " / " + fmt(r.Re_mac / 1e6, 1) + "M"],
  ];
  $("out").innerHTML = rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("");
  $("key").innerHTML = [["Cruise drag", (+r.drag_N.toFixed(0)).toLocaleString("en-GB"), "N"], ["Bending material", fmt(r.bending_mass_kg, 1), "kg"], ["Lift to drag", fmt(r.L_over_D, 1), ""], ["Angle of attack", fmt(r.alpha_deg, 2) + "&deg;", ""]]
    .map(([k, v, u]) => `<div><span>${k}</span><b>${v}${u && `<em>${u}</em>`}</b></div>`).join("");
  // Spanwise-loading guideline (a load-shape heuristic, not a stall prediction: the model is
  // linear and inviscid, with no stall or CL_max). A cruise CL above the check CL means the
  // numbers are a linear extrapolation; say so next to the guideline result.
  const ok = r.eta_cl_max <= LIM, ext = r.linear_extrapolation === 1;
  $("feas").className = ok && !ext ? "" : "warn";
  $("feas").textContent = (ext ? `This wing would cruise at a lift coefficient of ${fmt(r.CL, 2)}, above the ${fmt(S.cond.CL_stall_check, 1)} the study checks. The model has no stall, so these numbers are not physical. ` : "") +
    `Lift peaks at ${fmt(r.eta_cl_max * 100, 0)} % of the half-span, ${ok ? "inside" : "outside"} the ${LIM * 100} % guideline.`;
  let dom;
  if (studyCurrent()) {
    const n = S.study.filter(q => q.feasible && q.drag_N <= r.drag_N && q.bending_mass_kg <= r.bending_mass_kg && (q.drag_N < r.drag_N || q.bending_mass_kg < r.bending_mass_kg)).length;
    dom = n === 0 ? (ok ? "No design in the study beats it on both drag and material." : "No design in the study beats it on both counts, but it misses the guideline.")
      : `${n.toLocaleString("en-GB")} design${n > 1 ? "s" : ""} that ${n > 1 ? "meet" : "meets"} the guideline ${n > 1 ? "have" : "has"} less drag and less material.`;
  } else dom = S.studyState === "failed" ? "There is no comparison because the study failed." : "The comparison follows when all wings are calculated.";
  $("dom").textContent = dom;
  const lim = Object.entries(atLimits(S.design, CONFIG.grid)).map(([k, side]) => LIMIT_TEXT[k][side]);
  $("lim").textContent = lim.length ? `At the edge of the study: ${lim.join(", ")}. A better value could lie outside it.` : "";
}

// ------------------------------------------------------------------ loop
let viewW = 0, viewH = 0, paperW = 0, paperH = 0, inView = false;
new IntersectionObserver(es => { inView = es[0].isIntersecting; }).observe($("stage"));
function resize() {
  viewW = canvas.clientWidth; viewH = canvas.clientHeight;
  renderer?.setSize(viewW, viewH, false); camera.aspect = viewW / viewH; camera.updateProjectionMatrix();
}
let last = performance.now();
function loop(now) {
  const dt = (now - last) / 1000; last = now;
  if (S.dirty) { S.dirty = false; build(); }
  const cv = $("chart");
  if (cv.clientWidth !== paperW || cv.clientHeight !== paperH) { paperW = cv.clientWidth; paperH = cv.clientHeight; drawPlan(); redraw(); }
  if (inView) {                                                // the 3D view costs nothing while it is off screen
    if (canvas.clientWidth !== viewW || canvas.clientHeight !== viewH) resize();
    flow.step(dt);
    controls.update();
    renderer?.render(scene, camera);
    layoutTags();
  }
  requestAnimationFrame(loop);
}
document.fonts?.ready.then(() => { if (S.r) redraw(); });
resize();
runStudy();
requestAnimationFrame(loop);
window.__app = { S, chart, build };
