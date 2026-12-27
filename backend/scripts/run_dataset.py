"""Run the WarehouseFlow engine headlessly against a sample order dataset.

    python backend/scripts/run_dataset.py datasets/normal_workload.json
    python backend/scripts/run_dataset.py datasets/high_congestion_workload.json \
        --scheduler nearest --robot-count 10 --duration 300

Prints the engine metrics as JSON. Works identically on Windows, Linux and
inside the Docker image (datasets are copied to /srv/datasets).
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.engine import TPS, Engine  # noqa: E402
from app.world import generate_world  # noqa: E402


def load_dataset(path: str):
    doc = json.loads(Path(path).read_text())
    orders = [tuple(int(v) for v in o) for o in doc["orders"]]
    return doc, orders


def main():
    ap = argparse.ArgumentParser(description="Run WarehouseFlow on an order dataset")
    ap.add_argument("dataset", help="path to dataset JSON")
    ap.add_argument("--scheduler", choices=["fcfs", "nearest"], default=None)
    ap.add_argument("--robot-count", type=int, default=None)
    ap.add_argument("--duration", type=float, default=None, help="sim seconds")
    args = ap.parse_args()

    doc, orders = load_dataset(args.dataset)
    seed = int(doc.get("seed", 1))
    robots = args.robot_count or int(doc.get("robot_count", 8))
    scheduler = args.scheduler or doc.get("scheduler", "fcfs")
    duration = args.duration or float(doc.get("duration_s", 300))

    world = generate_world(seed)
    np_, nd = len(world.pickups), len(world.deliveries)
    for t, pi, di in orders:
        if not (0 <= pi < np_ and 0 <= di < nd):
            raise SystemExit(f"dataset error: order at tick {t} uses invalid "
                             f"zone indices pickup={pi} delivery={di}")

    eng = Engine(seed=seed, robot_count=robots, scheduler=scheduler,
                 order_rate=0, world=world, order_stream=orders)
    target = int(duration * TPS)
    while eng.tick < target:
        eng.step()

    m = eng.metrics()
    m.update({"dataset": doc.get("name", args.dataset),
              "scheduler": scheduler, "robot_count": robots,
              "duration_s": duration})
    print(json.dumps(m, indent=2))


if __name__ == "__main__":
    main()
