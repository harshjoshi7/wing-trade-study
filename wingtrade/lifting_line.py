"""Prandtl lifting-line theory solved with Glauert's Fourier-series method.

Independent reference solver used only for validation of the VLM on straight
(unswept) wings. Anderson, "Fundamentals of Aerodynamics", 6th ed., Sec. 5.3;
Glauert, "The Elements of Aerofoil and Airscrew Theory" (1926), Ch. XI.

Monoplane equation at stations theta_k (y = -b/2 cos theta):
    sum_n A_n sin(n th) (4 b / (a0 c) + n / sin th) = alpha - alpha_L0 + twist(th)
CL = pi AR A1,  CDi = pi AR sum n A_n^2,  e = 1/(1 + delta), delta = sum n (A_n/A1)^2 - 1.
"""
import numpy as np


def solve_llt(wing, alpha, n_terms=60, a0=2.0 * np.pi):
    """Return CL, CDi, e for a symmetric wing at angle `alpha` [rad] (thin aerofoil a0)."""
    n = np.arange(1, 2 * n_terms, 2)                 # odd terms (symmetric loading)
    th = np.linspace(np.pi / 2, 0, n_terms + 1)[:-1]  # half span, excludes tip
    th = (th[:-1] + th[1:]) / 2 if False else np.linspace(1e-3, np.pi / 2, n_terms)
    y = -0.5 * wing.b * np.cos(th)
    c = wing.chord(y)
    s = np.sin(th)
    M = np.sin(np.outer(th, n)) * (4.0 * wing.b / (a0 * c))[:, None] \
        + np.sin(np.outer(th, n)) * (n[None, :] / s[:, None])
    rhs = alpha + wing.twist(y)
    A = np.linalg.solve(M, rhs)
    AR = wing.AR
    CL = np.pi * AR * A[0]
    CDi = np.pi * AR * np.sum(n * A ** 2)
    return CL, CDi, CL ** 2 / (np.pi * AR * CDi)
