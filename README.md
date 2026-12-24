# Wing trade study: vortex-lattice aerodynamics, bending loads and Pareto fronts

A parametric wing trade-study runner. It sweeps aspect ratio, taper, quarter-chord sweep and
tip twist over a full-factorial grid. For each design it:

- solves the wing aerodynamics with its own **vortex-lattice method (VLM)**;
- adds profile drag from a **component build-up**;
- integrates the spanwise load at a manoeuvre load factor to the **bending moment** and an
  idealised spar-cap mass;
- logs every design to CSV and plots the **Pareto front** of cruise drag against bending
  material.

All solvers are written in Python/NumPy; no external executables are needed. The VLM
reproduces a published textbook worked example to the printed precision (see Validation).

**Live page:** https://harshjoshi7.github.io/wing-trade-study/. The study is drawn on graph
paper, with each design as a small outline of its own wing. Pull the corners of your wing, or click
any wing on the chart to take it, and it is solved again at once. Below the chart, a 3D view shows
the local lift coefficient, the span loading against the elliptic ideal, the trailing vortex sheet
and flow particles. Change the flight condition and the whole study runs again in the background.

![The study on graph paper: cruise drag against bending material, every design drawn as a small wing, the user's wing in red](results/explorer_chart.png)

## Quick start

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe validate.py                         # reference cases -> results/validation.md
.venv\Scripts\python.exe -m pytest -q                        # same cases as automated tests
.venv\Scripts\python.exe run_study.py configs/light_twin.json   # trade study, CSV and plots
```

The study grid, flight condition and constraint live in a JSON file (`configs/light_twin.json`),
so a new study needs no code changes.

**Run the explorer locally.** The page uses JavaScript modules, so serve the `web` folder
rather than opening the file directly, then open http://127.0.0.1:8770:

```powershell
.venv\Scripts\python.exe -m http.server 8770 --bind 127.0.0.1 --directory web
```

Internet access is needed for Three.js (jsDelivr CDN, pinned to 0.170.0).

## Interactive explorer

![The 3D view: a 30 deg swept, untwisted wing is loaded towards its tips](results/explorer_swept.png)

The explorer (`web/`) runs the same analysis as the Python package, ported line by line to
JavaScript (`web/js/wing.js`). `node tests/js/check_port.mjs` re-evaluates every study design
in the browser code and compares it with `results/light_twin_designs.csv`; pytest runs it too
when Node.js is installed. Result: [`results/js_port_check.md`](results/js_port_check.md),
**15 of 15 checks pass**:

| Check | Result |
|---|---|
| All 1,350 designs: CL_alpha, alpha, CD0, CDi, e, drag, root moment, bending mass, Re | largest relative difference 1.5e-13 |
| cl-peak station, feasibility and Pareto-front membership (front of 64), number of variables at a study limit | identical for every design |
| Bertin & Cummings Ch. 7 worked example, CL_alpha = 0.0601 per deg | browser 0.06011 |
| Browser copy of the study configuration | identical to `configs/light_twin.json` |

What is drawn:

- **Wing surface:** a NACA 4-digit symmetric section of the chosen t/c, with linear twist
  about the quarter chord, shown at the cruise angle of attack. The thickness is drawn only;
  the aerodynamics stay planar, as in the solver. Colour is local cl divided by wing CL at a
  CL you choose (default 1.2, the stall-check CL). Markers show where local cl peaks, against
  the 2y/b = 0.7 guideline.
- **Span loading** at the manoeuvre load factor (the load that sizes the bending material),
  with the elliptic loading of the same total lift for comparison.
- **Trailing vortex sheet:** one filament per lattice strip edge in the planar wake, darker
  where the wing sheds more circulation.
- **Flow particles:** advected through the solved vortex system at cruise. Each strip is
  lumped into one horseshoe vortex with a smoothed core so speeds stay finite. These are
  illustrative only; no number in the panel depends on them.
- **Chart:** drag against bending material. Solid wings are on the trade front, outlined ones
  meet the loading guideline and dashed ones miss it. Where wings would overlap, one stands for
  its neighbours. The panel says how many designs that meet the guideline beat yours on both counts.
- **Study limits:** the panel names every variable of your design that is at or beyond the edge
  of the studied range. A better value could lie outside the range there.
- **Keys:** `F`, `S` and `L` switch the flow, the vortex sheet and the span loading, `V` resets
  the 3D view.

## Physics and method

| Item | Model | Source |
|---|---|---|
| Lift, span loading | Horseshoe-vortex VLM. Bound vortex at 1/4 panel chord, control point at 3/4 chord, cosine spanwise spacing, trailing legs to infinity along +x. Linearised flow tangency `sum w_ij Gamma_j = -V sin(alpha + twist)` | Katz & Plotkin, *Low-Speed Aerodynamics*, Ch. 12; Bertin & Cummings, *Aerodynamics for Engineers*, Ch. 7 |
| Lift force | Kutta-Joukowski on the bound segments, `L' = rho V Gamma` | as above |
| Induced drag | Trefftz plane. The strip circulation is fitted with Glauert's sine series, so `CDi = pi AR sum n A_n^2` (a direct discrete-filament sum is kept as a cross-check) | Glauert (1926); Anderson, *Fundamentals of Aerodynamics*, Sec. 5.3 |
| Independent check solver | Prandtl lifting line, Glauert's Fourier solution (straight wings only) | Anderson, Sec. 5.3 |
| Profile drag | Raymer component build-up: turbulent `Cf = 0.455/[(log10 Re)^2.58 (1+0.144 M^2)^0.65]` per strip (local-chord Reynolds number); form factor `[1 + 0.6/(x/c)_m t/c + 100 (t/c)^4][1.34 M^0.18 cos(Lambda_m)^0.28]`; `S_wet = S (1.977 + 0.52 t/c)` | Raymer, *Aircraft Design: A Conceptual Approach*, Ch. 12 |
| Atmosphere | ISA troposphere; Sutherland viscosity | U.S. Standard Atmosphere 1976; White, *Viscous Fluid Flow* |
| Bending | Cantilever from the centreline, `M(y) = sum l_k (y_k - y)` at load factor n | Statics |
| Bending material | Two spar caps, area `A = M/(sigma h)`, `h = (t/c) c(y)`, along the swept structural length `ds = dy / cos Lambda`; mass `= 4 rho_m/sigma integral M/h ds` (both halves) | Beam bending; a ranking metric only |
| Stall-progression constraint | Local `cl(y)` from the VLM at a stall-check CL (1.2). The peak must lie inboard of `2y/b = 0.7` | Conceptual-design guideline; shape only (linear model) |

### Assumptions and units

- SI units throughout: m, kg, N, Pa, rad (degrees only in inputs and plots).
- Incompressible, inviscid, attached flow for the lift and load distribution. The study point is
  Mach 0.27, so compressibility (about 4% on lift slope by Prandtl-Glauert) is neglected.
- Planar wing: thin flat-plate mean surface, no dihedral, no camber. Angles of attack are
  therefore measured from the zero-lift line, which is why the tabulated alpha is about 6-8 deg
  at CL 0.48.
- Profile drag assumes fully turbulent flow on the whole reference area. There is no fuselage
  blanking, no interference drag and no lift-dependent profile drag.
- Structure: no inertia relief, fuel or engine mass, fuselage carry-through, skins, ribs, webs
  or buckling. The bending mass is a **relative** metric for ranking designs, not a wing-weight
  estimate.
- The trade-study design point (5000 kg, S = 25 m^2, 90 m/s at 2000 m, n = 2.5, t/c = 0.12,
  sigma = 300 MPa, rho_m = 2780 kg/m^3) is illustrative, not a specific aircraft.

## Validation

`validate.py` runs every reference case and writes [`results/validation.md`](results/validation.md).
The same cases run as `pytest` tests. **24 of 24 pass.**

| Case | Computed | Reference | Error | Source |
|---|---|---|---|---|
| Textbook VLM example: 45 deg swept, AR 5, untapered, 4 panels per semi-span; CL_alpha | 0.060113 /deg | 0.0601 /deg | 0.02% | Bertin & Cummings, Ch. 7 worked example |
| Same example: four circulation values Gamma/(4 pi b V alpha) | 0.02730, 0.02873, 0.02864, 0.02496 | 0.0273, 0.0287, 0.0286, 0.0250 | at most 0.15% | as above |
| 2-D limit, AR = 1000 | 6.2563 /rad | 6.2706 /rad | 0.23% | Thin-aerofoil theory |
| Elliptic wing span efficiency, AR 8 and 20 | 0.99946, 1.00002 | 1 | under 0.06% | Lifting-line theory |
| Elliptic AR 50 lift slope | 6.0315 /rad | 6.0415 /rad | 0.17% | Lifting-line, exact as AR goes to infinity |
| VLM vs own lifting-line solver, taper 0.4, AR 20 (CL_alpha, e) | 5.599, 0.9766 | 5.668, 0.9649 | 1.2%, 1.2% | Glauert lifting line |
| Same comparison at taper 0.15, AR 12 (CL_alpha, e) | 5.177, 0.9579 | 5.319, 0.9506 | 2.7%, 0.8% | as above |
| Mesh: default 60x4 lattice vs Richardson-extrapolated CL_alpha | 4.9467 | 4.9121 | 0.70% | Richardson extrapolation (observed order 0.94) |
| Elliptic load root bending moment | 0.16679 | 0.16776 | 0.58% | Half-ellipse centroid at 4s/(3 pi) |
| Raymer turbulent Cf vs Karman-Schoenherr, Re = 1e6, 1e7, 1e8 | | | 1.3-2.6% | Schoenherr (1932) |
| Symmetry and linearity | | | below 1e-15 | Exact properties of the model |

The textbook example is reproduced on its own coarse mesh, so it verifies the implementation
(Biot-Savart kernel, boundary condition, lift integration) rather than the converged physics.
The reference numbers were checked against the textbook from recollection; confirm them against
your edition.

**Informational comparison with USAF DATCOM (Helmbold) lift slope** (semi-empirical, not
pass/fail): the converged VLM is 1.8-2.8% below DATCOM for tapered wings and 4.9-6.5% below for
untapered (rectangular) wings at AR 4-8. Lifting-line theory over-predicts lift slope at low
aspect ratio. The VLM includes chordwise effects, and the differences shrink as AR rises. See the
table in `results/validation.md`.

## Results (configs/light_twin.json)

1,350 designs were evaluated (AR 6-14, taper 0.1-1.0, sweep 0-20 deg, twist 0 to -4 deg) in about
30 s. Of these, 876 meet the stall-progression constraint and 64 lie on the Pareto front. Full
data: [`results/light_twin_designs.csv`](results/light_twin_designs.csv); front table:
[`results/light_twin_pareto_front.md`](results/light_twin_pareto_front.md).

| End of the front | AR | Taper | Sweep | Twist | e | Wing L/D | Drag | Bending mass |
|---|---|---|---|---|---|---|---|---|
| Lightest | 6 | 0.2 | 0 deg | -4 deg | 0.927 | 22.7 | 2161 N | 29.8 kg |
| Lowest drag | 14 | 0.85 | 20 deg | -4 deg | 0.988 | 34.9 | 1405 N | 176.3 kg |

What the study shows:

- **Aspect ratio dominates both objectives.** The front steps through AR 6 to 14: drag falls
  by 35% while bending material rises about 5.9x.
- **High taper is favoured structurally.** It keeps the root deep and moves load inboard. Without
  washout, though, it pushes the local cl peak outboard: without
  the stall constraint, 57 of 62 front designs sit at the lowest taper, 0.1, mostly with no
  twist. The constraint makes washout (-2 to -4 deg) necessary at low taper. Washout costs some
  span efficiency, and that is the real trade.
- **The best taper is 0.2 to 0.3 for almost the whole front** (61 of 64 designs). None uses the
  two lowest studied values, 0.1 and 0.15. An earlier version of the study stopped at taper 0.25,
  and 33 of its 58 front designs sat on that limit. At equal drag the new front is up to 11%
  lighter.
- **Other limits are still active.** 50 of the 64 front designs have a variable at the edge of
  its range: aspect ratio 18, sweep 32, twist 30, taper none. The two ends in aspect ratio are the
  ends of the trade itself. The -4 deg washout limit matters: a coarser trial with up to -8 deg
  found lighter, more tapered wings that also meet the constraint, at higher drag. The last column
  of the front table lists the limits design by design.
- **Small amounts of sweep appear on the front** because, on a highly tapered wing, aft sweep
  moves load outboard (raising e) and slightly lowers Raymer's form factor. Sweep's real
  low-speed penalties are not modelled: reduced CL_max, tip-stall tendency, aeroelasticity and
  torsion structure.

![Front variables](results/light_twin_front_variables.png)
![Spanwise cl](results/light_twin_cl_distribution.png)

## Limitations

- Potential-flow VLM: no viscous stall, CL_max, aerofoil camber or thickness effects on lift.
  Linear in alpha.
- Incompressible: no Prandtl-Glauert or Gothert correction, so it is not suitable above about Mach 0.4.
- The structural metric ignores torsion, so it does not penalise sweep fully, and it ignores
  shear webs, skins and fuel/engine relief.
- The stall constraint is a load-shape heuristic, not a stall prediction. The app and the report call it the spanwise-loading guideline.
- When the cruise CL is above the guideline check CL (1.2), the linear model is being extrapolated. CL, α and drag are then not physical: for example, 9,000 kg at 50 m/s, 6,000 m and 15 m² gives CL 7.1 and α above 80°. Each evaluated row carries `linear_extrapolation` (Python CSV and browser). The app and `results/*_pareto_front.md` show a warning. The values are not clipped.
- The comparison with the study (designs that dominate, front picks, chart) belongs to the conditions it was run for. Changing a condition clears it at once, including during the 0.45 s pause before the re-run, and results from a superseded run are ignored.
- The study has one state shown by every dependent panel: running (or waiting to re-run), finished, finished with no design meeting the loading guideline, or failed. If the background calculation fails or cannot start, the chart is cleared, the comparison says so, the front buttons (Lowest drag / Best balance / Lightest) disappear, and a button to run the study again appears; changing a condition or going back to the study case also starts a new run. The front buttons are shown only when a finished study for the current conditions has a trade front.
- The design space is a grid, not an optimiser. Front resolution is limited to the grid spacing.

## Project layout

```
wingtrade/geometry.py      planform and lattice generation
wingtrade/vlm.py           vortex-lattice solver, Trefftz-plane induced drag
wingtrade/lifting_line.py  Glauert lifting-line (independent check)
wingtrade/drag.py          Raymer component build-up, Karman-Schoenherr check
wingtrade/structures.py    bending moment, idealised bending-material mass
wingtrade/atmosphere.py    ISA troposphere
wingtrade/study.py         design evaluation, constraint, Pareto filter, CSV
wingtrade/validation.py    reference cases (used by validate.py and tests/)
run_study.py               study driver and plots
web/index.html             the live page (Three.js)
web/js/wing.js             browser port of wingtrade/ (VLM, drag, structure, study)
web/js/chart.js            the study on graph paper
web/js/app.js              your wing, 3D scene, flow particles, study control
web/js/study-worker.js     runs the full study off the main thread
web/js/config.js           copy of configs/light_twin.json (checked to match)
tests/js/check_port.mjs    browser solver vs Python on all study designs
```

## Licence

MIT, see [LICENSE](LICENSE). three.js keeps its own MIT licence. The page's
typeface, Cabin, is under the SIL Open Font License (`web/fonts/`).
