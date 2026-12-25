"""SQLite persistence for benchmark results."""
import json
import sqlite3
import time
from pathlib import Path

import os
DB_PATH = Path(os.environ.get("WAREHOUSEFLOW_DB",
             Path(__file__).resolve().parent.parent / "warehouseflow.db"))

_SCHEMA = """
CREATE TABLE IF NOT EXISTS benchmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at REAL NOT NULL,
    policy TEXT NOT NULL,
    seed INTEGER NOT NULL,
    robot_count INTEGER NOT NULL,
    order_rate REAL NOT NULL,
    duration_s REAL NOT NULL,
    delivered INTEGER NOT NULL,
    avg_delivery_s REAL NOT NULL,
    throughput_per_min REAL NOT NULL,
    total_distance REAL NOT NULL,
    avg_distance_per_robot REAL NOT NULL,
    utilization REAL NOT NULL,
    collisions_prevented INTEGER NOT NULL,
    collisions_actual INTEGER NOT NULL,
    deadlocks_recovered INTEGER NOT NULL
);
"""


def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with _conn() as c:
        c.executescript(_SCHEMA)


def save_benchmark(policy: str, seed: int, robot_count: int, order_rate: float,
                   duration_s: float, metrics: dict) -> int:
    init_db()
    with _conn() as c:
        cur = c.execute(
            "INSERT INTO benchmarks (created_at, policy, seed, robot_count, order_rate,"
            " duration_s, delivered, avg_delivery_s, throughput_per_min, total_distance,"
            " avg_distance_per_robot, utilization, collisions_prevented,"
            " collisions_actual, deadlocks_recovered)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (time.time(), policy, seed, robot_count, order_rate, duration_s,
             metrics["delivered"], metrics["avg_delivery_s"],
             metrics["throughput_per_min"], metrics["total_distance"],
             metrics["avg_distance_per_robot"], metrics["utilization"],
             metrics["collisions_prevented"], metrics["collisions_actual"],
             metrics["deadlocks_recovered"]))
        return cur.lastrowid


def list_benchmarks(limit: int = 50) -> list[dict]:
    init_db()
    with _conn() as c:
        rows = c.execute(
            "SELECT * FROM benchmarks ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]
