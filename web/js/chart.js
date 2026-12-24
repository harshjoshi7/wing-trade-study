// The trade study on graph paper: every design is a small wing outline at its drag and bending
// material, drawn to one scale. The heavy grid lines are the axis values.
import { Wing } from "./wing.js";

const INK = "#17442f", RED = "#c8102e", PAPER = "#f1f7ec", FINE = "#cfe5c4", HEAVY = "#a5cf97";
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return p * [1, 2, 2.5, 5, 10].find(m => m * p >= v * 0.999); };

export function outline(d, S) {                                   // plan view in metres, nose up, [spanwise, aft]
  const w = new Wing({ S, AR: d.AR, taper: d.taper, sweep_c4: d.sweep_deg * Math.PI / 180 }), h = 0.5 * w.b;
  return { b: w.b, pts: [[-h, w.x_le(h)], [0, w.x_le(0)], [h, w.x_le(h)], [h, w.x_le(h) + w.chord(h)], [0, w.x_le(0) + w.chord(0)], [-h, w.x_le(h) + w.chord(h)]] };
}

export class Chart {
  // box(): plot area in canvas pixels; pick(design); marks: { low, knee, light } elements placed at front designs
  constructor(canvas, { box, pick, hover }) {
    Object.assign(this, { cv: canvas, g: canvas.getContext("2d"), box, rows: [], you: null, S: 25, over: null });
    canvas.addEventListener("pointermove", e => { const r = this.near(e); if (r !== this.over) { this.over = r; this.draw(); } hover(r, e); canvas.style.cursor = r ? "pointer" : ""; });
    canvas.addEventListener("pointerleave", () => { this.over = null; this.draw(); hover(null); });
    canvas.addEventListener("click", e => { const r = this.near(e, e.pointerType === "touch" ? 30 : 18); if (r) pick(r); });
  }
  set(rows, S) {
    this.rows = rows; this.S = S; this.over = null;
    if (rows.length) {
      const f = k => { const v = rows.map(r => r[k]); return [Math.min(...v), Math.max(...v)]; };
      this.range = { x: f("drag_N"), y: f("bending_mass_kg") };
    }
    this.draw();
  }
  layout() {
    const b = this.b = this.box(), r = this.range;
    const axis = ([lo, hi], px, want) => {                        // whole big squares across the plot
      const pad = 0.04 * (hi - lo || 1), step = nice((hi - lo + 2 * pad) / Math.max(2, Math.round(px / want))), a = Math.floor((lo - pad) / step) * step;
      let n = Math.ceil((hi + pad - a) / step); return { a, step, n, px: px / n };
    };
    this.ax = axis(r.x, b.w, b.w < 500 ? 72 : 96); this.ay = axis(r.y, b.h, b.w < 500 ? 60 : 76);
  }
  X(v) { return this.b.x + (v - this.ax.a) / this.ax.step * this.ax.px; }
  Y(v) { return this.b.y + this.b.h - (v - this.ay.a) / this.ay.step * this.ay.px; }
  near(e, max = 14) {
    if (!this.rows.length) return null;
    const q = this.cv.getBoundingClientRect(), x = e.clientX - q.left, y = e.clientY - q.top; let best = null, d = max;
    for (const r of this.shown) { const m = Math.hypot((this.X(r.drag_N) - x) / 1.6, this.Y(r.bending_mass_kg) - y); if (m < d) { d = m; best = r; } }
    return best;
  }
  wing(d, x, y, k) {
    const { pts } = outline(d, this.S), g = this.g, mid = (pts[1][1] + pts[4][1] + pts[2][1] + pts[3][1]) / 4;
    g.beginPath(); pts.forEach(([s, a], i) => g[i ? "lineTo" : "moveTo"](x + s * k, y + (a - mid) * k)); g.closePath();
  }
  draw() {
    const { cv, g } = this, w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
    this.range ||= { x: [1300, 2300], y: [20, 180] }; this.layout();
    const { b, ax, ay } = this;
    // paper: ten small squares to a big one
    const rule = (o, p, len, vert) => {
      for (let m = 0; m < 2; m++) {
        g.beginPath(); g.strokeStyle = m ? HEAVY : FINE; g.lineWidth = m ? 1.4 : 1;
        const s = m ? p : p / (p > 70 ? 10 : 5);
        for (let v = o - Math.ceil(o / s) * s; v < len; v += s) { const c = Math.round(v) + 0.5; vert ? (g.moveTo(c, 0), g.lineTo(c, h)) : (g.moveTo(0, c), g.lineTo(w, c)); }
        g.stroke();
      }
    };
    rule(b.x, ax.px, w, true); rule(b.y + b.h, ay.px, h, false);
    g.strokeStyle = INK; g.lineWidth = 2.5; g.beginPath(); g.moveTo(b.x, b.y - 6); g.lineTo(b.x, b.y + b.h); g.lineTo(b.x + b.w, b.y + b.h); g.stroke();
    // text sits on the paper with the grid cleared behind it
    const text = (s, x, y, { align = "left", bold = false, color = INK, size = 16 } = {}) => {
      g.font = `${bold ? 600 : 400} ${size}px Cabin, "Segoe UI", sans-serif`; g.textAlign = align; g.textBaseline = "middle";
      const m = g.measureText(s).width, x0 = align === "left" ? x : align === "right" ? x - m : x - m / 2;
      g.fillStyle = PAPER; g.fillRect(x0 - 5, y - size * 0.72, m + 10, size * 1.44); g.fillStyle = color; g.fillText(s, x, y);
    };
    const f0 = v => v.toLocaleString("en-GB", { maximumFractionDigits: 1 });
    for (let i = 0; i < ax.n; i++) if (i % (ax.px < 64 ? 2 : 1) === 0) text(f0(ax.a + i * ax.step), b.x + i * ax.px, b.y + b.h + 18, { align: "center", size: 15 });
    for (let i = 1; i <= ay.n; i++) text(f0(ay.a + i * ay.step), b.x - 10, b.y + b.h - i * ay.px, { align: "right", size: 15 });
    text("Bending material, kg", b.x - (b.x > 60 ? 44 : 34), b.y - 24, { bold: true });
    text("Cruise drag, newtons", b.x + b.w, b.y + b.h + 44, { align: "right", bold: true });

    // wings: the front first, then the rest where there is room
    const k = this.k = b.w < 500 ? 1.55 : 2.5, taken = new Set(); this.shown = [];
    const cell = r => { const cx = Math.floor(this.X(r.drag_N) / (k * 8)), cy = Math.floor(this.Y(r.bending_mass_kg) / 9); return [cx, cy]; };
    const front = this.rows.filter(r => r.pareto), rest = this.rows.filter(r => !r.pareto).sort((p, q) => q.feasible - p.feasible);
    front.forEach(r => { const [x, y] = cell(r); taken.add(x + "," + y); });
    const thin = [];
    for (const r of rest) { const [x, y] = cell(r), id = x + "," + y; if (taken.has(id)) continue; taken.add(id); thin.push(r); }
    g.lineJoin = "round";
    for (const r of thin) {
      this.wing(r, this.X(r.drag_N), this.Y(r.bending_mass_kg), k);
      g.fillStyle = PAPER; g.fill(); g.lineWidth = 1; g.strokeStyle = r.feasible ? "#4d8063" : "#a9bfa9"; g.setLineDash(r.feasible ? [] : [3, 2]); g.stroke(); g.setLineDash([]);
    }
    for (const r of front) { this.wing(r, this.X(r.drag_N), this.Y(r.bending_mass_kg), k); g.fillStyle = INK; g.fill(); g.lineWidth = 1.2; g.strokeStyle = PAPER; g.stroke(); }
    this.shown = [...front, ...thin];
    if (this.over) { this.wing(this.over, this.X(this.over.drag_N), this.Y(this.over.bending_mass_kg), k * 1.5); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 2; g.strokeStyle = RED; g.stroke(); }

    const y0 = this.you; this.youAt = null;
    if (y0 && Number.isFinite(y0.drag_N)) {
      const cl = (v, a, z) => Math.min(z, Math.max(a, v)), x = cl(this.X(y0.drag_N), b.x, b.x + b.w), y = cl(this.Y(y0.bending_mass_kg), b.y, b.y + b.h);
      const off = x !== this.X(y0.drag_N) || y !== this.Y(y0.bending_mass_kg);
      g.strokeStyle = RED; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(b.x, y); g.lineTo(x, y); g.lineTo(x, b.y + b.h); g.stroke(); g.setLineDash([]);
      this.wing(y0, x, y, k * 1.35); g.fillStyle = RED; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke();
      const s = off ? "Your wing, off the chart" : "Your wing", right = x + 34 * k / 2.5 + 130 < b.x + b.w || x < b.x + b.w / 2;
      text(s, x + (right ? 1 : -1) * (y0.b_m * k * 0.7 + 12), y, { align: right ? "left" : "right", bold: true, color: RED, size: 17 });
      this.youAt = [x, y];
    }
  }
}
