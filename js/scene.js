// The 3D side of the page: one large wing in a white studio (with its lift, its wake and moving air),
// and the swarm of all study designs that flies into the chart.
import * as THREE from 'three';
import { Wing } from './wing.js';

const V3 = (x, y, z) => new THREE.Vector3(-y, z, -x);                  // body axes (x aft, y starboard, z up) to three.js
const RAD = Math.PI / 180, NS = 60, NA = 22;
const naca = (s, t) => 5 * t * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4);
const LO = new THREE.Color('#2f7fd9'), MID = new THREE.Color('#dfe3e8'), HI = new THREE.Color('#ea6a2a');
const heat = ratio => { const t = Math.max(-1, Math.min(1, (ratio - 1) / 0.35)); return MID.clone().lerp(t < 0 ? LO : HI, Math.abs(t)); };   // local cl / wing CL
export const makeWing = (d, cond) => new Wing({ S: cond.S, AR: d.AR, taper: d.taper, sweep_c4: d.sweep_deg * RAD, twist_tip: d.twist_deg * RAD, t_c: cond.t_c });

export class Studio {
  constructor(canvas) {
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 400); this.scene = new THREE.Scene(); this.W = this.H = 1; this.renderer = null;
    try { this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
    const r = this.renderer; r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.autoClear = false; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap;
    // reflections: a dark room with long strip lamps, so the skin shows clean highlights
    const room = new THREE.Scene(), lamp = (w, h, x, y, z, p) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(p, p, p), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    room.background = new THREE.Color(0.32, 0.34, 0.37); lamp(16, 2.4, 0, 8, 3, 9); lamp(16, 1.2, 0, 7, -5, 6); lamp(3, 10, 11, 3, 2, 3); lamp(3, 10, -11, 3, 2, 3); lamp(20, 6, 0, -8, 0, 0.7);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(room, 0.015).texture;
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(5, 26, 9); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 60 }); sun.shadow.radius = 9; sun.shadow.blurSamples = 16; this.scene.add(sun);
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.ShadowMaterial({ opacity: 0.2 })); this.floor.rotation.x = -Math.PI / 2; this.floor.position.y = -3.4; this.floor.receiveShadow = true; this.scene.add(this.floor);

    this.body = new THREE.Group(); this.scene.add(this.body);
    this.buildWing(); this.over = new THREE.Group(); this.body.add(this.over); this.mats = [];
    this.air = new Air(this.body); this.swarm = new Swarm();
  }

  buildWing() {
    const nr = this.nr = 2 * NA + 1, g = this.geo = new THREE.BufferGeometry(), n = (NS + 1) * nr + 2, main = [], edge = [];
    this.ring = []; for (let k = NA; k >= 0; k--) this.ring.push([0.5 * (1 - Math.cos(Math.PI * k / NA)), 1]); for (let k = 1; k <= NA; k++) this.ring.push([0.5 * (1 - Math.cos(Math.PI * k / NA)), -1]);
    for (const a of ['position', 'color']) g.setAttribute(a, new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    for (let i = 0; i < NS; i++) for (let k = 0; k < nr - 1; k++) { const a = i * nr + k, c = a + nr; (this.ring[k][0] < 0.055 && this.ring[k + 1][0] < 0.055 ? edge : main).push(a, c, a + 1, a + 1, c, c + 1); }
    for (const [i, flip] of [[0, false], [NS, true]]) for (let k = 0; k < nr - 1; k++) { const b = i * nr + k, c = n - 2 + (i ? 1 : 0); flip ? main.push(c, b + 1, b) : main.push(c, b, b + 1); }
    g.setIndex([...main, ...edge]); g.addGroup(0, main.length, 0); g.addGroup(main.length, edge.length, 1);
    const skin = new THREE.MeshPhysicalMaterial({ color: 0x15191e, roughness: 0.36, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide }), metal = new THREE.MeshStandardMaterial({ color: 0xdfe4e8, roughness: 0.2, metalness: 1, side: THREE.DoubleSide });
    this.wing = new THREE.Mesh(g, [skin, metal]); this.wing.castShadow = true; this.wing.frustumCulled = false; this.body.add(this.wing);
    this.tint = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })); this.tint.frustumCulled = false; this.body.add(this.tint);   // unlit, so the colours can be read against the scale
  }

  section(w, y, s, side) { const c = w.chord(y), th = w.twist(y), dx = (s - 0.25) * c, dz = side * naca(s, w.t_c) * c; return [w.x_le(y) + 0.25 * c + dx * Math.cos(th) + dz * Math.sin(th), y, dz * Math.cos(th) - dx * Math.sin(th)]; }

  shape(w) {                                                          // only the outline changes, the mesh stays
    this.w = w; if (!this.renderer) return;
    const p = this.geo.attributes.position, nr = this.nr;
    for (let i = 0; i <= NS; i++) { const y = -0.5 * w.b * Math.cos(Math.PI * i / NS); this.ring.forEach(([s, side], k) => p.setXYZ(i * nr + k, ...V3(...this.section(w, y, s, side)).toArray())); }
    for (const [j, i] of [[0, 0], [1, NS]]) { const v = [0, 0, 0]; for (let k = 0; k < nr; k++) { v[0] += p.getX(i * nr + k) / nr; v[1] += p.getY(i * nr + k) / nr; v[2] += p.getZ(i * nr + k) / nr; } p.setXYZ((NS + 1) * nr + j, ...v); }
    p.needsUpdate = true; this.geo.computeVertexNormals(); this.mid = 0.25 * w.c_root + 0.5 * (0.5 * w.b * Math.tan(w.sweep_c4)) + 0.2 * w.c_root;
  }

  // r: a full result of wing.js for the shape on show; clView: lift coefficient the colours are drawn at
  result(r, cond, clView) {
    const w = r._wing, sol = r._sol, m = sol.mesh, b = w.b, G = sol.stripGamma(sol.alphaForCL(clView)), cl = Array.from(G, (g, k) => 2 * g / m.chord_mid[k]);
    let pk = m.y_mid.findIndex(y => y > 0); m.y_mid.forEach((y, k) => { if (y > 0 && cl[k] > cl[pk]) pk = k; });
    this.peak = { eta: m.y_mid[pk] / (0.5 * b), cl: cl[pk] };
    const l = r._loadN, H = 0.2 * b / Math.max(...l), top = (y, s = 0.25) => this.section(w, y, s, 1), l0 = 4 * cond.n_load * cond.mass_kg * 9.80665 / (Math.PI * b);
    const mid = Math.floor(m.n_span / 2); this.spots = { peak: V3(...top(m.y_mid[pk], 0.4)), load: V3(w.x_le(0) + 0.25 * w.c_root, 0, 0.06 * w.c_root + l[mid] * H), limit: V3(...top(0.35 * b, 0.4)) };
    this.rootLoad = l[mid];
    if (!this.renderer) return;
    const edge = i => (i === 0 ? cl[0] : i === NS ? cl[NS - 1] : 0.5 * (cl[i - 1] + cl[i])), col = this.geo.attributes.color;
    for (let i = 0; i <= NS; i++) { const c = heat(edge(i) / clView); for (let k = 0; k < this.nr; k++) col.setXYZ(i * this.nr + k, c.r, c.g, c.b); if (i === 0 || i === NS) col.setXYZ((NS + 1) * this.nr + (i ? 1 : 0), c.r, c.g, c.b); }
    col.needsUpdate = true;
    this.over.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); this.over.clear(); this.mats = [];
    const add = (o, group, a) => { o.material.transparent = true; o.material.toneMapped = false; o.material.depthWrite = false; this.mats.push([o, group, a]); this.over.add(o); return o; };
    // lift along the span at the manoeuvre load, as a translucent sail, with the ideal ellipse
    const foot = m.y_mid.map(y => [w.x_le(y) + 0.25 * w.chord(y), y, 0.06 * w.chord(y)]), pos = [], ix = [];
    foot.forEach((f, k) => { pos.push(...V3(...f).toArray(), ...V3(f[0], f[1], f[2] + l[k] * H).toArray()); if (k) ix.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k, 2 * k - 1, 2 * k + 1); });
    const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sail.setIndex(ix); add(new THREE.Mesh(sail, new THREE.MeshBasicMaterial({ color: 0x2f7fd9, side: THREE.DoubleSide })), 'load', 0.2);
    const tube = (pts, r, c) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, r, 6), new THREE.MeshBasicMaterial({ color: c }));
    add(tube(foot.map((f, k) => V3(f[0], f[1], f[2] + l[k] * H)), 0.0022 * b, 0x1c62b4), 'load', 1);
    const dash = []; for (let k = 0; k <= 90; k++) { const y = -0.5 * b + b * k / 90; dash.push(V3(w.x_le(y) + 0.25 * w.chord(y), y, 0.06 * w.chord(y) + l0 * Math.sqrt(Math.max(0, 1 - (2 * y / b) ** 2)) * H)); }
    add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(dash), new THREE.LineDashedMaterial({ color: 0x14171a, dashSize: 0.016 * b, gapSize: 0.012 * b })), 'load', 1).computeLineDistances();
    // the 70 % guideline and the lift peak on both sides
    for (const s of [-1, 1]) { add(tube([0, 0.25, 0.5, 0.75, 1].map(c => V3(...top(s * 0.35 * b, c)).add(new THREE.Vector3(0, 0.003 * b, 0))), 0.0016 * b, 0x14171a), 'tint', 1); const dot = add(new THREE.Mesh(new THREE.SphereGeometry(0.008 * b, 20, 12), new THREE.MeshBasicMaterial({ color: this.peak.eta <= 0.7 ? 0x00794c : 0xc22a12 })), 'tint', 1); dot.position.copy(V3(...top(s * m.y_mid[pk], 0.4))); }
    // vortex sheet: one filament per strip edge, stronger where more is shed
    const Gs = r._cruiseGs, pad = [0, ...Gs, 0], dG = pad.slice(1).map((v, k) => Math.abs(v - pad[k])), mx = Math.max(...dG), sp = [], sc = [];
    m.y_edges.forEach((y, k) => { const xt = w.x_le(y) + w.chord(y), s = (dG[k] / mx) ** 0.6; sp.push(...V3(xt, y, 0).toArray(), ...V3(xt + 1.8 * b, y, 0).toArray()); sc.push(0.08, 0.3, 0.55, 0.8 * s, 0.08, 0.3, 0.55, 0); });
    const sheet = new THREE.BufferGeometry(); sheet.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sheet.setAttribute('color', new THREE.Float32BufferAttribute(sc, 4)); add(new THREE.LineSegments(sheet, new THREE.LineBasicMaterial({ vertexColors: true })), 'air', 1);
    this.alpha = r._alpha; this.air.setup(r);
  }

  // v: az, el (seen from, degrees), wide, tall (metres that must fit), ox, oy (shift, half screens), roll; tint, load, air (0..1); wing (0..1, how much of the big wing is there)
  show(v, dt, now) {
    const c = this.camera, a = v.az * RAD, e = Math.min(v.el, 89.5) * RAD, t = Math.tan(c.fov * RAD / 2), d = Math.max(v.wide / (2 * t * c.aspect), v.tall / (2 * t));
    const at = new THREE.Vector3(v.x ?? 0, 0, -(this.mid ?? 1)); c.position.set(Math.sin(a) * Math.cos(e) * d, Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d).add(at); c.up.set(Math.sin((v.roll ?? 0) * RAD), Math.cos((v.roll ?? 0) * RAD), 0); c.lookAt(at);
    c.setViewOffset(this.W, this.H, -v.ox * this.W / 2, v.oy * this.H / 2, this.W, this.H); c.updateMatrixWorld();
    const r = this.renderer; if (!r) return;
    this.body.rotation.x = -(this.alpha ?? 0) * v.air; this.body.updateMatrixWorld();
    this.tint.visible = v.tint > 0.01; this.tint.material.opacity = v.tint; this.floor.material.opacity = 0.2 * v.wing * (1 - v.air);
    for (const [o, g, k] of this.mats) { o.visible = v[g] > 0.01; o.material.opacity = v[g] * k; }
    this.air.step(v.air > 0.01 ? dt : 0, v.air);
    r.clear(); if (v.swarm > 0.001) this.swarm.render(r, v.swarm, now); if (v.wing > 0.02) { r.clearDepth(); r.render(this.scene, c); }
  }
  screen(p) { const q = this.body.localToWorld(p.clone()).project(this.camera); return [(q.x + 1) / 2 * this.W, (1 - q.y) / 2 * this.H]; }
  pointer(x, y) {                                                     // a point on the screen as [spanwise, aft] metres in the plane of the wing
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(2 * x / this.W - 1, 1 - 2 * y / this.H), this.camera);
    const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()); return p && [-p.x, -p.z];
  }
  size(w, h) { this.W = w; this.H = h; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer?.setSize(w, h, false); this.swarm?.size(w, h); }
}

// Moving air at cruise: particles carried by the vortices of the solution (one horseshoe per strip,
// with a core of radius sqrt(d2) that keeps the speeds finite). For illustration only.
class Air {
  constructor(parent) {
    const N = this.N = 420, T = this.T = 12; this.P = new Float32Array(N * 3); this.trail = new Float32Array(N * T * 3); this.age = new Float32Array(N);
    this.seg = new Float32Array(N * (T - 1) * 6); const col = new Float32Array(N * (T - 1) * 8);
    for (let i = 0; i < N; i++) for (let t = 0; t < T - 1; t++) col.set([0.06, 0.28, 0.5, 0.75 * (1 - t / (T - 1)), 0.06, 0.28, 0.5, 0.75 * (1 - (t + 1) / (T - 1))], (i * (T - 1) + t) * 8);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.attr = new THREE.BufferAttribute(this.seg, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })); this.lines.frustumCulled = false; parent.add(this.lines); this.G = [];
  }
  seed(i, any) {
    const { b, x0, xmax, P, T, trail } = this, tip = Math.random() < 0.5, y = tip ? (0.38 + 0.16 * Math.random()) * b * (Math.random() < 0.5 ? -1 : 1) : (Math.random() - 0.5) * 1.3 * b, x = any ? x0 + Math.random() * (xmax - x0) : x0 + Math.random() * 0.05 * b, z = (Math.random() - 0.5) * 0.09 * b + x * this.sa / this.ca;
    P.set([x, y, z], 3 * i); for (let t = 0; t < T; t++) trail.set([x, y, z], (i * T + t) * 3);
  }
  vel(x, y, z, out) {
    out[0] = this.ca; out[1] = 0; out[2] = this.sa; const { A, B, G, d2 } = this;
    for (let j = 0; j < G.length; j++) {
      const g = G[j], a = A[j], c = B[j], r1x = x - a[0], r1y = y - a[1], r1z = z - a[2], r2x = x - c[0], r2y = y - c[1], r2z = z - c[2];
      const cx = r1y * r2z - r1z * r2y, cy = r1z * r2x - r1x * r2z, cz = r1x * r2y - r1y * r2x, r0x = c[0] - a[0], r0y = c[1] - a[1], r0z = c[2] - a[2], l0 = r0x * r0x + r0y * r0y + r0z * r0z;
      const n1 = Math.sqrt(r1x * r1x + r1y * r1y + r1z * r1z) + 1e-9, n2 = Math.sqrt(r2x * r2x + r2y * r2y + r2z * r2z) + 1e-9, dot = r0x * (r1x / n1 - r2x / n2) + r0y * (r1y / n1 - r2y / n2) + r0z * (r1z / n1 - r2z / n2);
      let k = g * dot / (4 * Math.PI * (cx * cx + cy * cy + cz * cz + d2 * l0)); out[0] += cx * k; out[1] += cy * k; out[2] += cz * k;
      k = -g * (1 + r1x / n1) / (4 * Math.PI * (r1y * r1y + r1z * r1z + d2)); out[1] -= r1z * k; out[2] += r1y * k;
      k = g * (1 + r2x / n2) / (4 * Math.PI * (r2y * r2y + r2z * r2z + d2)); out[1] -= r2z * k; out[2] += r2y * k;
    }
  }
  setup(r) {
    const m = r._sol.mesh, nc = m.n_chord, w = r._wing, first = !this.G.length; this.A = []; this.B = []; this.G = Array.from(r._cruiseGs);
    for (let j = 0; j < m.n_span; j++) { const a = [0, 0, 0], b = [0, 0, 0]; for (let i = 0; i < nc; i++) for (let q = 0; q < 3; q++) { a[q] += m.A[j * nc + i][q] / nc; b[q] += m.B[j * nc + i][q] / nc; } this.A.push(a); this.B.push(b); }
    this.ca = Math.cos(r._alpha); this.sa = Math.sin(r._alpha); this.b = w.b; this.d2 = (0.06 * w.c_root) ** 2; this.x0 = -0.45 * w.b; this.xmax = w.x_le(0.5 * w.b) + w.chord(0.5 * w.b) + 1.5 * w.b;
    if (first) { for (let i = 0; i < this.N; i++) this.seed(i, true); this.warm = 14; }
  }
  step(dt, strength) {
    this.lines.visible = strength > 0.01; this.lines.material.opacity = strength; if (!dt || !this.G.length) return;
    for (; this.warm > 0; this.warm--) this.move(0.03);
    this.move(Math.min(dt, 0.05));
    const { N, T, seg, trail } = this;
    for (let i = 0; i < N; i++) for (let t = 0; t < T - 1; t++) { const o = (i * (T - 1) + t) * 6, s = (i * T + t) * 3; for (let q = 0; q < 2; q++) { const p = s + 3 * q; seg[o + 3 * q] = -trail[p + 1]; seg[o + 3 * q + 1] = trail[p + 2]; seg[o + 3 * q + 2] = -trail[p]; } }
    this.attr.needsUpdate = true;
  }
  move(dt) {
    const { N, T, P, trail, b } = this, h = dt * 0.55 * b, v = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      let x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2]; this.vel(x, y, z, v); this.vel(x + 0.5 * h * v[0], y + 0.5 * h * v[1], z + 0.5 * h * v[2], v);
      x += h * v[0]; y += h * v[1]; z += h * v[2]; P[3 * i] = x; P[3 * i + 1] = y; P[3 * i + 2] = z;
      trail.copyWithin((i * T + 1) * 3, i * T * 3, (i * T + T - 1) * 3); trail[i * T * 3] = x; trail[i * T * 3 + 1] = y; trail[i * T * 3 + 2] = z;
      if (x > this.xmax || Math.abs(y) > b || Math.abs(z) > b) this.seed(i, false);
    }
  }
}

// Every design as one small wing. The shader draws each planform from its own aspect ratio, taper and sweep,
// so all of them move in one draw call: from a formation in the distance to their place on the chart.
class Swarm {
  constructor() {
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(30, 1, 10, 40000); this.max = 1351; this.t = 0;
    const g = this.geo = new THREE.InstancedBufferGeometry(), pos = [], ix = [], sec = [[1, 0], [0.35, 1], [0, 0], [0.35, -1]];
    for (const s of [-1, 0, 1]) for (const [c, u] of sec) pos.push(s, c, u);
    for (let i = 0; i < 2; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; ix.push(a, a + 4, b, b, a + 4, b + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); this.at = {};
    for (const [n, k] of [['shape', 4], ['from', 3], ['to', 3], ['kind', 1]]) g.setAttribute(n, this.at[n] = new THREE.InstancedBufferAttribute(new Float32Array(this.max * k), k));
    this.mat = new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, now: { value: 0 }, area: { value: 25 }, k: { value: 1.6 }, far: { value: 3 }, hover: { value: -1 }, fade: { value: 1 }, ready: { value: 0 } },
      vertexShader: `attribute vec4 shape; attribute vec3 from, to; attribute float kind; uniform float t, now, area, k, far, hover, ready; varying float lit, sort, late; varying float side;
        void main() { float b = sqrt(shape.x * area), cr = 2.0 * area / (b * (1.0 + shape.y)), y = abs(position.x) * b * 0.5, c = cr * (1.0 - (1.0 - shape.y) * abs(position.x));
          float x = y * shape.z + 0.25 * cr - 0.25 * c + position.y * c - 0.5 * (0.25 * cr + b * 0.25 * shape.z) - 0.25 * cr;
          float e = clamp(t * 1.8 - 0.8 * shape.w, 0.0, 1.0); e = e * e * (3.0 - 2.0 * e);
          float hot = float(gl_InstanceID) == hover ? 1.7 : 1.0, big = kind > 2.5 ? 2.0 : kind > 1.5 ? 1.45 : 1.0;
          vec3 p = vec3(position.x * b * 0.5, -x, position.z * 0.07 * c) * mix(far, k * hot * big, e);
          float tilt = (1.0 - e) * -1.22, roll = (1.0 - e) * 0.09 * sin(now * 0.9 + shape.w * 40.0); p.xz = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * p.xz; p.yz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.yz;
          vec3 o = mix(from, to, e); o.y += (1.0 - e) * 7.0 * sin(now * 0.8 + shape.w * 50.0) + 260.0 * e * (1.0 - e); lit = 0.5 + 0.5 * position.z; side = e; sort = hot > 1.2 ? 4.0 : kind; late = clamp((o.z + 9000.0) / 6000.0, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(o + p, 1.0); if (kind < -0.5) gl_Position = vec4(9.0); }`,
      fragmentShader: `varying float lit, sort, late, side; uniform float fade; void main() { vec3 c = sort < 0.5 ? vec3(0.76, 0.785, 0.81) : sort < 1.5 ? vec3(0.44, 0.48, 0.53) : sort < 2.5 ? vec3(0.0, 0.475, 0.298) : sort < 3.5 ? vec3(0.07, 0.08, 0.09) : vec3(0.0, 0.6, 0.38);
        vec3 far = mix(vec3(0.16, 0.18, 0.21), vec3(0.62, 0.66, 0.7), lit); gl_FragColor = vec4(mix(far, c * mix(0.92, 1.06, lit), side), fade * mix(late, 1.0, side)); }` });
    const mesh = new THREE.Mesh(g, this.mat); mesh.frustumCulled = false; this.scene.add(mesh); for (let i = 0; i < this.max; i++) this.at.kind.setX(i, -1);
  }
  form(designs) {                                                     // the formation, before anything is solved
    this.n = designs.length; const cols = 45, rows = 30, { H } = this;
    designs.forEach((d, i) => { const n = (i * 677) % designs.length, r = Math.floor(n / cols), c = n % cols - (cols - 1) / 2; this.at.shape.setXYZW(i, d.AR, d.taper, Math.tan(d.sweep_deg * RAD), (i * 0.618034) % 1); this.at.from.setXYZ(i, (c + (r % 2) / 2) * 105, (-0.30 + 0.011 * r) * H + (r % 3) * 26, 0.7 * H - r * 270); this.at.kind.setX(i, 0); });
    for (const a of Object.values(this.at)) a.needsUpdate = true;
  }
  place(i, x, y, kind, d) { this.at.to.setXYZ(i, x - this.W / 2, this.H / 2 - y, kind * 3); this.at.kind.setX(i, kind); if (d) { this.at.shape.setXYZW(i, d.AR, d.taper, Math.tan(d.sweep_deg * RAD), 1); this.at.from.setXYZ(i, 0, -0.1 * this.H, 0); } }
  done() { this.at.to.needsUpdate = this.at.kind.needsUpdate = this.at.shape.needsUpdate = this.at.from.needsUpdate = true; }
  size(w, h) { this.W = w; this.H = h; this.camera.aspect = w / h; this.camera.position.z = h / 2 / Math.tan(15 * RAD); this.camera.updateProjectionMatrix(); }
  render(r, fade, now) { const u = this.mat.uniforms; u.t.value = this.t; u.now.value = now / 1000; u.fade.value = fade; r.render(this.scene, this.camera); }
}
