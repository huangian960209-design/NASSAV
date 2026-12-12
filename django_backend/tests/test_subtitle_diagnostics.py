"""Independent probe report math; no GPU, models or production data required."""

import importlib.util
import json
from pathlib import Path
import sys
import subprocess
import os

import pytest


def test_standalone_runner_probe_without_injected_package_path(tmp_path):
    backend = Path(__file__).resolve().parents[1]
    python = backend / ".subtitle-venv/Scripts/python.exe"
    if not python.exists():
        pytest.skip("Optional standalone subtitle interpreter")
    environment = dict(os.environ)
    environment.pop("PYTHONPATH", None)
    result = subprocess.run(
        [str(python), str(backend / "nassav/subtitles/runner.py"), "--probe"],
        cwd=tmp_path,
        env=environment,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=30,
    )
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout)["ready"] is True


def test_summary_separates_failed_receipts_and_system_resource_metrics(
    tmp_path, monkeypatch
):
    scripts = Path(__file__).resolve().parents[1] / "scripts"
    monkeypatch.syspath_prepend(str(scripts))
    spec = importlib.util.spec_from_file_location(
        "subtitle_diagnostics", scripts / "diagnose_subtitle_phases.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    work = tmp_path / "60-cold"
    work.mkdir()
    for name, value in {
        "measurements.json": {
            "total_seconds": 120,
            "ollama_events": [
                {
                    "eval_count": 100,
                    "eval_duration": 2_000_000_000,
                    "load_duration": 1_000_000_000,
                }
            ],
        },
        "exit.json": {"exit_code": 0},
        "result.json": {"error": "invalid timing"},
        "telemetry.json": [
            {
                "cpu_total_ticks": 100,
                "cpu_idle_ticks": 50,
                "system_ram_used_bytes": 10,
                "gpu": {"stdout": "10, 100"},
            },
            {
                "cpu_total_ticks": 200,
                "cpu_idle_ticks": 75,
                "system_ram_used_bytes": 20,
                "gpu": {"stdout": "30, 200"},
            },
        ],
    }.items():
        (work / name).write_text(json.dumps(value), encoding="utf-8")
    module.summarize(tmp_path)
    row = json.loads((tmp_path / "summary.json").read_text())["runs"][0]
    assert row["success"] is False
    assert row["translation_tokens_per_second"] == 50
    assert row["system_cpu_percent"]["mean"] == 75
    assert row["system_gpu_percent"]["mean"] == 20
    assert row["system_ram_peak_bytes"] == 20
    assert row["translation_load_seconds"] == 1


def test_native_probe_binds_isolated_paths_before_engine_import(tmp_path):
    backend = Path(__file__).resolve().parents[1]
    runtime = backend / ".subtitle-venv" / "Scripts" / "python.exe"
    if not runtime.is_file():
        pytest.skip("Optional installed native subtitle interpreter")
    code = """
import sys
from pathlib import Path
sys.path[:0] = [sys.argv[1], str(Path(sys.argv[1]) / 'scripts')]
import diagnose_subtitle_phases as probe
expected = Path(sys.argv[2]).resolve()
def check(*args, **kwargs):
    from uav_downloader.subtitles import engine
    assert Path(engine.product_data_dir()).resolve() == expected
probe.runpy.run_path = check
probe.child(['--data', str(expected), '--work', str(expected), '--probe'])
"""
    result = subprocess.run(
        [str(runtime), "-c", code, str(backend), str(tmp_path)],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr
