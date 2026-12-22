"""Validation cases. Each returns a dict with the computed value, the reference value,
the relative tolerance, the source, and pass/fail. Used by tests/ and by
validate.py (which writes results/validation.md)."""
import numpy as np

from .geometry import Wing, make_mesh
from .vlm import VLMSolution, solve
from .lifting_line import solve_llt
from .drag import cf_turbulent, cf_karman_schoenherr
from .structures import bending_moment


def _case(name, computed, reference, rtol, source, note=""):
    err = abs(computed - reference) / abs(reference)
    return dict(name=name, computed=float(computed), reference=float(reference),
                rel_err=float(err), rtol=rtol, passed=bool(err <= rtol),
                source=source, note=note)


def _uniform_mesh(wing, n_span, n_chord):
    """Uniform spanwise spacing (as used in hand-calculation textbook examples)."""
    import wingtrade.geometry as g
    cos = g.np.cos
    try:
        g.np.cos = lambda t: 1.0 - 2.0 * np.asarray(t) / np.pi
        return make_mesh(wing, n_span, n_chord)
    finally:
        g.np.cos = cos


def bertin_example():
    """Bertin & Cummings, 'Aerodynamics for Engineers', Ch. 7 VLM worked example:
    AR 5, untapered, 45 deg swept wing; 4 spanwise panels per semi-span, one chordwise.
    Published: CL_alpha = 0.0601 /deg; Gamma_n/(4 pi b V alpha) = 0.0273, 0.0287,
    0.0286, 0.0250 (root to tip). Reproduces the same discretisation exactly."""
    w = Wing(S=1.0, AR=5.0, taper=1.0, sweep_c4=np.radians(45))
    s = VLMSolution(w, _uniform_mesh(w, 8, 1))
    src = "Bertin & Cummings, Aerodynamics for Engineers, Ch. 7 worked VLM example"
    out = [_case("Bertin swept wing: CL_alpha [1/deg]", np.radians(s.lift_slope()),
                 0.0601, 0.005, src)]
    gam = s.Gs_alpha[4:] / (4 * np.pi * w.b)
    for k, ref in enumerate([0.0273, 0.0287, 0.0286, 0.0250]):
        out.append(_case(f"Bertin swept wing: Gamma_{k+1}/(4 pi b V alpha)", gam[k], ref,
                         0.01, src, "published to 3 significant figures"))
    return out


def two_d_limit():
    w = Wing(S=1.0, AR=1000.0)
    s = solve(w, 80, 4)
    return [_case("2-D limit: CL_alpha at AR = 1000 [1/rad]", s.lift_slope(),
                  2 * np.pi / (1 + 2 / 1000.0), 0.005,
                  "Thin-aerofoil theory 2 pi with lifting-line finite-span factor",
                  "flat plate, a0 = 2 pi")]


def elliptic_wing():
    out = []
    for AR, tol in [(8.0, 0.005), (20.0, 0.005)]:
        w = Wing(S=1.0, AR=AR, planform="elliptic")
        s = solve(w, 120, 4)
        a = s.alpha_for_CL(0.5)
        _, CDi, e = s.coefficients(a)
        out.append(_case(f"Elliptic AR {AR:g}: span efficiency e", e, 1.0, tol,
                         "Prandtl lifting-line: elliptic loading minimises induced drag, e = 1"))
    w = Wing(S=1.0, AR=50.0, planform="elliptic")
    out.append(_case("Elliptic AR 50: CL_alpha vs 2 pi AR/(AR+2)", solve(w, 120, 4).lift_slope(),
                     2 * np.pi * 50 / 52, 0.01,
                     "Prandtl lifting-line (exact for elliptic wing; asymptotically exact as AR -> inf)"))
    return out


def vlm_vs_llt():
    """Independent solver cross-check for straight, near-elliptic-loaded wings."""
    out = []
    for AR, taper in [(20.0, 0.4), (12.0, 0.4), (12.0, 0.15)]:
        w = Wing(S=1.0, AR=AR, taper=taper)
        s = solve(w, 120, 4)
        CL_llt, _, e_llt = solve_llt(w, 1.0)
        a = s.alpha_for_CL(0.5)
        _, _, e_vlm = s.coefficients(a)
        src = "Own Glauert lifting-line solver (Anderson, Fundamentals of Aerodynamics, Sec. 5.3)"
        out.append(_case(f"Taper {taper} AR {AR:g}: CL_alpha VLM vs LLT", s.lift_slope(), CL_llt,
                         0.02 if AR >= 20 else 0.035, src,
                         "LLT over-predicts lift slope as AR falls (no chordwise effects)"))
        out.append(_case(f"Taper {taper} AR {AR:g}: e VLM vs LLT", e_vlm, e_llt, 0.015, src))
    return out


def llt_self_check():
    w = Wing(S=1.0, AR=6.0, planform="elliptic")
    CL, CDi, e = solve_llt(w, 0.1)
    src = "Anderson, Fundamentals of Aerodynamics, Sec. 5.3.1: CL = a0 AR alpha/(AR + 2) for a0 = 2 pi"
    return [_case("LLT solver, elliptic AR 6: CL at alpha = 0.1 rad", CL, 2 * np.pi * 6 / 8 * 0.1, 1e-6, src),
            _case("LLT solver, elliptic AR 6: CDi = CL^2/(pi AR)", CDi, CL ** 2 / (np.pi * 6), 1e-6, src)]


def mesh_convergence():
    """Richardson extrapolation of CL_alpha for the trade-study default mesh."""
    w = Wing(S=1.0, AR=10.0, taper=0.4, sweep_c4=np.radians(15))
    f = [solve(w, n, 4).lift_slope() for n in (30, 60, 120)]
    p = np.log(abs(f[0] - f[1]) / abs(f[1] - f[2])) / np.log(2)
    f_ext = f[2] + (f[2] - f[1]) / (2 ** p - 1)
    return [_case("Mesh: default 60x4 CL_alpha vs Richardson extrapolation", f[1], f_ext, 0.01,
                  "Richardson extrapolation from 30/60/120 spanwise strips",
                  f"observed order p = {p:.2f}")]


def elliptic_root_bending():
    """Root bending moment of an elliptic load: centroid of a half-ellipse at 4 s/(3 pi)."""
    w = Wing(S=1.0, AR=10.0, planform="elliptic")
    s = solve(w, 160, 4)
    q, CL = 1.0, 0.5
    l = s.span_load(CL, q)
    _, _, M_root = bending_moment(s.mesh.y_mid, s.mesh.dy, l)
    L = q * w.S * CL
    ref = 0.5 * L * 4 * (0.5 * w.b) / (3 * np.pi)
    return [_case("Elliptic load: root bending moment", M_root, ref, 0.01,
                  "Statics: centroid of half-ellipse at 4s/(3 pi)")]


def skin_friction():
    return [_case(f"Turbulent Cf at Re = {Re:.0e}: Raymer vs Karman-Schoenherr",
                  cf_turbulent(Re), cf_karman_schoenherr(Re), 0.03,
                  "Schoenherr (1932) mean turbulent skin friction (independent correlation)")
            for Re in (1e6, 1e7, 1e8)]


def symmetry_and_linearity():
    w = Wing(S=1.0, AR=8.0, taper=0.5, sweep_c4=np.radians(20), twist_tip=np.radians(-3))
    s = solve(w, 40, 4)
    G = s.strip_gamma(0.07)
    asym = np.max(np.abs(G - G[::-1])) / np.max(np.abs(G))
    c1 = s.coefficients(0.05)[0]
    c2 = s.coefficients(0.10)[0]
    lin = (c2 - c1) / 0.05
    return [_case("Port/starboard symmetry of loading (max rel. diff + 1)", 1 + asym, 1.0, 1e-9,
                  "Symmetry of the geometry"),
            _case("Linearity: dCL/dalpha by finite difference vs unit solution", lin,
                  s.lift_slope(), 1e-9, "Linear potential-flow model")]


def all_cases():
    out = []
    for f in (bertin_example, two_d_limit, elliptic_wing, llt_self_check, vlm_vs_llt,
              mesh_convergence, elliptic_root_bending, skin_friction, symmetry_and_linearity):
        out += f()
    return out


def datcom_comparison():
    """Informational (not pass/fail): DATCOM/Helmbold lift slope, semi-empirical.
    CL_alpha = 2 pi A / (2 + sqrt(A^2 (1 + tan^2 L_c2) + 4)), kappa = 1 (thin aerofoil),
    incompressible. USAF DATCOM Sec. 4.1.3.2; Raymer Ch. 12."""
    rows = []
    for AR, taper, sw in [(4, 1, 0), (8, 1, 0), (8, 0.4, 0), (8, 0.4, 30), (5, 1, 45), (12, 0.3, 20)]:
        w = Wing(S=1.0, AR=AR, taper=taper, sweep_c4=np.radians(sw))
        Lc2 = w.sweep_at(0.5)
        datcom = 2 * np.pi * AR / (2 + np.sqrt(AR ** 2 * (1 + np.tan(Lc2) ** 2) + 4))
        vlm = solve(w, 120, 4).lift_slope()
        rows.append(dict(AR=AR, taper=taper, sweep=sw, vlm=vlm, datcom=datcom,
                         diff=(vlm - datcom) / datcom))
    return rows
