"""Headless benchmark runner: identical workload, both schedulers."""
from __future__ import annotations

import random

from .db import save_benchmark
from .engine import TPS, Engine
from .world import generate_world


def make_order_stream(seed: int, robot_count: int, duration_s: float,
                      order_rate: float) -> list[tuple[int, int, int]]:
    """Pre-generate the order stream so both policies see identical workloads."""
    rng = random.Random(seed * 7919 + 13)
    world = generate_world(seed)
    np_, nd = len(world.pickups), len(world.deliveries)
    stream = []
    t = 0
    mean = TPS / order_rate if order_rate > 0 else 10**9
    while t < duration_s * TPS:
        t += int(rng.expovariate(1 / mean))
        stream.append((t, rng.randrange(np_), rng.randrange(nd)))
    return stream


def run_policy(policy: str, seed: int, robot_count: int, order_rate: float,
               duration_s: float) -> dict:
    world = generate_world(seed)
    stream = make_order_stream(seed, robot_count, duration_s, order_rate)
    eng = Engine(seed=seed, robot_count=robot_count, scheduler=policy,
                 order_rate=0, world=world, order_stream=stream)
    target = int(duration_s * TPS)
    while eng.tick < target:
        eng.step()
    m = eng.metrics()
    m["policy"] = policy
    return m


def run_benchmark(seed: int = 1, robot_count: int = 8, order_rate: float = 0.5,
                  duration_s: float = 120.0) -> dict:
    results = {}
    for policy in ("fcfs", "nearest"):
        m = run_policy(policy, seed, robot_count, order_rate, duration_s)
        save_benchmark(policy, seed, robot_count, order_rate, duration_s, m)
        results[policy] = m
    fcfs, near = results["fcfs"], results["nearest"]

    def pct(a: float, b: float) -> float:
        return round((b - a) / a * 100, 1) if a else 0.0

    comparison = {
        "throughput_gain_pct": pct(fcfs["throughput_per_min"], near["throughput_per_min"]),
        "delivery_time_delta_pct": pct(fcfs["avg_delivery_s"], near["avg_delivery_s"]),
        "distance_delta_pct": pct(fcfs["total_distance"], near["total_distance"]),
        "collision_delta": near["collisions_prevented"] - fcfs["collisions_prevented"],
        "delivered_delta": near["delivered"] - fcfs["delivered"],
    }
    return {"config": {"seed": seed, "robot_count": robot_count,
                       "order_rate": order_rate, "duration_s": duration_s,
                       "ticks_per_policy": int(duration_s * TPS)},
            "fcfs": fcfs, "nearest": near, "comparison": comparison}
