# WarehouseFlow — Autonomous Multi-Robot Warehouse Simulator

A full-stack simulation of a 2D warehouse populated by autonomous robots that
pick up and deliver orders, charge their batteries, avoid collisions, and
recover from deadlocks — with a live dark-industrial dashboard and a genuine
A/B benchmark harness comparing **FCFS** vs **Nearest-Available** scheduling.

## Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, Canvas 2D, Recharts
- **Backend:** FastAPI, WebSockets, SQLite, Pytest
- **Infra:** Docker Compose (multi-stage build serves the SPA from FastAPI)

## Architecture

```
backend/app/
  world.py      grid generation (shelves, pickup/delivery/charger zones), A*
  engine.py     deterministic tick engine: robots, orders, movement,
                reservations, collision prevention, battery, deadlocks
  scheduler     FCFS / Nearest policies (inside engine._try_assign)
  benchmark.py  headless identical-workload benchmark runner
  db.py         SQLite persistence for benchmark results
  main.py       FastAPI: REST control, /ws state stream, static SPA
frontend/src/   React dashboard (canvas renderer, panels, benchmark UI)
```

### Simulation model

- Discrete time: **10 ticks/sim-second** (`TPS`), speed multiplier 0.5–8×.
- **World:** 60×40 grid. Shelf blocks leave 2-cell aisles; pickup zones on the
  top row, delivery zones on the bottom row, chargers on the left aisle.
- **Pathfinding:** 4-directional A* with Manhattan heuristic; O(b) per query on
  this grid (~milliseconds). Deadlock recovery re-runs A* with a cost penalty
  around congested cells.
- **Movement & collision avoidance:** every tick each robot that can advance
  requests its next cell. Requests are granted in deterministic priority order
  (recovery > task > low-battery > idle, tie-broken by robot id). Occupancy and
  per-tick reservations are updated as grants are made, so followers can enter
  vacated cells the same tick while head-on conflicts are resolved by priority —
  a denied request counts as a *prevented collision*. Actual collisions are
  asserted to zero and verified each tick.
- **Deadlock recovery:** a robot that hasn't moved for 150 ticks (~15 s) is
  flagged for 60 ticks, gets top movement priority, and is re-routed with a
  congestion cost penalty.
- **Battery:** drains per cell travelled; below 25% (critically below 12.5%)
  non-delivery tasks are interrupted, the robot paths to the nearest charger,
  and resumes when full. Orders interrupted this way return to the queue.
- **Parking:** robots vacate zone cells after delivery/charging so queued
  traffic is never blocked by idle robots.
- **Orders:** Poisson arrivals (configurable rate), queued → assigned → picked
  → delivered. Schedulers:
  - **FCFS:** orders assigned strictly by creation time.
  - **Nearest:** each queued order goes to the idle robot closest (Manhattan)
    to its pickup.

### Benchmarking

`POST /api/benchmark` generates **one pre-seeded order stream**
(`make_order_stream`) consumed identically by both policies, then runs each for
the same number of ticks headlessly. Metrics — throughput, avg delivery time,
distance, utilization, prevented/actual collisions, deadlocks — are compared
as percentage deltas and persisted to SQLite (`warehouseflow.db`). Nothing is
simulated client-side; all numbers come from the engine.

## Setup (local dev)

```bash
python -m venv .venv
.venv/Scripts/activate          # Windows; source .venv/bin/activate on *nix
pip install -r backend/requirements.txt

cd frontend && npm install && npm run dev   # http://localhost:5173 (proxies /api, /ws)

cd backend && uvicorn app.main:app --reload --port 8000
```

Or serve the built SPA directly from FastAPI:

```bash
cd frontend && npm run build
cp -r dist/* ../backend/static/   # backend/static is git-ignored
cd ../backend && uvicorn app.main:app --port 8000   # http://localhost:8000
```

## Docker

```bash
docker compose up --build    # http://localhost:8000
```

## Tests

```bash
pytest backend/tests -q      # 8 tests: world gen, A*, obstacle avoidance,
                             # order completion, determinism, both schedulers,
                             # battery bounds, identical-workload streams
```

## Verified results (this repo, seed=1, 12 robots, 0.3 orders/s, 120 s)

| Metric | FCFS | Nearest | Δ |
|---|---|---|---|
| Delivered | 13 | 17 | **+30.8%** |
| Avg delivery time | 70.0 s | 49.3 s | **−29.5%** |
| Total distance | 2054 | 2455 | +19.5% |
| Collisions prevented | 5647 | 4286 | −1361 |
| Actual collisions | 0 | 0 | — |
| Deadlocks recovered | 25 | 23 | — |

Nearest scheduling trades slightly more travel distance for meaningfully higher
throughput and lower latency under load; at low load both policies coincide.
Reproduce via the Benchmarks tab or `POST /api/benchmark`.

## API

| Endpoint | Purpose |
|---|---|
| `GET /api/world` | RLE-compressed grid + zones |
| `GET /api/state` | Full sim snapshot |
| `POST /api/control` | start / pause / resume / reset / config |
| `GET/POST /api/benchmark(s)` | run benchmark, list SQLite history |
| `WS /ws` | 10 Hz state stream (client auto-reconnects) |

## Limitations

- 4-connected grid (no diagonal moves); robots are points, not footprints.
- Single-map, single-depot model; no multi-floor or dynamic obstacles.
- Collision avoidance is reservation-based, not velocity-obstacle/planning —
  sufficient at this scale, not proven for dense 50+ robot traffic.
- "Prevented collisions" counts denied cell requests (contention events), a
  conservative upper bound on would-be collisions.
- Battery/charging is abstract (per-cell drain, instant charge rate); no
  conveyor or picking-time modeling.
- Benchmark runs synchronously in the request (fast: ~0.2 s per 120 sim-seconds
  per policy on a desktop CPU).
