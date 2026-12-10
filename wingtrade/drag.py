"""Wing profile (parasite) drag by component build-up.

Raymer, "Aircraft Design: A Conceptual Approach", Ch. 12 (component build-up method):
  turbulent flat-plate skin friction  Cf = 0.455 / [(log10 Re)^2.58 (1 + 0.144 M^2)^0.65]
  wing form factor                    FF = [1 + 0.6/(x/c)_m (t/c) + 100 (t/c)^4]
                                          * [1.34 M^0.18 (cos Lambda_m)^0.28]
  wetted area                         S_wet = S_exp (1.977 + 0.52 t/c)
The skin friction is integrated strip by strip using the local-chord Reynolds number.
Fully turbulent flow is assumed (conservative for drag). The whole reference area is
treated as exposed (no fuselage blanking); see README limitations.
"""
import numpy as np


def cf_turbulent(Re, M=0.0):
    """Prandtl-Schlichting-type turbulent flat-plate mean skin friction (Raymer Ch. 12)."""
    return 0.455 / (np.log10(Re) ** 2.58 * (1.0 + 0.144 * M ** 2) ** 0.65)


def cf_karman_schoenherr(Re, tol=1e-12):
    """Independent check: Karman-Schoenherr  1/sqrt(Cf) = 4.13 log10(Re Cf) (mean Cf).
    Schoenherr (1932); quoted in Schlichting, Boundary-Layer Theory."""
    cf = 0.003
    for _ in range(200):
        new = (4.13 * np.log10(Re * cf)) ** -2
        if abs(new - cf) < tol:
            break
        cf = new
    return cf


def form_factor(t_c, sweep_max_t, M, x_c_max=0.3):
    return (1.0 + 0.6 / x_c_max * t_c + 100.0 * t_c ** 4) * \
        (1.34 * M ** 0.18 * np.cos(sweep_max_t) ** 0.28)


def wing_cd0(wing, V, rho, mu, a, x_c_max=0.3, n=400):
    """Wing profile-drag coefficient referenced to wing.S."""
    M = V / a
    y = np.linspace(0.0, 0.5 * wing.b, n + 1)
    ym = 0.5 * (y[:-1] + y[1:])
    dy = np.diff(y)
    c = np.maximum(wing.chord(ym), 1e-9)
    Re = rho * V * c / mu
    cf = cf_turbulent(Re, M)
    swet_factor = 1.977 + 0.52 * wing.t_c
    FF = form_factor(wing.t_c, wing.sweep_at(x_c_max), M, x_c_max)
    # D/q = sum cf * FF * dS_wet over both halves
    D_over_q = 2.0 * np.sum(cf * FF * swet_factor * c * dy)
    return D_over_q / wing.S
