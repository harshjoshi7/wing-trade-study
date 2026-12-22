// Wing analysis in the browser: a line-by-line port of the Python package wingtrade/
// (geometry, vortex-lattice method, Raymer drag build-up, bending-material mass, study).
// tests/js/check_port.mjs checks it against the Python results for every study design.
// Units SI; body axes x aft, y starboard, z up.

export const G0 = 9.80665;

// ------------------------------------------------------------------ atmosphere (ISA 1976)
export function isa(h) {
  const R = 287.05287, T0 = 288.15, P0 = 101325, L = 0.0065;
  if (!(h >= 0 && h <= 11000)) throw new Error("troposphere model valid for 0 <= h <= 11000 m");
  const T = T0 - L * h, p = P0 * Math.pow(T / T0, G0 / (R * L)), rho = p / (R * T);
  return { T, p, rho, a: Math.sqrt(1.4 * R * T), mu: 1.716e-5 * Math.pow(T / 273.15, 1.5) * (273.15 + 110.4) / (T + 110.4) };
}

// ------------------------------------------------------------------ planform
export class Wing {
  constructor({ S, AR, taper = 1, sweep_c4 = 0, twist_tip = 0, planform = "trapezoid", t_c = 0.12 }) {
    Object.assign(this, { S, AR, taper, sweep_c4, twist_tip, planform, t_c });
    this.b = Math.sqrt(AR * S);
    this.c_root = planform === "elliptic" ? 4 * S / (Math.PI * this.b) : 2 * S / (this.b * (1 + taper));
  }
  chord(y) {
    const eta = Math.abs(y) / (0.5 * this.b);
    if (this.planform === "elliptic") return this.c_root * Math.sqrt(Math.max(1 - eta * eta, 0));
    return this.c_root * (1 - (1 - this.taper) * eta);
  }
  x_le(y) { const a = Math.abs(y); return a * Math.tan(this.sweep_c4) + 0.25 * this.c_root - 0.25 * this.chord(a); }
  twist(y) { return this.twist_tip * Math.abs(y) / (0.5 * this.b); }
  mac() {
    const n = 4000, h = 0.5 * this.b / n;
    let num = 0, den = 0;
    for (let i = 0; i <= n; i++) {
      const c = this.chord(i * h), w = i === 0 || i === n ? 0.5 : 1;
      num += w * c * c; den += w * c;
    }
    return num / den;
  }
  sweep_at(frac) {
    if (this.planform === "elliptic") return 0;
    return Math.atan(Math.tan(this.sweep_c4) - 4 / this.AR * (frac - 0.25) * (1 - this.taper) / (1 + this.taper));
  }
}

// Full-span lattice, cosine spanwise spacing, uniform chordwise; bound vortex at panel 1/4
// chord, control point at 3/4 chord (same as wingtrade.geometry.make_mesh)
export function makeMesh(wing, nSpan = 40, nChord = 4) {
  const yE = [], A = [], B = [], cp = [], strip = [], tw = [];
  for (let k = 0; k <= nSpan; k++) yE.push(0.5 * wing.b * Math.cos(Math.PI - Math.PI * k / nSpan));
  const yM = [], dy = [], cM = [];
  for (let j = 0; j < nSpan; j++) {
    const ya = yE[j], yb = yE[j + 1], ym = 0.5 * (ya + yb);
    yM.push(ym); dy.push(yb - ya); cM.push(wing.chord(ym));
    const ca = wing.chord(ya), cb = wing.chord(yb), cm = wing.chord(ym), xa = wing.x_le(ya), xb = wing.x_le(yb), xm = wing.x_le(ym);
    for (let i = 0; i < nChord; i++) {
      const f0 = i / nChord, f1 = (i + 1) / nChord, fq = f0 + 0.25 * (f1 - f0), ft = f0 + 0.75 * (f1 - f0);
      A.push([xa + fq * ca, ya, 0]); B.push([xb + fq * cb, yb, 0]); cp.push([xm + ft * cm, ym, 0]);
      strip.push(j); tw.push(wing.twist(ym));
    }
  }
  return { A, B, cp, strip, y_edges: yE, y_mid: yM, dy, twist_cp: tw, chord_mid: cM, n_span: nSpan, n_chord: nChord };
}

// ------------------------------------------------------------------ Biot-Savart
const EPS = 1e-10;
function segVel(P, A, B, out) {        // unit segment A->B at P, adds to out
  const r1x = P[0] - A[0], r1y = P[1] - A[1], r1z = P[2] - A[2];
  const r2x = P[0] - B[0], r2y = P[1] - B[1], r2z = P[2] - B[2];
  const cx = r1y * r2z - r1z * r2y, cy = r1z * r2x - r1x * r2z, cz = r1x * r2y - r1y * r2x;
  const c2 = cx * cx + cy * cy + cz * cz;
  if (!(c2 > EPS * EPS)) return;
  const n1 = Math.max(Math.hypot(r1x, r1y, r1z), EPS), n2 = Math.max(Math.hypot(r2x, r2y, r2z), EPS);
  const r0x = B[0] - A[0], r0y = B[1] - A[1], r0z = B[2] - A[2];
  const dot = r0x * (r1x / n1 - r2x / n2) + r0y * (r1y / n1 - r2y / n2) + r0z * (r1z / n1 - r2z / n2);
  const k = dot / (4 * Math.PI * c2);
  out[0] += cx * k; out[1] += cy * k; out[2] += cz * k;
}
function semiVel(P, A, s, out) {      // unit vortex from A to +infinity along +x, times sign s
  const rx = P[0] - A[0], ry = P[1] - A[1], rz = P[2] - A[2];
  const dx = 0, dy_ = -rz, dz = ry;                 // d x r with d = (1,0,0)
  const c2 = dy_ * dy_ + dz * dz;
  if (!(c2 > EPS * EPS)) return;
  const f = 1 + rx / Math.max(Math.hypot(rx, ry, rz), EPS);
  const k = s * f / (4 * Math.PI * c2);
  out[0] += dx * k; out[1] += dy_ * k; out[2] += dz * k;
}
export function horseshoeVel(P, A, B, out = [0, 0, 0]) {
  semiVel(P, A, -1, out); segVel(P, A, B, out); semiVel(P, B, 1, out);
  return out;
}

// ------------------------------------------------------------------ linear algebra
function luSolve(M, rhsList) {             // Gaussian elimination with partial pivoting
  const n = M.length, a = M.map(r => Float64Array.from(r)), piv = new Int32Array(n);
  for (let i = 0; i < n; i++) piv[i] = i;
  for (let k = 0; k < n; k++) {
    let p = k, mx = Math.abs(a[k][k]);
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i][k]) > mx) { mx = Math.abs(a[i][k]); p = i; }
    if (p !== k) { [a[p], a[k]] = [a[k], a[p]]; [piv[p], piv[k]] = [piv[k], piv[p]]; }
    const akk = a[k][k], rk = a[k];
    for (let i = k + 1; i < n; i++) {
      const ri = a[i], f = ri[k] / akk;
      if (f === 0) continue;
      ri[k] = f;
      for (let j = k + 1; j < n; j++) ri[j] -= f * rk[j];
    }
  }
  return rhsList.map(b0 => {
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = b0[piv[i]];
    for (let i = 0; i < n; i++) { let s = x[i]; const r = a[i]; for (let j = 0; j < i; j++) s -= r[j] * x[j]; x[i] = s; }
    for (let i = n - 1; i >= 0; i--) { let s = x[i]; const r = a[i]; for (let j = i + 1; j < n; j++) s -= r[j] * x[j]; x[i] = s / r[i]; }
    return x;
  });
}
function lstsq(X, y) {                    // Householder QR least squares (X: m x n, m >= n)
  const m = X.length, n = X[0].length, R = X.map(r => r.slice()), b = y.slice();
  for (let k = 0; k < n; k++) {
    let nrm = 0; for (let i = k; i < m; i++) nrm += R[i][k] * R[i][k];
    nrm = Math.sqrt(nrm); if (nrm === 0) continue;
    const alpha = R[k][k] > 0 ? -nrm : nrm;
    const v = new Float64Array(m); for (let i = k; i < m; i++) v[i] = R[i][k]; v[k] -= alpha;
    let vv = 0; for (let i = k; i < m; i++) vv += v[i] * v[i];
    if (vv === 0) continue;
    for (let j = k; j < n; j++) { let s = 0; for (let i = k; i < m; i++) s += v[i] * R[i][j]; s = 2 * s / vv; for (let i = k; i < m; i++) R[i][j] -= s * v[i]; }
    let s = 0; for (let i = k; i < m; i++) s += v[i] * b[i]; s = 2 * s / vv; for (let i = k; i < m; i++) b[i] -= s * v[i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= R[i][j] * x[j]; x[i] = s / R[i][i]; }
  return x;
}

// ------------------------------------------------------------------ VLM
export class VLM {
  constructor(wing, mesh) {
    this.wing = wing; this.mesh = mesh;
    const N = mesh.cp.length, AIC = new Array(N), v = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const row = new Float64Array(N);
      for (let j = 0; j < N; j++) { v[0] = v[1] = v[2] = 0; horseshoeVel(mesh.cp[i], mesh.A[j], mesh.B[j], v); row[j] = v[2]; }
      AIC[i] = row;
    }
    const [Ga, Gt] = luSolve(AIC, [new Float64Array(N).fill(-1), Float64Array.from(mesh.twist_cp, t => -t)]);
    this.G_alpha = Ga; this.G_twist = Gt;
    const strip = G => { const s = new Float64Array(mesh.n_span); mesh.strip.forEach((k, i) => s[k] += G[i]); return s; };
    this.Gs_alpha = strip(Ga); this.Gs_twist = strip(Gt);
  }
  stripGamma(alpha, tw = 1) { return this.Gs_alpha.map((g, k) => alpha * g + tw * this.Gs_twist[k]); }
  fourier(Gs, nTerms) {
    const m = this.mesh, b = this.wing.b;
    nTerms = nTerms ?? Math.max(3, Math.min(25, Math.floor(m.n_span / 4)));
    const n = []; for (let k = 1; k < 2 * nTerms; k += 2) n.push(k);
    const th = m.y_mid.map(y => Math.acos(Math.max(-1, Math.min(1, -2 * y / b))));
    const X = th.map(t => n.map(k => 2 * b * Math.sin(k * t)));
    return { n, A: lstsq(X, Array.from(Gs)) };
  }
  liftSlope() { let s = 0; this.Gs_alpha.forEach((g, k) => s += g * this.mesh.dy[k]); return 2 * s / this.wing.S; }
  alphaForCL(CL, tw = 1) {
    let s = 0; this.Gs_twist.forEach((g, k) => s += tw * g * this.mesh.dy[k]);
    return (CL - 2 * s / this.wing.S) / this.liftSlope();
  }
  coefficients(alpha, tw = 1) {
    const Gs = this.stripGamma(alpha, tw);
    let s = 0; Gs.forEach((g, k) => s += g * this.mesh.dy[k]);
    const CL = 2 * s / this.wing.S;
    const { n, A } = this.fourier(Gs);
    let c = 0; n.forEach((k, i) => c += k * A[i] * A[i]);
    const CDi = Math.PI * this.wing.AR * c;
    return { CL, CDi, e: CDi > 0 ? CL * CL / (Math.PI * this.wing.AR * CDi) : NaN, Gs };
  }
  spanLoad(CL, q, tw = 1) { const a = this.alphaForCL(CL, tw); return this.stripGamma(a, tw).map(g => 2 * q * g); }
  // velocity (per unit V_inf, unit-Gamma basis scaled by the panel solution) at point P
  inducedVelocity(P, alpha, tw = 1) {
    const out = [0, 0, 0], v = [0, 0, 0], m = this.mesh;
    for (let j = 0; j < m.A.length; j++) {
      const G = alpha * this.G_alpha[j] + tw * this.G_twist[j];
      v[0] = v[1] = v[2] = 0; horseshoeVel(P, m.A[j], m.B[j], v);
      out[0] += G * v[0]; out[1] += G * v[1]; out[2] += G * v[2];
    }
    return out;
  }
}

// ------------------------------------------------------------------ drag (Raymer Ch. 12)
export const cfTurbulent = (Re, M = 0) => 0.455 / (Math.pow(Math.log10(Re), 2.58) * Math.pow(1 + 0.144 * M * M, 0.65));
export function formFactor(t_c, sweepMaxT, M, xcm = 0.3) {
  return (1 + 0.6 / xcm * t_c + 100 * Math.pow(t_c, 4)) * (1.34 * Math.pow(M, 0.18) * Math.pow(Math.cos(sweepMaxT), 0.28));
}
export function wingCD0(wing, V, rho, mu, a, xcm = 0.3, n = 400) {
  const M = V / a, FF = formFactor(wing.t_c, wing.sweep_at(xcm), M, xcm), sw = 1.977 + 0.52 * wing.t_c, h = 0.5 * wing.b / n;
  let D = 0;
  for (let i = 0; i < n; i++) {
    const c = Math.max(wing.chord((i + 0.5) * h), 1e-9);
    D += cfTurbulent(rho * V * c / mu, M) * FF * sw * c * h;
  }
  return 2 * D / wing.S;
}

// ------------------------------------------------------------------ structure
export function bendingMoment(yMid, dy, lps) {
  const pts = [];
  yMid.forEach((y, k) => { if (y > 0) pts.push([y, lps[k] * dy[k]]); });
  pts.sort((p, q) => p[0] - q[0]);
  const y = pts.map(p => p[0]), l = pts.map(p => p[1]);
  const M = y.map((yk, k) => { let s = 0; for (let m = k; m < y.length; m++) s += l[m] * (y[m] - yk); return s; });
  let Mr = 0; l.forEach((li, k) => Mr += li * y[k]);
  return { y, M, Mroot: Mr };
}
export function bendingMass(wing, y, M, sigma = 300e6, rho_m = 2780) {
  const e = [0, ...y.slice(1).map((v, k) => 0.5 * (y[k] + v)), 0.5 * wing.b];
  let s = 0;
  y.forEach((yk, k) => { const ds = (e[k + 1] - e[k]) / Math.cos(wing.sweep_c4); s += M[k] / (wing.t_c * wing.chord(yk)) * ds; });
  return 4 * rho_m / sigma * s;
}

// ------------------------------------------------------------------ one design (as wingtrade.study.evaluate)
export function evaluate(design, cond, mesh = [60, 4], keep = false) {
  const { rho, a, mu } = isa(cond.h), V = cond.V, q = 0.5 * rho * V * V, W = cond.mass_kg * G0;
  const wing = new Wing({ S: cond.S, AR: design.AR, taper: design.taper, sweep_c4: design.sweep_deg * Math.PI / 180,
    twist_tip: design.twist_deg * Math.PI / 180, t_c: cond.t_c, planform: design.planform || "trapezoid" });
  const sol = new VLM(wing, makeMesh(wing, mesh[0], mesh[1]));
  const CL = W / (q * wing.S), alpha = sol.alphaForCL(CL);
  const { CDi, e, Gs } = sol.coefficients(alpha);
  const CD0 = wingCD0(wing, V, rho, mu, a);
  const D = q * wing.S * (CD0 + CDi);
  const CLn = cond.n_load * W / (q * wing.S), l = sol.spanLoad(CLn, q);
  const bm = bendingMoment(sol.mesh.y_mid, sol.mesh.dy, l);
  const mb = bendingMass(wing, bm.y, bm.M, cond.sigma, cond.rho_m);
  const CLc = cond.CL_stall_check ?? CL;
  const Gc = sol.stripGamma(sol.alphaForCL(CLc));
  const clc = Gc.map((g, k) => 2 * g / sol.mesh.chord_mid[k]);
  let best = -Infinity, eta = 0;
  sol.mesh.y_mid.forEach((y, k) => { if (y > 0 && clc[k] > best) { best = clc[k]; eta = y / (0.5 * wing.b); } });
  const r = { ...design, b_m: wing.b, c_root_m: wing.c_root, CL, alpha_deg: alpha * 180 / Math.PI, CLalpha_per_rad: sol.liftSlope(),
    CD0, CDi, e, L_over_D: CL / (CD0 + CDi), drag_N: D, M_root_Nm: bm.Mroot, bending_mass_kg: mb, eta_cl_max: eta,
    Mach: V / a, Re_mac: rho * V * wing.mac() / mu,
    // as wingtrade.study.evaluate: cruise CL above the guideline check CL means the linear model is extrapolated
    linear_extrapolation: CL > CLc ? 1 : 0 };
  if (keep) Object.assign(r, { _wing: wing, _sol: sol, _q: q, _alpha: alpha, _cruiseGs: Gs, _clCheck: clc, _CLcheck: CLc, _loadN: l, _bm: bm });
  return r;
}

// variables at (or beyond) the edge of the studied range, as wingtrade.study.at_limits
export function atLimits(design, grid) {
  const out = {};
  for (const [k, v] of Object.entries(grid)) {
    const lo = Math.min(...v), hi = Math.max(...v);
    if (lo === hi) continue;
    if (design[k] <= lo) out[k] = "low"; else if (design[k] >= hi) out[k] = "high";
  }
  return out;
}

export function paretoMask(F) {
  const n = F.length, mask = new Array(n).fill(true);
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    for (let j = 0; j < n; j++) {
      if (F[j].every((v, k) => v <= F[i][k]) && F[j].some((v, k) => v < F[i][k])) { mask[i] = false; break; }
    }
  }
  return mask;
}
