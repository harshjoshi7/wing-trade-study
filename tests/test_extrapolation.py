"""Linear-extrapolation flag: the model is linear and inviscid (no stall, no CL_max), so a cruise CL
above the guideline check CL is flagged in the evaluated row (Python and browser use the same rule)."""
import json
import pathlib
import shutil
import subprocess

import pytest

from wingtrade.study import evaluate

ROOT = pathlib.Path(__file__).resolve().parents[1]
COND = json.loads((ROOT / "configs" / "light_twin.json").read_text())["condition"]
DESIGN = dict(AR=9, taper=0.4, sweep_deg=0, twist_deg=-2)


def test_default_condition_not_extrapolated():
    r = evaluate(DESIGN, COND)
    assert r["CL"] < COND["CL_stall_check"] and r["linear_extrapolation"] == 0


def test_audit_condition_flagged():
    cond = dict(COND, mass_kg=9000, V=50, h=6000, S=15)
    r = evaluate(DESIGN, cond)
    assert r["CL"] == pytest.approx(7.135, abs=5e-4)
    assert 60 < r["alpha_deg"] < 90      # linear result (83.96 deg for this design), reported, not clipped
    assert r["linear_extrapolation"] == 1


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")
def test_browser_uses_same_flag():
    js = ("import { evaluate } from './web/js/wing.js'; import { CONFIG } from './web/js/config.js';"
          "const d = { AR: 9, taper: 0.4, sweep_deg: 0, twist_deg: -2 };"
          "const a = evaluate(d, CONFIG.condition), b = evaluate(d, { ...CONFIG.condition, mass_kg: 9000, V: 50, h: 6000, S: 15 });"
          "console.log(JSON.stringify([a.linear_extrapolation, b.linear_extrapolation, b.CL]));")
    out = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    a, b, CL = json.loads(out.stdout)
    assert (a, b) == (0, 1) and CL == pytest.approx(evaluate(DESIGN, dict(COND, mass_kg=9000, V=50, h=6000, S=15))["CL"], rel=1e-9)
