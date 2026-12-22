"""Run the trade study and draw the plots.
Usage: python run_study.py [configs/light_twin.json]"""
import csv
import os
import sys
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from wingtrade.study import run, evaluate, at_limits
from wingtrade.geometry import Wing
from wingtrade.vlm import solve
from wingtrade.atmosphere import isa, G0

INK, INK2, GRID = "#1f1f1f", "#6b6b6b", "#e6e6e6"
BLUES = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac", "#0e3d7e"]
FRONT = "#f47230"


def style(ax):
    ax.grid(True, color=GRID, lw=0.8)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    for s in ("left", "bottom"):
        ax.spines[s].set_color(INK2)
    ax.tick_params(colors=INK2)


def main(cfg_path):
    os.makedirs("results", exist_ok=True)
    name = os.path.splitext(os.path.basename(cfg_path))[0]
    out_csv = f"results/{name}_designs.csv"
    rows, dt = run(cfg_path, out_csv)
    print(f"{len(rows)} designs evaluated in {dt:.1f} s -> {out_csv}")
    D = np.array([r["drag_N"] for r in rows])
    m = np.array([r["bending_mass_kg"] for r in rows])
    AR = np.array([r["AR"] for r in rows])
    par = np.array([r["pareto"] for r in rows], bool)
    feas = np.array([r["feasible"] for r in rows], bool)
    ARs = sorted(set(AR))
    n_ext = sum(r["linear_extrapolation"] for r in rows)
    ext_note = (f"WARNING: cruise CL {rows[0]['CL']:.3f} is above the guideline check CL; the linear, inviscid "
                f"model has no stall or CL_max, so {n_ext} of {len(rows)} results are linear extrapolations, "
                "not physical predictions.\n\n") if n_ext else ""
    if n_ext:
        print(ext_note.strip())

    # Figure 1: Pareto front
    fig, ax = plt.subplots(figsize=(8, 5.2), dpi=150)
    ax.scatter(m[~feas], D[~feas], s=14, color="#c8c8c8", zorder=1,
               label="Infeasible: cl peak outboard of limit")
    for k, a in enumerate(ARs):
        sel = (AR == a) & feas
        ax.scatter(m[sel], D[sel], s=14, color=BLUES[k % len(BLUES)], label=f"AR {a:g}",
                   edgecolor="white", linewidth=0.4, zorder=2)
    o = np.argsort(m[par])
    ax.plot(m[par][o], D[par][o], color=FRONT, lw=2, zorder=3, label="Pareto front")
    ax.scatter(m[par], D[par], s=40, facecolor="none", edgecolor=FRONT, lw=1.5, zorder=4)
    ax.set_xlabel("Idealised bending-material mass at 2.5 g [kg]", color=INK)
    ax.set_ylabel("Wing drag at cruise [N]", color=INK)
    ax.set_title(f"Wing trade study: {len(rows)} designs, {par.sum()} non-dominated (feasible {feas.sum()})", color=INK, loc="left")
    style(ax)
    ax.legend(frameon=False, fontsize=8, ncol=2, labelcolor=INK)
    fig.tight_layout()
    fig.savefig(f"results/{name}_pareto.png")
    plt.close(fig)

    # Figure 2: parameters along the front
    front = sorted([r for r in rows if r["pareto"]], key=lambda r: r["bending_mass_kg"])
    if not front:
        # No design meets the constraints, so there is no trade front. Keep the evaluated
        # rows (CSV and Figure 1 already written) and skip outputs that need a feasible design.
        with open(f"results/{name}_pareto_front.md", "w", encoding="utf-8") as f:
            f.write(ext_note + f"0 feasible designs out of {len(rows)} evaluated: no trade front. "
                    f"See {out_csv} for every evaluated design.\n")
        print(f"0 feasible designs out of {len(rows)} evaluated: no trade front; "
              "front-variable and cl-distribution plots skipped")
        return rows
    fig, axs = plt.subplots(2, 2, figsize=(9, 5.5), dpi=150, sharex=True)
    xs = [r["bending_mass_kg"] for r in front]
    for ax, key, lab in zip(axs.flat, ["AR", "taper", "sweep_deg", "twist_deg"],
                            ["Aspect ratio", "Taper ratio", "Sweep c/4 [deg]", "Tip twist [deg]"]):
        ax.plot(xs, [r[key] for r in front], color=BLUES[5], ls="none", marker="o", ms=4)
        ax.set_ylabel(lab, color=INK)
        style(ax)
    for ax in axs[1]:
        ax.set_xlabel("Bending-material mass [kg]", color=INK)
    fig.suptitle("Design variables along the Pareto front (low mass -> low drag)", color=INK, x=0.02, ha="left")
    fig.tight_layout()
    fig.savefig(f"results/{name}_front_variables.png")
    plt.close(fig)

    # Figure 3: spanwise cl distribution of three front designs
    import json
    cfg = json.load(open(cfg_path))
    cond, grid = cfg["condition"], cfg["grid"]
    T, p, rho, a, mu = isa(cond["h"])
    q = 0.5 * rho * cond["V"] ** 2
    picks = [front[0], front[len(front) // 2], front[-1]]
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
    for r, col in zip(picks, [BLUES[2], BLUES[5], BLUES[8]]):
        w = Wing(S=cond["S"], AR=r["AR"], taper=r["taper"], sweep_c4=np.radians(r["sweep_deg"]),
                 twist_tip=np.radians(r["twist_deg"]), t_c=cond["t_c"])
        s = solve(w, 60, 4)
        al = s.alpha_for_CL(r["CL"])
        Gs = s.strip_gamma(al)
        half = s.mesh.y_mid > 0
        eta = s.mesh.y_mid[half] / (0.5 * w.b)
        ax.plot(eta, (2 * Gs / s.mesh.chord_mid)[half], color=col, lw=2,
                label=f"AR {r['AR']:g}, taper {r['taper']}, sweep {r['sweep_deg']} deg, twist {r['twist_deg']} deg")
    ax.set_xlabel("Spanwise station 2y/b", color=INK)
    ax.set_ylabel("Local lift coefficient at cruise CL", color=INK)
    ax.set_title("Local cl along the span for three Pareto designs", color=INK, loc="left")
    style(ax)
    ax.legend(frameon=False, fontsize=8, labelcolor=INK)
    fig.tight_layout()
    fig.savefig(f"results/{name}_cl_distribution.png")
    plt.close(fig)

    # Summary table of the front
    with open(f"results/{name}_pareto_front.md", "w", encoding="utf-8") as f:
        f.write(ext_note + "The feasibility column is a spanwise-loading guideline (local cl peak inboard of the limit "
                "at the check CL), not a stall prediction.\n\n")
        lim = [at_limits(r, grid) for r in front]
        names = dict(AR="aspect ratio", taper="taper", sweep_deg="sweep", twist_deg="twist")
        f.write(f"{sum(bool(x) for x in lim)} of {len(front)} front designs have a variable at the edge of the studied range ("
                + ", ".join(f"{n} {sum(k in x for x in lim)}" for k, n in names.items())
                + "). For these, a better value could lie outside the range.\n\n")
        f.write("| AR | Taper | Sweep [deg] | Twist [deg] | Span [m] | CL | alpha [deg] | CD0 | CDi | e | L/D (wing) | Drag [N] | M_root at n [kN m] | Bending mass [kg] | eta at max cl | At study limit |\n")
        f.write("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n")
        for r, x in zip(front, lim):
            f.write(f"| {r['AR']:g} | {r['taper']} | {r['sweep_deg']} | {r['twist_deg']} | {r['b_m']:.2f} | {r['CL']:.3f} | "
                    f"{r['alpha_deg']:.2f} | {r['CD0']:.5f} | {r['CDi']:.5f} | {r['e']:.3f} | {r['L_over_D']:.1f} | "
                    f"{r['drag_N']:.0f} | {r['M_root_Nm']/1e3:.1f} | {r['bending_mass_kg']:.1f} | {r['eta_cl_max']:.2f} | "
                    f"{', '.join(names[k] for k in x) or '-'} |\n")
    print(f"Pareto front: {len(front)} designs -> results/{name}_pareto_front.md")
    print(f"Mach {rows[0]['Mach']:.3f}, cruise CL {rows[0]['CL']:.3f}")
    print(f"Drag range {D.min():.0f}-{D.max():.0f} N; bending mass range {m.min():.1f}-{m.max():.1f} kg")
    return rows


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "configs/light_twin.json")
