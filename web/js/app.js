// Interactive 3D wing trade-study explorer.
// Every number shown comes from wing.js (the validated VLM / drag / structure port); the flow
// particles use the same vortex solution with a smoothed vortex core, for illustration only.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { evaluate, atLimits } from "./wing.js";
import { CONFIG } from "./config.js";

const $ = id => document.getElementById(id);
const LIM = CONFIG.constraints.eta_cl_peak_max;
const MESH = CONFIG.mesh;
const S = {
  design: { AR: 9, taper: 0.4, sweep_deg: 0, twist_deg: -2 },
  cond: { ...CONFIG.condition },
  clView: CONFIG.condition.CL_stall_check,
  show: { flow: true, sheet: true, load: true },
  r: null, study: null, studyState: "initial", zKey: "AR", dirty: true, framed: false,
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
  g.font = font;                                  // design-space axis text: no box, the inset is already a panel
  g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, 10, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 10; s.userData.aspect = c.width / c.height;
  return s;
}
const sizeLabel = (s, h) => (s.scale.set(h * s.userData.aspect, h, 1), s);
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
const DOT = (() => { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.beginPath(); g.arc(16, 16, 14, 0, 7); g.fill(); return new THREE.CanvasTexture(c); })();
const naca = (s, t) => 5 * t * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4);

// ------------------------------------------------------------------ main 3D view
const canvas = $("view");
let renderer = null;                                          // stays null without WebGL: the numbers still work
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
} catch { $("no3d").hidden = false; $("tags").hidden = true; $("hint").hidden = true; }
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 6000);
// backdrop: dusk sky over a cloud deck (dark enough for the additive flow lines and vortex sheet to read)
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const sky = new THREE.Mesh(new THREE.SphereGeometry(2500, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
  fragmentShader: `varying vec3 vDir;
    void main(){ vec3 d = normalize(vDir); float h = d.y;
      vec3 zen = vec3(0.035,0.06,0.14), mid = vec3(0.10,0.17,0.31), hor = vec3(0.50,0.42,0.42), low = vec3(0.21,0.24,0.32);
      vec3 c = h > 0. ? mix(mix(hor, mid, smoothstep(0., .18, h)), zen, smoothstep(.18, .9, h)) : mix(hor, low, smoothstep(0., .06, -h));
      float az = max(dot(normalize(vec2(d.x, d.z)), normalize(vec2(-0.8, -0.6))), 0.);
      c += vec3(0.35,0.17,0.06) * pow(az, 6.) * exp(-abs(h) * 14.);
      gl_FragColor = vec4(c, 1.); }`,
}));
sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
scene.fog = new THREE.Fog(srgb(0.25, 0.27, 0.34), 40, 900);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f27, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(-30, 50, 40); scene.add(sun);
const floor = (() => {                            // cloud deck far below the wing (scenery only)
  const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d");
  g.fillStyle = "#808080"; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * 512, y = Math.random() * 512, r = 6 + Math.random() * 38, v = 150 + Math.random() * 105;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${v},${v},${v},0.35)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) { g.save(); g.translate(ox, oy); g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ map: t, color: srgb(0.42, 0.46, 0.56) }));
  m.rotation.x = -Math.PI / 2; scene.add(m); return m;
})();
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
      addTag(dyn, V3(top[0], top[1], top[2] + 0.07 * b), `Peak cl ${fmt(cl[pk], 2)}`, `at 2y/b = ${fmt(etaPk, 2)} (limit ${LIM})`, ok ? "#7ee2a0" : "#ffb454", 18);
      const t = up(y, 1); addTag(dyn, V3(t[0], t[1], t[2]), `2y/b = ${LIM}`, "loading guideline", null, 26);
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
    const kq = Math.floor(m.n_span / 2);
    addTag(dyn, V3(w.x_le(0) + 0.25 * w.c_root, 0, 0.06 * w.c_root + l[kq] * H), `Lift per span at n = ${fmt(S.cond.n_load, 1)}`, `root ${fmt(l[kq] / 1000, 1)} kN/m`, "#79c0ff", 22);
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
  const far = Math.min(3, Math.max(1, 1.5 * canvas.clientHeight / canvas.clientWidth));   // a tall, narrow screen needs more distance to show the whole span
  controls.target.copy(V3(xc, 0, 0));
  camera.position.copy(V3(xc - 1.75 * b * far, -1.15 * b * far, 1.0 * b * far));
  floor.position.y = -4 * b;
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
  const cv = $("ds"), rd = renderer && new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  rd?.setPixelRatio(Math.min(devicePixelRatio, 2));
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
    if (!rows.length) { pts = null; rng = null; mark.visible = ring.visible = false; return; }   // no current study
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
      `${r.pareto ? "on the trade front" : r.feasible ? "meets the loading guideline, dominated" : "misses the spanwise-loading guideline"}${r.linear_extrapolation ? " &middot; linear model extrapolated" : ""} &middot; click to load`;
  });
  cv.addEventListener("pointerleave", () => tip.hidden = true);
  cv.addEventListener("click", ev => { const r = pick(ev); if (r) setDesign(r); });
  return {
    set(rs) { rows = rs; draw(); },
    rows: () => rows, draw, marker,
    resize() { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; rd?.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); },
    render() { oc.update(); ring.rotation.y += 0.01; rd?.render(sc, cam); },
  };
})();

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
  $("dsProg").hidden = !(busy || state === "failed");
  $("dsProgB").parentElement.hidden = !busy;
  if (busy && state !== "running") $("dsProgB").style.transform = "scaleX(0)";
  $("dsProgT").textContent = progressText;
  $("dsRetry").hidden = state !== "failed";
  $("dsLim").textContent = "";
  if (state !== "done" && state !== "empty") ds.set([]);            // no chart data that is not current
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
    "The study could not run for these conditions. Press Retry, change a condition or use 'Reset to study case'.");
}
function runStudy() {
  stopWorker();
  const id = ++studyId, cond = { ...S.cond }, key = condKey(cond);
  S.study = null; S.studyKey = null;
  setStudyState("running", `Running ${Object.values(CONFIG.grid).reduce((n, v) => n * v.length, 1)} designs...`);
  try {
    worker = new Worker(new URL("./study-worker.js", import.meta.url), { type: "module" });
  } catch (err) {
    return studyFailed(id, "the background worker could not start (" + err.message + ")");
  }
  worker.onmessage = e => {
    if (e.data.id !== id || id !== studyId || key !== condKey(S.cond)) return;   // superseded
    if (e.data.progress) { $("dsStatus").textContent = `Running the study: ${Math.round(e.data.progress * 100)} %`; $("dsProgB").style.transform = `scaleX(${e.data.progress})`; }
    if (e.data.done) {
      const rs = e.data.rows; stopWorker();
      if (!Array.isArray(rs) || !rs.length) return studyFailed(id, "the worker returned no designs");
      S.study = rs; S.studyKey = key; ds.set(rs);
      const nf = rs.filter(r => r.feasible).length, np = rs.filter(r => r.pareto).length, nx = rs.filter(r => r.linear_extrapolation).length;
      setStudyState(np ? "done" : "empty", `${rs.length} designs, ${nf} meet the loading guideline, ${np} on the front` +
        (nx ? ` (linear model extrapolated for ${nx})` : "") + (np ? "" : ": no trade front at these conditions"));
      ds.set(rs);
      const lims = rs.filter(r => r.pareto).map(r => atLimits(r, CONFIG.grid)), count = k => lims.filter(x => x[k]).length;
      if (np) $("dsLim").textContent = `Front designs at a range edge: aspect ratio ${count("AR")}, taper ${count("taper")}, sweep ${count("sweep_deg")}, twist ${count("twist_deg")}`;
    }
  };
  worker.onerror = e => { e.preventDefault?.(); studyFailed(id, e.message || "the background worker stopped with an error"); };
  worker.onmessageerror = () => studyFailed(id, "a worker message could not be read");
  worker.postMessage({ id, cond, grid: CONFIG.grid, mesh: MESH, etaMax: LIM });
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
    if (grp === "cond") {
      clearTimeout(condTimer);
      invalidateStudy("Conditions changed: the study will run again for the new inputs");   // also after a failure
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
$("zKey").addEventListener("change", e => { S.zKey = e.target.value; ds.draw(); });
$("resetView").addEventListener("click", () => { S.framed = false; frame(); });
$("resetCond").addEventListener("click", () => {
  Object.assign(S.cond, CONFIG.condition);
  for (const k of Object.keys(SL)) if (SL[k][0] === "cond") { $("s_" + k).value = S.cond[k]; $("v_" + k).innerHTML = SL[k][5](S.cond[k]); }
  clearTimeout(condTimer); invalidateStudy("Conditions reset: running the study again");
  S.dirty = true; runStudy();
});
const front = () => (studyCurrent() ? S.study : []).filter(r => r.pareto);
$("dsRetry").addEventListener("click", () => { clearTimeout(condTimer); runStudy(); });
const pickFront = f => { const fr = front(); if (fr.length) setDesign(fr.reduce(f)); };
$("pLowDrag").addEventListener("click", () => pickFront((a, b) => b.drag_N < a.drag_N ? b : a));
$("pLight").addEventListener("click", () => pickFront((a, b) => b.bending_mass_kg < a.bending_mass_kg ? b : a));
$("pKnee").addEventListener("click", () => {
  const fr = front(); if (!fr.length) return;
  const dn = fr.map(r => r.drag_N), mn = fr.map(r => r.bending_mass_kg);
  const [d0, d1, m0, m1] = [Math.min(...dn), Math.max(...dn), Math.min(...mn), Math.max(...mn)];
  setDesign(fr.reduce((a, b) => Math.hypot((b.drag_N - d0) / (d1 - d0), (b.bending_mass_kg - m0) / (m1 - m0)) < Math.hypot((a.drag_N - d0) / (d1 - d0), (a.bending_mass_kg - m0) / (m1 - m0)) ? b : a));
});
const setCollapsed = on => { $("panel").classList.toggle("collapsed", on); document.body.classList.toggle("collapsed", on); resize(); };
$("panelToggle").addEventListener("click", () => setCollapsed(!$("panel").classList.contains("collapsed")));
if (innerWidth < 900) { $("panel").classList.add("collapsed"); document.body.classList.add("collapsed"); }
const help = open => $("help").classList.toggle("open", open ?? !$("help").classList.contains("open"));
$("helpBtn").addEventListener("click", () => help(true));
$("help").addEventListener("click", e => { if (e.target.id === "help") help(false); });
const toggleShow = k => { const c = $("show_" + k); c.checked = !c.checked; c.dispatchEvent(new Event("change")); };
addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();
  if (k === "escape") help(false); else if (k === "h") help();
  else if (k === "f") toggleShow("flow"); else if (k === "s") toggleShow("sheet"); else if (k === "l") toggleShow("load");
  else if (k === "v") { S.framed = false; frame(); } else if (k === "p") setCollapsed(!$("panel").classList.contains("collapsed"));
});
function foldChart(min) {
  $("dsBox").classList.toggle("min", min);
  $("dsMin").innerHTML = min ? "+" : "&minus;"; $("dsMin").setAttribute("aria-expanded", String(!min));
}
$("dsMin").addEventListener("click", () => { foldChart(!$("dsBox").classList.contains("min")); resize(); });
if (innerWidth < 900 || !renderer) foldChart(true);                // on a phone the open chart covers the wing

const ICON = {
  ok: `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  warn: `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.8l5.6 10H1.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7 5.6v3M7 10.4v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
};
function syncFrontButtons() {                                           // usable only with a current trade front
  const fr = front().length > 0;
  for (const b of ["pLowDrag", "pKnee", "pLight"]) {
    $(b).disabled = !fr;
    $(b).title = fr ? $(b).dataset.title : (S.studyState === "failed" ? "Unavailable: the study failed" :
      S.studyState === "empty" ? "Unavailable: no study design meets the loading guideline" : "Unavailable until the study has finished");
  }
}
// how each edge of the study grid is described
const edge = (k, f) => Math[f](...CONFIG.grid[k]);
const LIMIT_TEXT = {
  AR: { low: `lowest aspect ratio (${edge("AR", "min")})`, high: `highest aspect ratio (${edge("AR", "max")})` },
  taper: { low: `lowest taper (${edge("taper", "min")})`, high: `highest taper (${edge("taper", "max")})` },
  sweep_deg: { low: `least sweep (${edge("sweep_deg", "min")}\u00b0)`, high: `most sweep (${edge("sweep_deg", "max")}\u00b0)` },
  twist_deg: { low: `most washout (${edge("twist_deg", "min")}\u00b0)`, high: `least washout (${edge("twist_deg", "max")}\u00b0)` },
};
function updatePanel() {
  syncFrontButtons();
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
  $("key").innerHTML = [["Span", fmt(r.b_m, 2), "m"], ["Wing L/D", fmt(r.L_over_D, 1), ""], ["Cruise drag", fmt(r.drag_N, 0), "N"],
    ["Bending material", fmt(r.bending_mass_kg, 1), "kg"], ["Span efficiency e", fmt(r.e, 4), ""], ["Angle of attack", fmt(r.alpha_deg, 2), "&deg;"]]
    .map(([k, v, u]) => `<div><small>${k}</small><b>${v}<em>${u}</em></b></div>`).join("");
  // Spanwise-loading guideline (a load-shape heuristic, not a stall prediction: the model is
  // linear and inviscid, with no stall or CL_max). A cruise CL above the check CL means the
  // numbers are a linear extrapolation; say so next to the guideline result.
  const ok = r.eta_cl_max <= LIM, ext = r.linear_extrapolation === 1;
  $("feas").className = "badge " + (ok && !ext ? "ok" : "warn");
  $("feas").innerHTML = (ok && !ext ? ICON.ok : ICON.warn) + "<div>" +
    (ext ? `<b>Linear model extrapolated:</b> cruise CL ${fmt(r.CL, 3)} at &alpha; ${fmt(r.alpha_deg, 2)}&deg; is above the check CL ${fmt(S.cond.CL_stall_check, 1)}. ` +
      "The model has no stall or CL<sub>max</sub>, so these numbers are not physical.<br>" : "") +
    `Spanwise loading guideline ${ok ? "met" : "not met"}: local cl peaks at 2y/b = ${fmt(r.eta_cl_max, 2)} at CL ${fmt(S.cond.CL_stall_check, 1)} ` +
    `(limit ${LIM}; a load-shape guideline, not a stall prediction)</div>`;
  let dom;
  if (studyCurrent()) {
    const n = S.study.filter(q => q.feasible && q.drag_N <= r.drag_N && q.bending_mass_kg <= r.bending_mass_kg && (q.drag_N < r.drag_N || q.bending_mass_kg < r.bending_mass_kg)).length;
    dom = n === 0 ? (ok ? "Not beaten by any study design that meets the loading guideline, on both drag and mass." : "Not beaten on drag and mass, but misses the loading guideline.")
      : `${n} study design${n > 1 ? "s" : ""} meeting the loading guideline ${n > 1 ? "are" : "is"} lighter and lower-drag than this one.`;
    if (ext) dom += " All of these values are linear extrapolations at this cruise CL.";
  } else dom = {
    failed: "No comparison: the study failed for the current conditions (see the design-space panel).",
    pending: "Comparison pending: the study will run for the new conditions.",
  }[S.studyState] || "Comparison pending: the study is running for the current conditions.";
  $("dom").textContent = dom;
  const lim = Object.entries(atLimits(S.design, CONFIG.grid)).map(([k, side]) => LIMIT_TEXT[k][side]);
  $("lim").textContent = lim.length ? `At or beyond the edge of the studied range: ${lim.join(", ")}. A better value could lie outside it.` : "";
}

// ------------------------------------------------------------------ loop
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer?.setSize(w, h, false); camera.aspect = w / h;
  const off = $("panel").classList.contains("collapsed") || w < 900 ? 0 : 166;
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
  sky.position.copy(camera.position);
  renderer?.render(scene, camera);
  layoutTags();
  ds.render();
  requestAnimationFrame(loop);
}
resize();
runStudy();
requestAnimationFrame(loop);
window.__app = { S, ds, build };
