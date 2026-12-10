"""run_study.py must finish cleanly when no design meets the constraints."""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import run_study  # noqa: E402


def test_zero_feasible_designs(tmp_path, monkeypatch, capsys):
    cfg = json.loads((ROOT / "configs" / "light_twin.json").read_text())
    # AR 6, taper 0.25, no sweep, no twist: misses the stall-progression guideline.
    for k, v in cfg["grid"].items():
        cfg["grid"][k] = v[:1]
    path = tmp_path / "one.json"
    path.write_text(json.dumps(cfg))
    monkeypatch.chdir(tmp_path)

    rows = run_study.main(str(path))

    assert len(rows) == 1 and not rows[0]["feasible"]
    out = capsys.readouterr().out
    assert "0 feasible designs out of 1 evaluated" in out
    res = tmp_path / "results"
    assert (res / "one_designs.csv").exists()          # evaluated row preserved
    assert (res / "one_pareto.png").exists()
    assert "0 feasible designs" in (res / "one_pareto_front.md").read_text()
    assert not (res / "one_cl_distribution.png").exists()
    assert not (res / "one_front_variables.png").exists()
