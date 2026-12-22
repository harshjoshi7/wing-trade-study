"""Parametric trade study: evaluate every design in a full-factorial grid and find the
Pareto front of (cruise wing drag, bending-material mass), both minimised."""
import csv
import itertools
import json
import time
import numpy as np

from .atmosphere import isa, G0
from .geometry import Wing
from .vlm import solve
from .drag import wing_cd0
from .structures import bending_moment, bending_material_mass


def evaluate(design, cond, mesh=(60, 4)):
    """Evaluate one design. design: dict(AR, taper, sweep_deg, twist_deg).
    cond: dict(mass_kg, S, h, V, n_load, t_c, sigma, rho_m)."""
    T, p, rho, a, mu = isa(cond["h"])
    V = cond["V"]
    q = 0.5 * rho * V ** 2
    W = cond["mass_kg"] * G0
    wing = Wing(S=cond["S"], AR=design["AR"], taper=design["taper"],
                sweep_c4=np.radians(design["sweep_deg"]),
                twist_tip=np.radians(design["twist_deg"]), t_c=cond["t_c"])
    sol = solve(wing, *mesh)
    # cruise
    CL = W / (q * wing.S)
    alpha = sol.alpha_for_CL(CL)
    _, CDi, e = sol.coefficients(alpha)
    CD0 = wing_cd0(wing, V, rho, mu, a)
    D = q * wing.S * (CD0 + CDi)
    # manoeuvre loads (same speed, n_load * W)
    CLn = cond["n_load"] * W / (q * wing.S)
    l = sol.span_load(CLn, q)
    y, M, M_root = bending_moment(sol.mesh.y_mid, sol.mesh.dy, l)
    m_b = bending_material_mass(wing, y, M, cond["sigma"], cond["rho_m"])
    # spanwise loading guideline: where does local cl peak at the check CL? This is a load-shape
    # heuristic for root-first stall progression, not a stall prediction (the model is linear).
    CL_chk = cond.get("CL_stall_check", CL)
    Gs = sol.strip_gamma(sol.alpha_for_CL(CL_chk))
    cl_local = 2.0 * Gs / sol.mesh.chord_mid
    half = sol.mesh.y_mid > 0
    eta_clmax = float(sol.mesh.y_mid[half][np.argmax(cl_local[half])] / (0.5 * wing.b))
    return dict(design, b_m=wing.b, c_root_m=wing.c_root, CL=CL,
                alpha_deg=np.degrees(alpha), CLalpha_per_rad=sol.lift_slope(),
                CD0=CD0, CDi=CDi, e=e, L_over_D=CL / (CD0 + CDi), drag_N=D,
                M_root_Nm=M_root, bending_mass_kg=m_b, eta_cl_max=eta_clmax,
                Mach=V / a, Re_mac=rho * V * wing.mac() / mu,
                # 1 when the cruise CL exceeds the guideline check CL: the linear, inviscid model
                # (no stall, no CL_max) is then extrapolated and CL, alpha and drag are not physical
                linear_extrapolation=int(CL > CL_chk))


def pareto_mask(F):
    """Non-dominated rows of F (n, k), all objectives minimised."""
    F = np.asarray(F, float)
    n = len(F)
    mask = np.ones(n, bool)
    for i in range(n):
        if not mask[i]:
            continue
        dominated = np.all(F <= F[i], axis=1) & np.any(F < F[i], axis=1)
        if dominated.any():
            mask[i] = False
    return mask


def at_limits(design, grid):
    """Design variables at (or beyond) the edge of the studied range: {name: "low" or "high"}.
    A better value could lie outside the range. Variables with a single grid value are fixed."""
    out = {}
    for k, v in grid.items():
        if len(set(v)) > 1:
            if design[k] <= min(v):
                out[k] = "low"
            elif design[k] >= max(v):
                out[k] = "high"
    return out


def run(config_path, out_csv):
    cfg = json.load(open(config_path))
    cond, grid = cfg["condition"], cfg["grid"]
    keys = ["AR", "taper", "sweep_deg", "twist_deg"]
    rows = []
    t0 = time.time()
    for vals in itertools.product(*(grid[k] for k in keys)):
        rows.append(evaluate(dict(zip(keys, vals)), cond, tuple(cfg.get("mesh", (60, 4)))))
    eta_max = cfg.get("constraints", {}).get("eta_cl_peak_max", 1.0)
    for r in rows:
        r["feasible"] = int(r["eta_cl_max"] <= eta_max)
        r["n_at_limit"] = len(at_limits(r, grid))
    feas = np.array([r["feasible"] for r in rows], bool)
    F = np.array([[r["drag_N"], r["bending_mass_kg"]] for r in rows])
    mask = np.zeros(len(rows), bool)
    mask[feas] = pareto_mask(F[feas])
    for r, m in zip(rows, mask):
        r["pareto"] = int(m)
    with open(out_csv, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return rows, time.time() - t0
