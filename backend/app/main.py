"""WarehouseFlow FastAPI backend: REST control + WebSocket state stream."""
from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import db
from .benchmark import run_benchmark
from .engine import TPS, Engine
from .world import W, H, generate_world

# runtime config
CFG = {"robot_count": 6, "order_rate": 0.5, "speed": 1.0, "scheduler": "fcfs", "seed": 1}

engine: Engine | None = None
clients: set[WebSocket] = set()
broadcast_task: asyncio.Task | None = None


def get_engine() -> Engine:
    global engine
    if engine is None:
        engine = Engine(seed=CFG["seed"], robot_count=CFG["robot_count"],
                        scheduler=CFG["scheduler"], order_rate=CFG["order_rate"])
        engine.running = True
    return engine


def reset_engine(**overrides):
    global engine
    cfg = {**CFG, **overrides}
    engine = Engine(seed=cfg["seed"], robot_count=cfg["robot_count"],
                    scheduler=cfg["scheduler"], order_rate=cfg["order_rate"])
    engine.running = True
    return engine


class ControlIn(BaseModel):
    action: str = Field(pattern="^(start|pause|resume|reset|config)$")
    robot_count: int | None = Field(default=None, ge=1, le=100)
    order_rate: float | None = Field(default=None, ge=0, le=10)
    speed: float | None = Field(default=None, ge=0.1, le=20)
    scheduler: str | None = Field(default=None, pattern="^(fcfs|nearest)$")
    seed: int | None = Field(default=None, ge=0, le=10**9)


class BenchIn(BaseModel):
    seed: int = Field(default=1, ge=0, le=10**9)
    robot_count: int = Field(default=8, ge=1, le=100)
    order_rate: float = Field(default=0.5, ge=0.05, le=5)
    duration_s: float = Field(default=120.0, ge=10, le=600)
    robots_scale: bool = False  # ignored; kept for API clarity


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    global broadcast_task
    broadcast_task = asyncio.create_task(_broadcaster())
    yield
    if broadcast_task:
        broadcast_task.cancel()


app = FastAPI(title="WarehouseFlow", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"],
                   allow_headers=["*"])


async def _broadcaster():
    """Advance sim at TPS*speed and push state ~10x/sec to WS clients."""
    last = 0.0
    while True:
        eng = get_engine()
        # Only advance the sim while at least one WS client is watching —
        # avoids burning CPU on hosted free-tier instances when idle.
        if eng.running and clients:
            steps = max(1, int(round(CFG["speed"])))
            for _ in range(steps):
                try:
                    eng.step()
                except Exception:
                    import traceback
                    traceback.print_exc()
                    eng.running = False
                    break
        await asyncio.sleep(1 / 10)
        if clients and eng.tick != last:
            last = eng.tick
            payload = json.dumps(eng.state())
            dead = []
            for ws in clients:
                try:
                    await ws.send_text(payload)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                clients.discard(ws)


@app.get("/api/world")
def world_info():
    w = generate_world(CFG["seed"])
    # RLE-compress rows for efficient transfer
    rows = []
    for y in range(H):
        row, run, prev = [], 1, w.cells[y][0]
        for x in range(1, W):
            if w.cells[y][x] == prev:
                run += 1
            else:
                row.append([prev, run])
                prev, run = w.cells[y][x], 1
        row.append([prev, run])
        rows.append(row)
    return {"w": W, "h": H, "cells_rle": rows,
            "pickups": w.pickups, "deliveries": w.deliveries,
            "chargers": w.chargers, "tps": TPS}


@app.get("/api/state")
def state():
    return get_engine().state()


@app.get("/api/config")
def config():
    return CFG


@app.post("/api/control")
def control(body: ControlIn):
    global engine
    eng = get_engine()
    if body.robot_count is not None:
        CFG["robot_count"] = body.robot_count
    if body.order_rate is not None:
        CFG["order_rate"] = body.order_rate
    if body.speed is not None:
        CFG["speed"] = body.speed
    if body.scheduler is not None:
        CFG["scheduler"] = body.scheduler
    if body.seed is not None:
        CFG["seed"] = body.seed
    if body.action == "start":
        eng.running = True
    elif body.action == "pause":
        eng.running = False
    elif body.action == "resume":
        eng.running = True
    elif body.action == "reset":
        reset_engine()
    elif body.action == "config":
        reset_engine()
    return {"ok": True, "state": eng.state()}


@app.post("/api/benchmark")
def benchmark(body: BenchIn):
    return run_benchmark(seed=body.seed, robot_count=body.robot_count,
                         order_rate=body.order_rate, duration_s=body.duration_s)


@app.get("/api/benchmarks")
def benchmarks():
    return db.list_benchmarks()


@app.get("/api/debug")
def debug():
    return {"task_done": broadcast_task.done() if broadcast_task else None,
            "task_exc": repr(broadcast_task.exception()) if broadcast_task and broadcast_task.done() else None,
            "engine_tick": engine.tick if engine else None,
            "engine_running": engine.running if engine else None,
            "clients": len(clients)}


@app.websocket("/ws")
async def ws(websocket: WebSocket):
    await websocket.accept()
    clients.add(websocket)
    try:
        eng = get_engine()
        await websocket.send_text(json.dumps(eng.state()))
        while True:
            # client may send pings/control; ignore content
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        clients.discard(websocket)


# serve built frontend if present (frontend/dist for dev builds,
# backend/static for Docker images)
ROOT = Path(__file__).resolve().parent.parent.parent
for _cand in (ROOT / "frontend" / "dist", ROOT / "backend" / "static"):
    if (_cand / "index.html").exists():
        app.mount("/", StaticFiles(directory=str(_cand), html=True), name="static")
        break
