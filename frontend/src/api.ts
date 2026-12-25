import { useEffect, useRef, useState } from 'react'
import type { SimState, WorldInfo, BenchResult } from './types'

export function useWorld(): WorldInfo | null {
  const [w, setW] = useState<WorldInfo | null>(null)
  useEffect(() => {
    fetch('/api/world').then(r => r.json()).then(setW).catch(() => {})
  }, [])
  return w
}

export function useSim(): { state: SimState | null; connected: boolean } {
  const [state, setState] = useState<SimState | null>(null)
  const [connected, setConnected] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)
  useEffect(() => {
    let dead = false
    let retry: ReturnType<typeof setTimeout>
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${proto}://${location.host}/ws`)
      wsRef.current = ws
      ws.onopen = () => setConnected(true)
      ws.onmessage = e => { if (!dead) setState(JSON.parse(e.data)) }
      ws.onclose = () => {
        setConnected(false)
        if (!dead) retry = setTimeout(connect, 1500) // reconnect
      }
      ws.onerror = () => ws.close()
    }
    connect()
    return () => { dead = true; clearTimeout(retry); wsRef.current?.close() }
  }, [])
  return { state, connected }
}

export async function control(body: Record<string, unknown>) {
  await fetch('/api/control', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function runBenchmark(params: {
  seed: number; robot_count: number; order_rate: number; duration_s: number
}): Promise<BenchResult> {
  const r = await fetch('/api/benchmark', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

export interface BenchRow {
  id: number; created_at: number; policy: string; seed: number;
  robot_count: number; order_rate: number; duration_s: number;
  delivered: number; avg_delivery_s: number; throughput_per_min: number;
  total_distance: number; avg_distance_per_robot: number; utilization: number;
  collisions_prevented: number; collisions_actual: number;
  deadlocks_recovered: number;
}
export async function listBenchmarks(): Promise<BenchRow[]> {
  const r = await fetch('/api/benchmarks')
  return r.json()
}
