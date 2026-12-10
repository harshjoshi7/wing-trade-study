"""Vortex-lattice method (VLM) for a planar wing in incompressible potential flow.

Method (Katz & Plotkin, "Low-Speed Aerodynamics", 2nd ed., Ch. 12; Bertin & Cummings,
"Aerodynamics for Engineers", Ch. 7):
  * each panel carries a horseshoe vortex: bound segment on the panel 1/4-chord line,
    two trailing legs running to x -> +infinity parallel to the free stream;
  * flow tangency (zero normal velocity) is enforced at each panel's 3/4-chord point;
  * the boundary condition is linearised (planar wake, small angles):
        sum_j  w_ij * Gamma_j = -V * sin(alpha + twist_i);
  * lift from Kutta-Joukowski on the bound segments, induced drag in the Trefftz
    plane from the trailing-vortex sheet (more accurate than near-field integration).

All results are linear in angle of attack and twist, so a solution is stored as two
unit solutions (alpha = 1 rad, twist only) that can be superposed.
"""
import numpy as np

FAR = 1.0e5  # trailing legs end this many spans downstream (relative error ~ 1/FAR)


def _segment_velocity(P, A, B, eps=1e-10):
    """Velocity at points P (m,3) induced by unit-strength straight segments A->B (n,3).
    Returns (m, n, 3). Biot-Savart law, Katz & Plotkin Eq. 10.115."""
    r1 = P[:, None, :] - A[None, :, :]
    r2 = P[:, None, :] - B[None, :, :]
    r0 = (B - A)[None, :, :]
    cross = np.cross(r1, r2)
    c2 = np.einsum("mnk,mnk->mn", cross, cross)
    n1 = np.linalg.norm(r1, axis=2)
    n2 = np.linalg.norm(r2, axis=2)
    dot = np.einsum("mnk,mnk->mn", r0, r1 / np.maximum(n1, eps)[..., None]
                    - r2 / np.maximum(n2, eps)[..., None])
    with np.errstate(divide="ignore", invalid="ignore"):
        k = np.where(c2 > eps * eps, dot / (4.0 * np.pi * c2), 0.0)
    return cross * k[..., None]


def _semi_infinite_velocity(P, A, d, eps=1e-10):
    """Velocity at P (m,3) from unit vortices starting at A (n,3) and running to
    infinity along unit vector d (circulation sense A -> infinity).
    Limit of the segment formula: v = (d x r)(1 + d.r/|r|) / (4 pi |d x r|^2)."""
    r = P[:, None, :] - A[None, :, :]
    dxr = np.cross(np.broadcast_to(d, r.shape), r)
    c2 = np.einsum("mnk,mnk->mn", dxr, dxr)
    nr = np.linalg.norm(r, axis=2)
    f = 1.0 + (r @ d) / np.maximum(nr, eps)
    with np.errstate(divide="ignore", invalid="ignore"):
        k = np.where(c2 > eps * eps, f / (4.0 * np.pi * c2), 0.0)
    return dxr * k[..., None]


def horseshoe_velocity(P, A, B, span=None):
    """Velocity at P induced by unit horseshoe vortices (inf -> A -> B -> inf),
    trailing legs parallel to +x (planar-wake assumption)."""
    d = np.array([1.0, 0.0, 0.0])
    return (-_semi_infinite_velocity(P, A, d)
            + _segment_velocity(P, A, B)
            + _semi_infinite_velocity(P, B, d))


class VLMSolution:
    """Unit solutions of a mesh; combine with `.at(alpha, twist_scale)`."""

    def __init__(self, wing, mesh):
        self.wing, self.mesh = wing, mesh
        V = horseshoe_velocity(mesh.cp, mesh.A, mesh.B, wing.b)
        self.AIC = V[:, :, 2]                      # normal (z) velocity influence
        # Unit solutions (V_inf = 1): sin(alpha) ~ alpha in the linearised BC.
        self.G_alpha = np.linalg.solve(self.AIC, -np.ones(len(mesh.cp)))
        self.G_twist = np.linalg.solve(self.AIC, -mesh.twist_cp)
        ns = mesh.n_span
        self._strip = lambda G: np.bincount(mesh.strip, weights=G, minlength=ns)
        self.Gs_alpha = self._strip(self.G_alpha)
        self.Gs_twist = self._strip(self.G_twist)

    # ---- spanwise quantities (V_inf = 1, so Gamma is per unit speed) --------------
    def strip_gamma(self, alpha, twist_scale=1.0):
        return alpha * self.Gs_alpha + twist_scale * self.Gs_twist

    def trefftz_downwash(self, Gs):
        """Downwash at strip midpoints in the Trefftz plane (per unit V_inf).
        Trailing filaments sit at strip edges with strength = jump in Gamma."""
        m = self.mesh
        Gpad = np.concatenate([[0.0], Gs, [0.0]])
        dG = np.diff(Gpad)                      # strength shed at each edge (n_span+1)
        # 2-D point vortex of strength -dG at y_k (horseshoe sign convention);
        # w(y) = sum dG_k / (2*pi*(y - y_k)) gives downwash (negative w) for lift.
        d = m.y_mid[:, None] - m.y_edges[None, :]
        return (dG[None, :] / (2.0 * np.pi * d)).sum(axis=1)

    def fourier_coeffs(self, Gs, n_terms=None):
        """Least-squares fit Gamma(theta) = 2 b sum A_n sin(n theta), y = -(b/2) cos theta.
        Odd terms only (symmetric loading). Glauert's series gives the Trefftz-plane
        induced drag exactly for the fitted loading: CDi = pi AR sum n A_n^2."""
        m, b = self.mesh, self.wing.b
        th = np.arccos(np.clip(-2.0 * m.y_mid / b, -1, 1))
        if n_terms is None:
            n_terms = max(3, min(25, m.n_span // 4))
        n = np.arange(1, 2 * n_terms, 2)
        X = 2.0 * b * np.sin(np.outer(th, n))
        A, *_ = np.linalg.lstsq(X, Gs, rcond=None)
        return n, A

    def coefficients(self, alpha, twist_scale=1.0):
        """CL (Kutta-Joukowski), CDi (Trefftz plane, Glauert series), span efficiency e.
        V_inf = 1, so coefficients are independent of speed."""
        m, w = self.mesh, self.wing
        Gs = self.strip_gamma(alpha, twist_scale)
        CL = 2.0 * np.sum(Gs * m.dy) / w.S                 # rho = V = 1
        n, A = self.fourier_coeffs(Gs)
        CDi = np.pi * w.AR * np.sum(n * A ** 2)
        e = CL ** 2 / (np.pi * w.AR * CDi) if CDi > 0 else np.nan
        return CL, CDi, e

    def coefficients_trefftz_direct(self, alpha, twist_scale=1.0):
        """Induced drag from discrete Trefftz-plane filaments (cross-check only;
        midpoint collocation, first-order accurate near the tips)."""
        m, w = self.mesh, self.wing
        Gs = self.strip_gamma(alpha, twist_scale)
        wi = self.trefftz_downwash(Gs)
        CDi = abs(np.sum(Gs * wi * m.dy)) / w.S
        return CDi

    def lift_slope(self):
        return 2.0 * np.sum(self.Gs_alpha * self.mesh.dy) / self.wing.S

    def alpha_for_CL(self, CL, twist_scale=1.0):
        CL_twist = 2.0 * np.sum(twist_scale * self.Gs_twist * self.mesh.dy) / self.wing.S
        return (CL - CL_twist) / self.lift_slope()

    def span_load(self, CL, q, twist_scale=1.0):
        """Lift per unit span l(y) [N/m] at strip midpoints for wing CL and dyn. pressure q.
        With V=rho=1 normalisation, l = rho V^2 * Gamma_unit = 2 q Gamma_unit."""
        a = self.alpha_for_CL(CL, twist_scale)
        return 2.0 * q * self.strip_gamma(a, twist_scale)


def solve(wing, n_span=40, n_chord=4):
    from .geometry import make_mesh
    return VLMSolution(wing, make_mesh(wing, n_span, n_chord))
