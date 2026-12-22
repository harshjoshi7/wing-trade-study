"""Designs on the edge of the studied range are reported, and taper is no longer cut off by the grid."""
import csv
import json
import pathlib

from wingtrade.study import at_limits

ROOT = pathlib.Path(__file__).resolve().parents[1]
GRID = json.loads((ROOT / "configs" / "light_twin.json").read_text())["grid"]


def test_at_limits():
    grid = dict(AR=[6, 10, 14], taper=[0.1, 0.4, 1.0], sweep_deg=[0], twist_deg=[0, -2, -4])
    assert at_limits(dict(AR=10, taper=0.4, sweep_deg=0, twist_deg=-2), grid) == {}      # one-value variables are fixed, not limited
    assert at_limits(dict(AR=6, taper=1.0, sweep_deg=0, twist_deg=-4), grid) == dict(AR="low", taper="high", twist_deg="low")
    assert at_limits(dict(AR=16, taper=0.4, sweep_deg=0, twist_deg=1), grid) == dict(AR="high", twist_deg="high")   # beyond the range


def test_front_is_not_cut_off_by_the_taper_grid():
    with open(ROOT / "results" / "light_twin_designs.csv", newline="") as f:
        rows = list(csv.DictReader(f))
    front = [r for r in rows if r["pareto"] == "1"]
    assert front and min(float(r["taper"]) for r in front) > min(GRID["taper"])
    assert all(int(r["n_at_limit"]) == len(at_limits({k: float(r[k]) for k in GRID}, GRID)) for r in rows)