"""Verify the shipped sample datasets load and execute in the engine."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.engine import TPS, Engine  # noqa: E402
from app.world import generate_world  # noqa: E402

DATASETS = ROOT / "datasets"


def _run(doc, orders):
    world = generate_world(int(doc["seed"]))
    eng = Engine(seed=int(doc["seed"]), robot_count=int(doc["robot_count"]),
                 scheduler=doc.get("scheduler", "fcfs"), order_rate=0,
                 world=world, order_stream=orders)
    target = int(float(doc["duration_s"]) * TPS)
    while eng.tick < target:
        eng.step()
    return eng.metrics()


def test_datasets_exist_and_are_valid():
    files = sorted(DATASETS.glob("*.json"))
    assert len(files) >= 2, "expected at least two sample datasets"
    for f in files:
        doc = json.loads(f.read_text())
        assert doc["orders"], f"{f.name} has no orders"
        world = generate_world(int(doc["seed"]))
        for t, pi, di in doc["orders"]:
            assert 0 <= pi < len(world.pickups)
            assert 0 <= di < len(world.deliveries)
            assert t >= 0


def test_normal_workload_completes_orders():
    doc = json.loads((DATASETS / "normal_workload.json").read_text())
    orders = [tuple(o) for o in doc["orders"]]
    m = _run(doc, orders)
    assert m["delivered"] > 0
    assert m["collisions_actual"] == 0
    assert m["queued"] <= len(orders) // 4  # fleet keeps up under normal load


def test_high_congestion_workload_runs():
    doc = json.loads((DATASETS / "high_congestion_workload.json").read_text())
    orders = [tuple(o) for o in doc["orders"]]
    m = _run(doc, orders)
    assert m["delivered"] > 0
    assert m["collisions_actual"] == 0
    assert m["queued"] > 0  # congestion: demand exceeds capacity
