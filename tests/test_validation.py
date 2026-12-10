import numpy as np
import pytest

from wingtrade.validation import all_cases
from wingtrade.study import pareto_mask, evaluate

CASES = all_cases()


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_reference_case(case):
    assert case["passed"], (f"{case['name']}: computed {case['computed']:.6g}, reference "
                            f"{case['reference']:.6g}, rel. err {case['rel_err']:.2e} > {case['rtol']}")


def test_pareto_mask_simple():
    F = np.array([[1, 5], [2, 3], [3, 4], [4, 1], [2, 3.5]])
    assert pareto_mask(F).tolist() == [True, True, False, True, False]


def test_evaluate_trends():
    """Physical trends: higher AR -> less induced drag, more bending material."""
    cond = dict(mass_kg=5000, S=25, h=2000, V=90, n_load=2.5, t_c=0.12, sigma=300e6, rho_m=2780)
    lo = evaluate(dict(AR=6, taper=0.4, sweep_deg=0, twist_deg=0), cond, (40, 4))
    hi = evaluate(dict(AR=12, taper=0.4, sweep_deg=0, twist_deg=0), cond, (40, 4))
    assert hi["CDi"] < lo["CDi"]
    assert hi["bending_mass_kg"] > lo["bending_mass_kg"]
    from wingtrade.atmosphere import isa
    rho = isa(2000)[2]
    assert lo["CL"] * 0.5 * rho * 90 ** 2 * 25 == pytest.approx(5000 * 9.80665, rel=1e-12)


def test_isa_sea_level_and_tropopause():
    from wingtrade.atmosphere import isa
    T, p, rho, a, mu = isa(0.0)
    assert (T, p) == (288.15, 101325.0)
    assert rho == pytest.approx(1.225, abs=5e-4)          # US Std Atm 1976 table value
    T, p, *_ = isa(11000.0)
    assert T == pytest.approx(216.65)
    assert p == pytest.approx(22632.06, rel=1e-4)          # US Std Atm 1976, 11 km
