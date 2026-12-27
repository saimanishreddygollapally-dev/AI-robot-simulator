# WarehouseFlow — Autonomous Multi-Robot Warehouse Simulator

**GitHub:** https://github.com/saimanishreddygollapally-dev/AI-robot-simulator

**Live Demo:** https://warehouseflow-ezdc.onrender.com/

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
- **Pathfinding:** 4-directional A* with Manhattan heuristic and a binary
  heap — worst-case `O(V log V)` over the 2,400-cell grid (effectively
  single-digit milliseconds per query). Deadlock recovery re-runs A* with a
  cost penalty around congested cells.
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

**Tested prerequisites:** Python 3.13+ and Node.js 24+ (any Python ≥3.11 /
Node ≥20 should work). Two terminals are needed — one per process.

**Terminal 1 — backend** (from the repo root):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # Windows PowerShell
# source .venv/bin/activate           # Linux/macOS
pip install -r backend/requirements.txt
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

**Terminal 2 — frontend dev server** (from the repo root):

```powershell
cd frontend
npm install
npm run dev                            # http://localhost:5173
```

Vite proxies `/api` and `/ws` to `localhost:8000`, so the dashboard works
across origins during development.

### Single-process mode (no dev server)

Build the SPA once and let FastAPI serve everything on port 8000:

```powershell
cd frontend
npm install
npm run build
Copy-Item -Recurse dist\* ..\backend\static\   # Windows PowerShell
cd ..\backend
python -m uvicorn app.main:app --port 8000      # http://localhost:8000
```

(`backend/static/` is git-ignored; the Docker image builds it automatically.)

## Docker

```bash
docker compose up --build    # http://localhost:8000
```

## Sample datasets & headless runs

Two deterministic order datasets ship in `datasets/` (regenerate with
`python backend/scripts/generate_datasets.py`):

| Dataset | Orders | Robots | Rate | Result (verified) |
|---|---|---|---|---|
| `normal_workload.json` | 28 | 8 | 0.1/s | 23 delivered, queue drains to 0 |
| `high_congestion_workload.json` | 261 | 6 | 0.9/s | demand ≫ capacity, queue grows |

Each dataset runs with a single command from the repo root (after
`pip install -r backend/requirements.txt`; identical on Windows PowerShell,
Linux and inside Docker):

```powershell
python backend/scripts/run_dataset.py datasets/normal_workload.json
```

```powershell
python backend/scripts/run_dataset.py datasets/high_congestion_workload.json --scheduler nearest
```

Verified output (FCFS, defaults from each dataset file):

- `normal_workload` — 23 delivered / 28 orders, queue drains to 0,
  avg delivery 45.2 s, 0 actual collisions.
- `high_congestion_workload` — demand ≫ capacity, queue grows to 231,
  0 actual collisions (nearest scheduler: 24 delivered).

Optional overrides: `--scheduler fcfs|nearest`, `--robot-count N`,
`--duration SECONDS`. Output is the engine's metrics JSON — the same numbers
the benchmark API reports.

Inside Docker:

```bash
docker compose run --rm warehouseflow `
  python scripts/run_dataset.py /srv/datasets/normal_workload.json
# or the congestion set:
docker compose run --rm warehouseflow `
  python scripts/run_dataset.py /srv/datasets/high_congestion_workload.json
```

Dataset format: `{seed, robot_count, scheduler, duration_s, orders:
[[arrival_tick, pickup_index, delivery_index], ...]}` — indices reference the
pickup/delivery zones from `/api/world`; tick = 10 per simulated second.

## Tests

```bash
pytest backend/tests -q
```

11 tests covering world generation, A* (incl. obstacle blocking), order
completion, run-to-run determinism, both schedulers, battery bounds,
identical-workload streams, and dataset validity + execution.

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

## Deployment (Render free tier)

One-click via the included `render.yaml` blueprint:

1. Push this repo to GitHub.
2. Render Dashboard → **New → Blueprint** → connect the repo → **Apply**.
   Render builds `backend/Dockerfile` (multi-stage: Vite build → FastAPI
   serving the SPA + API + WebSocket on `$PORT`).
3. Auto-deploy is on by default: every push to `main` rebuilds and redeploys.

### Free-tier limitations (verified against Render docs)

- **Cold starts:** the service spins down after **15 min without inbound
  traffic** and takes ~1 min to wake (interstitial page while spinning up).
- **Hours:** 750 free instance-hours/month per workspace; one always-on service
  uses ~720–744 h, so keep it to a single service.
- **Ephemeral filesystem:** no persistent disk on free tier — the SQLite
  benchmark history (`warehouseflow.db`) resets on every deploy/restart.
  `WAREHOUSEFLOW_DB` env var can point elsewhere, but there is nowhere durable
  to put it on free tier.
- **Resources:** 512 MB RAM; the sim only advances while a WebSocket client is
  connected, so an open-but-idle dashboard costs little CPU.
- WebSockets are supported; Render terminates TLS and routes `wss://` to the
  container automatically.

### Environment variables

| Var | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | Injected by Render (10000); uvicorn binds it |
| `WAREHOUSEFLOW_DB` | `backend/warehouseflow.db` | SQLite path (use `/tmp` on Render) |

## CI

`.github/workflows/ci.yml` runs on every push/PR: Pytest suite → frontend
`npm ci && npm run build` → Docker image build + container smoke test
(`/api/state` must respond). Render deploys independently of CI status, so a
red build still deploys — check the Actions tab before merging.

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
