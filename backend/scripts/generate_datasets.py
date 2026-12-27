"""Generate the sample order datasets shipped with WarehouseFlow.

Deterministic: same seeds always produce identical datasets.

    python backend/scripts/generate_datasets.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.benchmark import make_order_stream  # noqa: E402

DATASETS = ROOT / "datasets"

SPECS = [
    {
        "file": "normal_workload.json",
        "name": "normal_workload",
        "description": "Steady moderate order flow; fleet keeps up with demand.",
        "seed": 11, "robot_count": 8, "scheduler": "fcfs",
        "duration_s": 300, "order_rate": 0.1,
    },
    {
        "file": "high_congestion_workload.json",
        "name": "high_congestion_workload",
        "description": "Order rate exceeds fleet capacity; queue grows, robots saturate.",
        "seed": 23, "robot_count": 6, "scheduler": "fcfs",
        "duration_s": 300, "order_rate": 0.9,
    },
]


def main():
    DATASETS.mkdir(exist_ok=True)
    for spec in SPECS:
        orders = make_order_stream(spec["seed"], spec["robot_count"],
                                   spec["duration_s"], spec["order_rate"])
        doc = {
            "name": spec["name"],
            "description": spec["description"],
            "seed": spec["seed"],
            "robot_count": spec["robot_count"],
            "scheduler": spec["scheduler"],
            "duration_s": spec["duration_s"],
            "order_rate_per_s": spec["order_rate"],
            "format": "orders: [arrival_tick, pickup_index, delivery_index]; "
                      "tick = TPS(10) per second; indices into /api/world zones",
            "orders": [list(o) for o in orders],
        }
        path = DATASETS / spec["file"]
        path.write_text(json.dumps(doc, indent=1))
        print(f"wrote {path} ({len(orders)} orders)")


if __name__ == "__main__":
    main()
