"""Deterministic discrete-time warehouse simulation engine.

Tick-based: TPS ticks per simulated second. Robots reserve target cells each
tick; conflicts resolved by deterministic priority (prevents collisions).
Includes FCFS and Nearest-Available schedulers, battery/charging, deadlock
recovery via cost-penalty repathing, and full metrics collection.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field

from .world import CHARGER, DELIVERY, TPS, World, astar, generate_world

BATTERY_FULL = 100.0
DRAIN_PER_CELL = 0.35
LOW_BATTERY = 25.0
STUCK_TICKS = 150          # ~15 sim-seconds without moving -> recovery
RECOVERY_TICKS = 60
ORDER_PICKUP_DWELL = 2     # ticks spent "loading" at pickup
ORDER_DELIVER_DWELL = 1


@dataclass
class Robot:
    rid: int
    x: int
    y: int
    angle: float = 0.0
    battery: float = BATTERY_FULL
    speed: float = 0.3      # cells per tick (~3 cells/s)
    status: str = "idle"    # idle|to_pickup|loading|to_delivery|charging
    path: list[tuple[int, int]] = field(default_factory=list)
    goal: tuple[int, int] | None = None
    order_id: int | None = None
    dwell: int = 0
    acc: float = 0.0
    distance: float = 0.0
    moving_ticks: int = 0
    last_move_tick: int = 0
    recovery_until: int = 0


@dataclass
class Order:
    oid: int
    pickup: tuple[int, int]
    delivery: tuple[int, int]
    created_tick: int
    assigned: int | None = None
    status: str = "queued"   # queued|assigned|picked|delivered
    delivered_tick: int | None = None


class Engine:
    def __init__(self, seed: int = 1, robot_count: int = 6, scheduler: str = "fcfs",
                 order_rate: float = 0.5, world: World | None = None,
                 order_stream: list[tuple[int, int, int]] | None = None):
        """order_rate: orders per simulated second. order_stream: optional
        pre-generated (arrival_tick, pickup_idx, delivery_idx) list for
        identical-workload benchmarking."""
        if scheduler not in ("fcfs", "nearest"):
            raise ValueError("scheduler must be 'fcfs' or 'nearest'")
        if not 1 <= robot_count <= 100:
            raise ValueError("robot_count must be 1..100")
        if not 0 <= order_rate <= 10:
            raise ValueError("order_rate must be 0..10 orders/sec")
        self.seed = seed
        self.rng = random.Random(seed)
        self.world = world or generate_world(seed)
        self.scheduler = scheduler
        self.order_rate = order_rate
        self.tick = 0
        self.running = False
        self.robots: list[Robot] = []
        self.orders: list[Order] = []
        self.next_order_id = 1
        self._stream = order_stream
        self._stream_idx = 0
        self._next_arrival = self._draw_arrival()
        # metrics
        self.delivered = 0
        self.delivery_times: list[int] = []
        self.total_distance = 0.0
        self.moving_ticks = 0
        self.collisions_prevented = 0
        self.collisions_actual = 0
        self.deadlocks_recovered = 0
        self.event_log: list[dict] = []
        self._spawn_robots(robot_count)

    # ---------- setup ----------
    def _draw_arrival(self) -> int:
        if self.order_rate <= 0:
            return 10**9
        mean = TPS / self.order_rate
        return self.tick + int(self.rng.expovariate(1 / mean))

    def _spawn_robots(self, n: int):
        spawn = self.world.spawn
        used: set[tuple[int, int]] = set()
        per_col = max(1, (self.world.h - 6) // 4)
        for i in range(n):
            sx, sy = spawn[i % len(spawn)]
            y = min(self.world.h - 3, sy + (i // len(spawn)) * per_col)
            # find a free walkable cell near the intended spawn
            cell = None
            for dy in range(0, self.world.h):
                cand = (sx, min(self.world.h - 1, max(0, y + dy)))
                cand2 = (sx, min(self.world.h - 1, max(0, y - dy)))
                for c in (cand, cand2):
                    if c not in used and self.world.walkable(*c):
                        cell = c
                        break
                if cell:
                    break
            if cell is None:
                cell = next(c for c in spawn if c not in used)
            used.add(cell)
            self.robots.append(Robot(rid=i, x=cell[0], y=cell[1], angle=-90.0))

    def _log(self, kind: str, msg: str):
        self.event_log.append({"tick": self.tick, "kind": kind, "msg": msg})
        if len(self.event_log) > 200:
            self.event_log = self.event_log[-200:]

    # ---------- orders ----------
    def _generate_order(self, pi: int | None = None, di: int | None = None):
        if pi is None:
            pi = self.rng.randrange(len(self.world.pickups))
        if di is None:
            di = self.rng.randrange(len(self.world.deliveries))
        o = Order(oid=self.next_order_id,
                  pickup=self.world.pickups[pi],
                  delivery=self.world.deliveries[di],
                  created_tick=self.tick)
        self.next_order_id += 1
        self.orders.append(o)
        self._try_assign()
        return o

    def _try_assign(self):
        queued = sorted((o for o in self.orders if o.status == "queued"),
                        key=lambda o: o.created_tick)
        idle = [r for r in self.robots if r.status in ("idle",)]
        if not queued or not idle:
            return
        if self.scheduler == "fcfs":
            for o in queued:
                if not idle:
                    return
                self._assign(idle.pop(0), o)
        else:  # nearest available robot to the pickup
            for o in queued:
                if not idle:
                    return
                best = min(idle, key=lambda r: abs(r.x - o.pickup[0]) + abs(r.y - o.pickup[1]))
                idle.remove(best)
                self._assign(best, o)

    def _assign(self, r: Robot, o: Order):
        path = astar(self.world, (r.x, r.y), o.pickup)
        if path is None:
            self._log("error", f"no path robot {r.rid} -> order {o.oid}")
            return
        r.path, r.goal = path, o.pickup
        r.status, r.order_id, r.dwell = "to_pickup", o.oid, 0
        o.assigned, o.status = r.rid, "assigned"
        self._log("assign", f"robot {r.rid} -> order {o.oid}")

    # ---------- per-tick ----------
    def step(self):
        self.tick += 1
        self._spawn_orders()
        self._try_assign()
        self._move_robots()
        self._arrivals_and_dwell()
        self._battery_and_deadlock()
        if self.tick % 20 == 0:
            self._try_assign()
        # verify no two robots share a cell
        seen = set()
        for r in self.robots:
            if (r.x, r.y) in seen:
                self.collisions_actual += 1
            seen.add((r.x, r.y))

    def _spawn_orders(self):
        if self._stream is not None:
            while self._stream_idx < len(self._stream):
                at, pi, di = self._stream[self._stream_idx]
                if at <= self.tick:
                    self._stream_idx += 1
                    self._generate_order(pi, di)
                else:
                    break
        elif self.tick >= self._next_arrival:
            self._generate_order()
            self._next_arrival = self._draw_arrival()

    def _priority(self, r: Robot) -> tuple:
        # Higher tuple moves first. Recovery > task > charging > idle;
        # low battery and deterministic rid tie-break.
        task = {"to_pickup": 3, "to_delivery": 3, "loading": 2,
                "charging": 1}.get(r.status, 0)
        rec = 10 if self.tick < r.recovery_until else 0
        lowb = 1 if r.battery < LOW_BATTERY else 0
        return (rec, task, lowb, -r.rid)

    def _move_robots(self):
        occ: dict[tuple[int, int], Robot] = {(r.x, r.y): r for r in self.robots}
        movers = []
        for r in self.robots:
            if r.dwell > 0 or not r.path:
                continue
            r.acc += r.speed
            if r.acc >= 1.0:
                movers.append(r)
        movers.sort(key=self._priority, reverse=True)
        claimed: set[tuple[int, int]] = set()
        for r in movers:
            if r.acc < 1.0:
                continue
            nxt = r.path[0]
            occupant = occ.get(nxt)
            # Cell is enterable if unclaimed and either empty or its occupant
            # already vacated this tick (we mutate occ as grants are made).
            granted = nxt not in claimed and nxt not in occ
            if occupant is r:
                granted = True
            if granted:
                old = (r.x, r.y)
                occ.pop(old, None)
                r.x, r.y = nxt
                occ[(r.x, r.y)] = r
                claimed.add((r.x, r.y))
                r.path.pop(0)
                r.acc -= 1.0
                r.distance += 1.0
                self.total_distance += 1.0
                self.moving_ticks += 1
                r.moving_ticks += 1
                r.last_move_tick = self.tick
                r.battery = max(0.0, r.battery - DRAIN_PER_CELL)
                r.angle = math.degrees(math.atan2(r.y - old[1], r.x - old[0]))
            else:
                # blocked: reservation denied -> prevented collision
                self.collisions_prevented += 1
                r.acc = min(r.acc, 0.99)

    def _arrivals_and_dwell(self):
        for r in self.robots:
            if r.dwell > 0:
                r.dwell -= 1
                if r.dwell == 0 and r.status == "loading":
                    self._dispatch_delivery(r)
                continue
            if r.path or r.goal is None:
                continue
            gx, gy = r.goal
            arrived = (r.x, r.y) == (gx, gy)
            if r.status == "to_pickup" and arrived:
                r.status, r.dwell = "loading", ORDER_PICKUP_DWELL
                continue
            if r.status == "to_delivery" and arrived:
                o = next((o for o in self.orders if o.oid == r.order_id), None)
                if o:
                    o.status, o.delivered_tick = "delivered", self.tick
                    self.delivered += 1
                    self.delivery_times.append(self.tick - o.created_tick)
                    self._log("deliver", f"order {o.oid} by robot {r.rid}")
                r.status, r.order_id, r.goal, r.path = "idle", None, None, []
                self._park(r)
                continue
            if r.status == "charging" and arrived:
                r.status = "idle"
                r.goal = None
                self._log("charge", f"robot {r.rid} charging complete")
                self._park(r)
                continue
            if r.status in ("to_pickup", "to_delivery", "loading"):
                # order target unreachable/cleared: release robot, requeue order
                o = next((o for o in self.orders if o.oid == r.order_id), None)
                if o and o.status == "assigned":
                    o.assigned, o.status = None, "queued"
                r.status, r.order_id, r.goal, r.path = "idle", None, None, []

    def _park(self, r: Robot):
        """Idle robots vacate zone cells (pickup/delivery/charger) so other
        robots can use them. Moves to an adjacent plain floor cell."""
        if self.world.cells[r.y][r.x] == 0:
            return
        occupied = {(o.x, o.y) for o in self.robots if o is not r}
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            c = (r.x + dx, r.y + dy)
            if (self.world.walkable(*c) and self.world.cells[c[1]][c[0]] == 0
                    and c not in occupied):
                r.path = [c]
                return

    def _battery_and_deadlock(self):
        for r in self.robots:
            if r.status == "charging":
                r.battery = min(BATTERY_FULL, r.battery + 1.0)
                if r.battery >= BATTERY_FULL:
                    r.status = "idle"
                    r.goal = None
                    self._try_assign()
                continue
            # deadlock recovery: stuck too long -> penalized repath
            if (self.tick - r.last_move_tick > STUCK_TICKS
                    and r.status not in ("idle",)
                    and self.tick >= r.recovery_until):
                r.recovery_until = self.tick + RECOVERY_TICKS
                self.deadlocks_recovered += 1
                self._log("deadlock", f"robot {r.rid} rerouting after stall")
                self._repath_with_penalty(r)
            # low battery interrupts non-delivery tasks
            critical = r.battery < LOW_BATTERY * 0.5
            warn = r.battery < LOW_BATTERY and not critical
            if (critical or (warn and r.status == "to_pickup")) and r.status != "charging":
                if r.status != "to_delivery":
                    self._send_to_charge(r)

    def _send_to_charge(self, r: Robot):
        target = self.world.nearest_zone(r.x, r.y, CHARGER)
        path = astar(self.world, (r.x, r.y), target)
        if path is None:
            return
        # release any assigned order back to the queue
        o = next((o for o in self.orders if o.oid == r.order_id), None)
        if o and o.status in ("assigned", "picked"):
            o.assigned, o.status = None, "queued"
        r.order_id = None
        r.path, r.goal = path, target
        r.status = "charging"
        r.acc = 0.0
        self._log("charge", f"robot {r.rid} heading to charger (battery {r.battery:.0f})")

    def _repath_with_penalty(self, r: Robot):
        if r.goal is None or r.status == "charging":
            return
        penalty = {}
        for o in self.robots:
            if o is r:
                continue
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    c = (o.x + dx, o.y + dy)
                    if self.world.walkable(*c):
                        penalty[c] = penalty.get(c, 0) + 8.0
        path = astar(self.world, (r.x, r.y), r.goal, cost_penalty=penalty)
        if path is not None:
            r.path = path

    # pickup -> delivery transition happens when loading dwell finishes
    def _dispatch_delivery(self, r: Robot):
        o = next((o for o in self.orders if o.oid == r.order_id), None)
        if o is None:
            r.status, r.order_id, r.goal = "idle", None, None
            return
        o.status = "picked"
        path = astar(self.world, (r.x, r.y), o.delivery)
        if path is None:
            o.assigned, o.status = None, "queued"
            r.status, r.order_id, r.goal = "idle", None, None
            return
        r.path, r.goal = path, o.delivery
        r.status = "to_delivery"

    # ---------- metrics / state ----------
    def metrics(self) -> dict:
        n = max(1, len(self.robots))
        util = sum(r.moving_ticks for r in self.robots) / (self.tick * n) if self.tick else 0.0
        avg_dt = (sum(self.delivery_times) / len(self.delivery_times) / TPS) if self.delivery_times else 0.0
        return {
            "tick": self.tick,
            "sim_seconds": round(self.tick / TPS, 1),
            "delivered": self.delivered,
            "queued": sum(1 for o in self.orders if o.status == "queued"),
            "in_progress": sum(1 for o in self.orders if o.status in ("assigned", "picked")),
            "avg_delivery_s": round(avg_dt, 2),
            "throughput_per_min": round(self.delivered / max(self.tick / TPS / 60, 1e-9), 2),
            "total_distance": round(self.total_distance, 1),
            "avg_distance_per_robot": round(self.total_distance / n, 1),
            "utilization": round(util, 3),
            "collisions_prevented": self.collisions_prevented,
            "collisions_actual": self.collisions_actual,
            "deadlocks_recovered": self.deadlocks_recovered,
        }

    def state(self) -> dict:
        return {
            "tick": self.tick,
            "running": self.running,
            "scheduler": self.scheduler,
            "seed": self.seed,
            "metrics": self.metrics(),
            "robots": [
                {"id": r.rid, "x": r.x, "y": r.y, "angle": round(r.angle, 1),
                 "battery": round(r.battery, 1), "status": r.status,
                 "order_id": r.order_id, "path": r.path[:300]}
                for r in self.robots
            ],
            "orders": [
                {"id": o.oid, "pickup": o.pickup, "delivery": o.delivery,
                 "status": o.status, "assigned": o.assigned,
                 "wait_ticks": self.tick - o.created_tick}
                for o in self.orders[-60:]
            ],
            "log": self.event_log[-40:],
        }
