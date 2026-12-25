"""Warehouse world generation: grid, shelves, zones, A* utilities."""
from __future__ import annotations

import heapq
import random
from dataclasses import dataclass, field

FLOOR = 0
SHELF = 1
PICKUP = 2
DELIVERY = 3
CHARGER = 4

W, H = 60, 40
TPS = 10  # simulation ticks per second


@dataclass
class World:
    w: int = W
    h: int = H
    cells: list[list[int]] = field(default_factory=lambda: [[FLOOR] * W for _ in range(H)])
    pickups: list[tuple[int, int]] = field(default_factory=list)
    deliveries: list[tuple[int, int]] = field(default_factory=list)
    chargers: list[tuple[int, int]] = field(default_factory=list)
    spawn: list[tuple[int, int]] = field(default_factory=list)

    def walkable(self, x: int, y: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h and self.cells[y][x] != SHELF

    def nearest_zone(self, x: int, y: int, kind: int) -> tuple[int, int]:
        zones = self.pickups if kind == PICKUP else self.deliveries if kind == DELIVERY else self.chargers
        return min(zones, key=lambda z: abs(z[0] - x) + abs(z[1] - y))


def generate_world(seed: int = 7) -> World:
    rng = random.Random(seed)
    world = World()
    # Shelf blocks leave 2-cell aisles horizontally, 3-cell vertically.
    by = 4
    while by < H - 4:
        bx = 4
        while bx < W - 4:
            for y in range(by, by + 3):
                for x in range(bx, bx + 6):
                    world.cells[y][x] = SHELF
            bx += 8
        by += 6
    # Zones on clear border rows/columns.
    for x in range(4, W - 2, 6):
        world.pickups.append((x, 1))
        world.deliveries.append((x, H - 2))
        world.cells[1][x] = PICKUP
        world.cells[H - 2][x] = DELIVERY
    for y in range(6, H - 6, 6):
        world.chargers.append((1, y))
        world.cells[y][1] = CHARGER
    # Spawn points along left aisle.
    for y in range(3, H - 3, 4):
        world.spawn.append((2, y))
    return world


def astar(world: World, start: tuple[int, int], goal: tuple[int, int],
          blocked: set[tuple[int, int]] | None = None,
          cost_penalty: dict[tuple[int, int], float] | None = None) -> list[tuple[int, int]] | None:
    """4-directional A* with Manhattan heuristic. Returns cell path incl. goal, excl. start."""
    if start == goal:
        return []
    blocked = blocked or set()
    open_h: list[tuple[float, tuple[int, int]]] = [(0.0, start)]
    came: dict[tuple[int, int], tuple[int, int]] = {}
    g: dict[tuple[int, int], float] = {start: 0.0}
    closed: set[tuple[int, int]] = set()
    while open_h:
        _, cur = heapq.heappop(open_h)
        if cur in closed:
            continue
        if cur == goal:
            path = [cur]
            while cur in came:
                cur = came[cur]
                path.append(cur)
            return path[::-1][1:]
        closed.add(cur)
        cx, cy = cur
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if (nx, ny) in blocked or not world.walkable(nx, ny):
                continue
            ng = g[cur] + 1.0 + (cost_penalty or {}).get((nx, ny), 0.0)
            if ng < g.get((nx, ny), float("inf")):
                g[(nx, ny)] = ng
                came[(nx, ny)] = cur
                h = abs(nx - goal[0]) + abs(ny - goal[1])
                heapq.heappush(open_h, (ng + h, (nx, ny)))
    return None
