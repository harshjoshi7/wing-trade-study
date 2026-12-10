// Interactive 3D wing trade-study explorer.
// Every number shown comes from wing.js (the validated VLM / drag / structure port); the flow
// particles use the same vortex solution with a smoothed vortex core, for illustration only.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { evaluate } from "./wing.js";
import { CONFIG } from "./config.js";

const $ = id => document.getElementById(id);
const LIM = CONFIG.constraints.eta_cl_peak_max;
const MESH = CONFIG.mesh;
const S = {
  design: { AR: 9, taper: 0.4, sweep_deg: 0, twist_deg: -2 },
  cond: { ...CONFIG.condition },
  clView: CONFIG.condition.CL_stall_check,
  show: { flow: true, sheet: true, load: true },
  r: null, study: null, zKey: "AR", dirty: true, framed: false,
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
function label(text, color = "#e6edf3", px = 44) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  const font = `600 ${px}px system-ui, Segoe UI, sans-serif`;
  g.font = font; c.width = Math.ceil(g.measureText(text).width) + 20; c.height = px + 18;
  g.font = font; g.fillStyle = "rgba(13,17,23,0.72)"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, 10, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 10; s.userData.aspect = c.width / c.height;
  return s;
}
const sizeLabel = (s, h) => (s.scale.set(h * s.userData.aspect, h, 1), s);
function disposeTree(o) {
  o.traverse(n => { n.geometry?.dispose(); const m = n.material; if (m) [m].flat().forEach(x => { x.map?.dispose(); x.dispose(); }); });
}
const DOT = (() => { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.beginPath(); g.arc(16, 16, 14, 0, 7); g.fill(); return new THREE.CanvasTexture(c); })();
const naca = (s, t) => 5 * t * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4);

// ------------------------------------------------------------------ main 3D view
const canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color("#0d1117");
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 3000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f27, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(-30, 50, 40); scene.add(sun);
const floor = new THREE.GridHelper(200, 100, 0x2a3442, 0x18202a); scene.add(floor);
const bodyFrame = new THREE.Group(); scene.add(bodyFrame);       // rotated by the cruise angle of attack
let dyn = new THREE.Group(); bodyFrame.add(dyn);

// ------------------------------------------------------------------ wing + overlays
function build() {
  const r = evaluate(S.design, S.cond, MESH, true);
  S.r = r;
  const w = r._wing, sol = r._sol, m = sol.mesh, b = w.b;
  bodyFrame.remove(dyn); disposeTree(dyn); dyn = new THREE.Group(); bodyFrame.add(dyn);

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
  dyn.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide })));

  // lattice lines (the actual panels), faint, on the upper surface
  const lat = [];
  const up = (y, s) => section(y, s, 1).map((v, j) => j === 2 ? v + 0.002 * b : v);
  m.y_edges.forEach(y => { push3(lat, ...up(y, 0)); push3(lat, ...up(y, 1)); });
  for (let i = 0; i <= m.n_chord; i++) for (let j = 0; j < ne - 1; j++) {
    const s = Math.min(Math.max(i / m.n_chord, 0.0), 1); push3(lat, ...up(m.y_edges[j], s)); push3(lat, ...up(m.y_edges[j + 1], s));
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lat, 3));
  dyn.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x0d1117, transparent: true, opacity: 0.25 })));

  // stall-progression guideline at 2y/b = +-LIM, and the cl peak
  const hz = 0.004 * b;
  for (const sg of [-1, 1]) {
    const y = sg * LIM * 0.5 * b, pts = [];
    for (let k = 0; k <= 12; k++) { const p = up(y, k / 12); push3(pts, p[0], p[1], p[2] + hz); }
    const lgm = new THREE.BufferGeometry(); lgm.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const line = new THREE.Line(lgm, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.03 * b, gapSize: 0.02 * b }));
    line.computeLineDistances(); dyn.add(line);
    const yp = sg * etaPk * 0.5 * b, ok = etaPk <= LIM, top = up(yp, 0.35);
    const pg = new THREE.BufferGeometry().setFromPoints([V3(top[0], top[1], top[2]), V3(top[0], top[1], top[2] + 0.07 * b)]);
    dyn.add(new THREE.Line(pg, new THREE.LineBasicMaterial({ color: ok ? 0x7ee787 : 0xf0b429 })));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.008 * b, 0.022 * b, 16), new THREE.MeshBasicMaterial({ color: ok ? 0x7ee787 : 0xf0b429 }));
    cone.position.copy(V3(top[0], top[1], top[2] + 0.011 * b)); dyn.add(cone);
    if (sg > 0) {
      const L = sizeLabel(label(`peak cl ${fmt(cl[pk], 2)} at 2y/b = ${fmt(etaPk, 2)}`, ok ? "#7ee787" : "#f0b429"), 0.02 * b);
      L.position.copy(V3(top[0], top[1], top[2] + 0.095 * b)); dyn.add(L);
      const Lim = sizeLabel(label(`2y/b = ${LIM} limit`, "#c9d1d9", 36), 0.016 * b);
      const t = up(y, 1); Lim.position.copy(V3(t[0] + 0.05 * b, t[1], t[2])); dyn.add(Lim);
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
    mk(curve, THREE.Line, new THREE.LineBasicMaterial({ color: 0x79c0ff }));
    mk(drops, THREE.LineSegments, new THREE.LineBasicMaterial({ color: 0x79c0ff, transparent: true, opacity: 0.35 }));
    mk(ell, THREE.Line, new THREE.LineDashedMaterial({ color: 0xd2a8ff, dashSize: 0.02 * b, gapSize: 0.015 * b })).computeLineDistances();
    const root = sizeLabel(label(`lift per span at n = ${fmt(S.cond.n_load, 1)}: root ${fmt(l[Math.floor(m.n_span / 2)] / 1000, 1)} kN/m`, "#79c0ff", 40), 0.02 * b);
    root.position.copy(V3(0, 0, 0.06 * w.c_root + 0.25 * b)); dyn.add(root);
  }

  // trailing vortex sheet (planar wake): one filament per strip edge, brightness = shed strength
  if (S.show.sheet) {
    const Gs = r._cruiseGs, pad = [0, ...Gs, 0], dG = pad.slice(1).map((v, k) => Math.abs(v - pad[k]));
    const mx = Math.max(...dG), sp = [], sc = [];
    m.y_edges.forEach((y, k) => {
      const xt = w.x_le(y) + w.chord(y), s = Math.pow(dG[k] / mx, 0.6);
      push3(sp, xt, y, 0); push3(sp, xt + 1.6 * b, y, 0);
      sc.push(0.35 * s, 0.75 * s, 1.0 * s, 0, 0.05 * s, 0.1 * s);
    });
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3)); gg.setAttribute("color", new THREE.Float32BufferAttribute(sc, 3));
    dyn.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })));
  }

  bodyFrame.rotation.x = -r._alpha;              // show the wing at its cruise angle of attack
  flow.setup(r);
  if (!S.framed) frame();
  updatePanel();
  ds.marker();
}

function frame() {
  const w = S.r._wing, b = w.b;
  const xc = 0.5 * (w.x_le(0.5 * b) + w.chord(0.5 * b)) * 0.5 + 0.25 * w.c_root;
  controls.target.copy(V3(xc, 0, 0));
  camera.position.copy(V3(xc - 1.35 * b, -0.85 * b, 0.75 * b));
  floor.position.y = -0.22 * b;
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
    const q = 0.42 * a; segCol.set([0.6 * q, 0.85 * q, q, 0.6 * q * 0.8, 0.85 * q * 0.8, q * 0.8], o);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(segPos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("color", new THREE.BufferAttribute(segCol, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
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

// ------------------------------------------------------------------ design-space inset (3D)
const ds = (() => {
  const cv = $("ds"), rd = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  rd.setPixelRatio(Math.min(devicePixelRatio, 2));
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  cam.position.set(14, 9, 15);
  const oc = new OrbitControls(cam, cv); oc.enableDamping = true; oc.target.set(0, -1.2, 0); oc.autoRotate = true; oc.autoRotateSpeed = 0.6;
  cv.addEventListener("pointerdown", () => oc.autoRotate = false);
  let grp = new THREE.Group(); sc.add(grp);
  const mark = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const ring = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 }));
  sc.add(mark, ring); mark.visible = ring.visible = false;
  const ray = new THREE.Raycaster(); ray.params.Points.threshold = 0.22;
  let pts = null, rng = null, rows = [];
  const AX = { drag_N: "Cruise wing drag [N]", bending_mass_kg: "Bending material [kg]", AR: "Aspect ratio", taper: "Taper ratio", sweep_deg: "Quarter-chord sweep [deg]", twist_deg: "Tip twist [deg]" };
  const norm = (k, v) => 10 * (v - rng[k][0]) / (rng[k][1] - rng[k][0] || 1) - 5;
  const posOf = r => new THREE.Vector3(norm("drag_N", r.drag_N), norm("bending_mass_kg", r.bending_mass_kg), norm(S.zKey, r[S.zKey]));

  function draw() {
    sc.remove(grp); disposeTree(grp); grp = new THREE.Group(); sc.add(grp);
    if (!rows.length) return;
    rng = {}; for (const k of Object.keys(AX)) { const v = rows.map(r => r[k]); rng[k] = [Math.min(...v), Math.max(...v)]; }
    const p = [], c = [];
    const cF = new THREE.Color("#f47230"), cOk = new THREE.Color("#8b9bb4"), cNo = new THREE.Color("#3a4250");
    rows.forEach(r => { const q = posOf(r); p.push(q.x, q.y, q.z); const cc = r.pareto ? cF : r.feasible ? cOk : cNo; c.push(cc.r, cc.g, cc.b); });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, vertexColors: true, map: DOT, alphaTest: 0.5, transparent: true }));
    grp.add(pts);
    const front = rows.filter(r => r.pareto).sort((a, b) => a.drag_N - b.drag_N);
    const fl = new THREE.BufferGeometry().setFromPoints(front.map(r => new THREE.Vector3(norm("drag_N", r.drag_N), norm("bending_mass_kg", r.bending_mass_kg), -5)));
    grp.add(new THREE.Line(fl, new THREE.LineBasicMaterial({ color: 0xf47230, transparent: true, opacity: 0.6 })));
    grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(10, 10, 10)), new THREE.LineBasicMaterial({ color: 0x30363d })));
    const ax = (k, at, dir, txt, lab = at) => {
      const L = sizeLabel(label(txt, "#c9d1d9", 40), 0.85); L.position.copy(lab); grp.add(L);
      const lo = sizeLabel(label(fmt(rng[k][0], k === "drag_N" || k === "bending_mass_kg" ? 0 : 1), "#8b949e", 34), 0.7);
      const hi = sizeLabel(label(fmt(rng[k][1], k === "drag_N" || k === "bending_mass_kg" ? 0 : 1), "#8b949e", 34), 0.7);
      lo.position.copy(at.clone().addScaledVector(dir, -5)); hi.position.copy(at.clone().addScaledVector(dir, 5)); grp.add(lo, hi);
    };
    ax("drag_N", new THREE.Vector3(0, -5.9, 5.6), new THREE.Vector3(1, 0, 0), AX.drag_N);
    ax("bending_mass_kg", new THREE.Vector3(-5.9, 0, 5.6), new THREE.Vector3(0, 1, 0), AX.bending_mass_kg, new THREE.Vector3(-3, 6.2, 5));
    ax(S.zKey, new THREE.Vector3(5.9, -5.9, 0), new THREE.Vector3(0, 0, 1), AX[S.zKey]);
    marker();
  }
  function marker() {
    if (!rng || !S.r) { mark.visible = ring.visible = false; return; }
    const q = posOf(S.r); q.clamp(new THREE.Vector3(-5.5, -5.5, -5.5), new THREE.Vector3(5.5, 5.5, 5.5));
    mark.position.copy(q); ring.position.copy(q); mark.visible = ring.visible = true;
  }
  function pick(ev) {
    if (!pts) return null;
    const rc = cv.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - rc.left) / rc.width) * 2 - 1, -((ev.clientY - rc.top) / rc.height) * 2 + 1), cam);
    const hit = ray.intersectObject(pts)[0];
    return hit ? rows[hit.index] : null;
  }
  const tip = $("tip");
  cv.addEventListener("pointermove", ev => {
    const r = pick(ev);
    if (!r) { tip.hidden = true; cv.style.cursor = ""; return; }
    cv.style.cursor = "pointer"; tip.hidden = false;
    tip.style.left = ev.clientX + 14 + "px"; tip.style.top = ev.clientY - 10 + "px";
    tip.innerHTML = `<b>AR ${r.AR}, taper ${r.taper}, sweep ${r.sweep_deg}&deg;, twist ${r.twist_deg}&deg;</b><br>` +
      `drag ${fmt(r.drag_N, 0)} N &middot; bending material ${fmt(r.bending_mass_kg, 1)} kg<br>` +
      `${r.pareto ? "on the trade front" : r.feasible ? "feasible, dominated" : "fails the stall-progression guideline"} &middot; click to load`;
  });
  cv.addEventListener("pointerleave", () => tip.hidden = true);
  cv.addEventListener("click", ev => { const r = pick(ev); if (r) setDesign(r); });
  return {
    set(rs) { rows = rs; draw(); },
    rows: () => rows, draw, marker,
    resize() { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; rd.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); },
    render() { oc.update(); ring.rotation.y += 0.01; rd.render(sc, cam); },
  };
})();

// ------------------------------------------------------------------ trade study in a worker
let worker = null, studyId = 0;
function runStudy() {
  worker?.terminate();
  worker = new Worker(new URL("./study-worker.js", import.meta.url), { type: "module" });
  const id = ++studyId;
  $("dsStatus").textContent = "Running 810 designs...";
  worker.onmessage = e => {
    if (e.data.id !== id) return;
    if (e.data.progress) $("dsStatus").textContent = `Running the study: ${Math.round(e.data.progress * 100)} %`;
    if (e.data.done) {
      const rs = e.data.rows; S.study = rs; ds.set(rs);
      const nf = rs.filter(r => r.feasible).length, np = rs.filter(r => r.pareto).length;
      $("dsStatus").textContent = `${rs.length} designs, ${nf} feasible, ${np} on the front`;
      updatePanel(); worker.terminate(); worker = null;
    }
  };
  worker.onerror = e => { $("dsStatus").textContent = "Study failed: " + e.message; };
  worker.postMessage({ id, cond: S.cond, grid: CONFIG.grid, mesh: MESH, etaMax: LIM });
}

// ------------------------------------------------------------------ panel
const SL = {
  AR: ["design", "Aspect ratio", 4, 16, 0.1, v => fmt(v, 1)],
  taper: ["design", "Taper ratio", 0.1, 1, 0.01, v => fmt(v, 2)],
  sweep_deg: ["design", "Quarter-chord sweep", 0, 35, 0.5, v => fmt(v, 1) + "&deg;"],
  twist_deg: ["design", "Tip twist (washout &lt; 0)", -6, 2, 0.1, v => fmt(v, 1) + "&deg;"],
  mass_kg: ["cond", "Aircraft mass", 2000, 9000, 50, v => fmt(v, 0) + " kg"],
  S: ["cond", "Wing area", 15, 40, 0.5, v => fmt(v, 1) + " m&sup2;"],
  V: ["cond", "Cruise speed", 50, 140, 1, v => fmt(v, 0) + " m/s (" + fmt(v * 1.943844, 0) + " kt)"],
  h: ["cond", "Altitude", 0, 6000, 100, v => fmt(v, 0) + " m"],
  n_load: ["cond", "Manoeuvre load factor", 1.5, 4.4, 0.1, v => fmt(v, 1) + " g"],
  t_c: ["cond", "Thickness / chord", 0.08, 0.18, 0.005, v => fmt(v * 100, 1) + " %"],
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
    if (grp === "cond") { clearTimeout(condTimer); condTimer = setTimeout(runStudy, 450); }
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
$("zKey").addEventListener("change", e => { S.zKey = e.target.value; ds.draw(); });
$("resetView").addEventListener("click", () => { S.framed = false; frame(); });
$("resetCond").addEventListener("click", () => {
  Object.assign(S.cond, CONFIG.condition);
  for (const k of Object.keys(SL)) if (SL[k][0] === "cond") { $("s_" + k).value = S.cond[k]; $("v_" + k).innerHTML = SL[k][5](S.cond[k]); }
  S.dirty = true; runStudy();
});
const pickFront = f => { const fr = (S.study || []).filter(r => r.pareto); if (fr.length) setDesign(fr.reduce(f)); };
$("pLowDrag").addEventListener("click", () => pickFront((a, b) => b.drag_N < a.drag_N ? b : a));
$("pLight").addEventListener("click", () => pickFront((a, b) => b.bending_mass_kg < a.bending_mass_kg ? b : a));
$("pKnee").addEventListener("click", () => {
  const fr = (S.study || []).filter(r => r.pareto); if (!fr.length) return;
  const dn = fr.map(r => r.drag_N), mn = fr.map(r => r.bending_mass_kg);
  const [d0, d1, m0, m1] = [Math.min(...dn), Math.max(...dn), Math.min(...mn), Math.max(...mn)];
  setDesign(fr.reduce((a, b) => Math.hypot((b.drag_N - d0) / (d1 - d0), (b.bending_mass_kg - m0) / (m1 - m0)) < Math.hypot((a.drag_N - d0) / (d1 - d0), (a.bending_mass_kg - m0) / (m1 - m0)) ? b : a));
});
$("collapse").addEventListener("click", () => { document.body.classList.toggle("collapsed"); resize(); });
$("hide").addEventListener("click", () => { document.body.classList.add("collapsed"); resize(); });
if (innerWidth < 900) document.body.classList.add("collapsed");
$("dsMin").addEventListener("click", () => {
  const min = $("dsBox").classList.toggle("min");
  $("dsMin").innerHTML = min ? "+" : "&minus;"; $("dsMin").setAttribute("aria-expanded", String(!min));
  resize();
});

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
  $("out").innerHTML = rows.map(([a, b]) => `<div>${a}</div><div>${b}</div>`).join("");
  const ok = r.eta_cl_max <= LIM;
  $("feas").className = "badge " + (ok ? "ok" : "warn");
  $("feas").innerHTML = (ok ? "&#10003; Root-first stall: " : "&#9888; Tip-loaded: ") +
    `local cl peaks at 2y/b = ${fmt(r.eta_cl_max, 2)} at CL ${fmt(S.cond.CL_stall_check, 1)} (limit ${LIM})`;
  let dom = "";
  if (S.study) {
    const n = S.study.filter(q => q.feasible && q.drag_N <= r.drag_N && q.bending_mass_kg <= r.bending_mass_kg && (q.drag_N < r.drag_N || q.bending_mass_kg < r.bending_mass_kg)).length;
    dom = n === 0 ? (ok ? "Not beaten by any feasible study design on both drag and mass." : "Not beaten on drag and mass, but fails the stall guideline.")
      : `${n} feasible study design${n > 1 ? "s are" : " is"} lighter and lower-drag than this one.`;
  }
  $("dom").textContent = dom;
}

// ------------------------------------------------------------------ loop
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  const off = document.body.classList.contains("collapsed") || w < 900 ? 0 : 170;
  if (off) camera.setViewOffset(w, h, -off, 0, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix(); ds.resize();
}
addEventListener("resize", resize);
let last = performance.now();
function loop(now) {
  const dt = (now - last) / 1000; last = now;
  if (S.dirty) { S.dirty = false; build(); }
  flow.step(dt);
  controls.update();
  renderer.render(scene, camera);
  ds.render();
  requestAnimationFrame(loop);
}
resize();
runStudy();
requestAnimationFrame(loop);
window.__app = { S, ds, build };
