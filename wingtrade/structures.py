"""Wing bending loads and an idealised bending-material mass.

Spanwise lift l(y) from the VLM at the manoeuvre load factor is integrated to the
shear and bending moment along the span (wing treated as a cantilever from the
centreline, no inertia relief, no fuselage carry-through structure).

Bending material: two spar caps (upper/lower) of area A(y) = M(y) / (sigma h(y)),
h(y) = (t/c) c(y) (cap separation approximated by the section depth). The structural
(swept) length element is ds = dy / cos(Lambda_c4). Mass of both halves:
    m_b = 2 halves * 2 caps * rho_m / sigma * integral M / h ds
This is a ranking metric, not a weight estimate: skins, ribs, shear webs, secondary
structure and buckling are not modelled.
"""
import numpy as np


def bending_moment(y_mid, dy, lift_per_span):
    """Bending moment at each strip station of the starboard half (y >= 0) [N m].
    Returns (y, M) sorted from root to tip."""
    sel = y_mid > 0
    y = y_mid[sel]
    l = lift_per_span[sel] * dy[sel]          # strip lift [N]
    order = np.argsort(y)
    y, l = y[order], l[order]
    M = np.array([np.sum(l[k:] * (y[k:] - yk)) for k, yk in enumerate(y)])
    M_root = np.sum(l * y)
    return y, M, M_root


def bending_material_mass(wing, y, M, sigma=300e6, rho_m=2780.0):
    """Idealised spar-cap mass [kg] (defaults: aluminium-alloy-like allowable/density,
    a stated assumption, not a material specification)."""
    h = wing.t_c * wing.chord(y)
    y_edges = np.concatenate([[0.0], 0.5 * (y[:-1] + y[1:]), [0.5 * wing.b]])
    ds = np.diff(y_edges) / np.cos(wing.sweep_c4)
    return 4.0 * rho_m / sigma * np.sum(M / h * ds)
