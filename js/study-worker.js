// Runs the full-factorial trade study off the main thread (same as wingtrade.study.run).
import { evaluate, paretoMask } from "./wing.js";

onmessage = e => {
  const { id, cond, grid, mesh, etaMax } = e.data;
  const keys = ["AR", "taper", "sweep_deg", "twist_deg"], combos = [[]];
  for (const k of keys) { const next = []; for (const c of combos) for (const v of grid[k]) next.push([...c, v]); combos.splice(0, combos.length, ...next); }
  const rows = [];
  combos.forEach((vals, i) => {
    rows.push(evaluate(Object.fromEntries(keys.map((k, j) => [k, vals[j]])), cond, mesh));
    if (i % 20 === 19) postMessage({ id, progress: (i + 1) / combos.length });
  });
  rows.forEach(r => r.feasible = r.eta_cl_max <= etaMax ? 1 : 0);
  const idx = rows.map((_, i) => i).filter(i => rows[i].feasible);
  const m = paretoMask(idx.map(i => [rows[i].drag_N, rows[i].bending_mass_kg]));
  rows.forEach(r => r.pareto = 0);
  idx.forEach((i, k) => { if (m[k]) rows[i].pareto = 1; });
  postMessage({ id, done: true, rows });
};
