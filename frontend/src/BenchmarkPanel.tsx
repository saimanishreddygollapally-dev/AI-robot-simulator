import { useState } from 'react'
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { runBenchmark, listBenchmarks, type BenchRow } from './api'
import type { BenchResult } from './types'

const METRICS = [
  { key: 'delivered', label: 'Delivered' },
  { key: 'avg_delivery_s', label: 'Avg delivery (s)' },
  { key: 'total_distance', label: 'Total distance' },
  { key: 'utilization', label: 'Utilization' },
  { key: 'collisions_prevented', label: 'Collisions prevented' },
  { key: 'deadlocks_recovered', label: 'Deadlocks recovered' },
] as const

export default function BenchmarkPanel() {
  const [form, setForm] = useState({ seed: 1, robot_count: 8, order_rate: 0.4, duration_s: 120 })
  const [result, setResult] = useState<BenchResult | null>(null)
  const [history, setHistory] = useState<BenchRow[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    setBusy(true); setError('')
    try {
      const r = await runBenchmark(form)
      setResult(r)
      setHistory(await listBenchmarks())
    } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }

  const chartData = result ? METRICS.map(m => ({
    metric: m.label,
    FCFS: (result.fcfs as unknown as Record<string, number>)[m.key],
    Nearest: (result.nearest as unknown as Record<string, number>)[m.key],
  })) : []

  const delta = result ? result.comparison : null
  const pctRows = delta ? [
    ['Throughput', delta.throughput_gain_pct, '%'],
    ['Avg delivery time', delta.delivery_time_delta_pct, '%'],
    ['Distance travelled', delta.distance_delta_pct, '%'],
    ['Collisions prevented', delta.collision_delta, ''],
    ['Deliveries', delta.delivered_delta, ''],
  ] : []

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        {([['seed', 'Seed'], ['robot_count', 'Robots'], ['order_rate', 'Orders/s'], ['duration_s', 'Duration (s)']] as const).map(([k, label]) => (
          <label key={k} className="flex flex-col text-[10px] uppercase text-slate-500">
            {label}
            <input type="number" value={form[k]} step={k === 'order_rate' ? 0.1 : 1}
              onChange={e => setForm(f => ({ ...f, [k]: Number(e.target.value) }))}
              className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-200" />
          </label>
        ))}
        <button onClick={run} disabled={busy}
          className="rounded bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
          {busy ? 'Running…' : 'Run Benchmark (FCFS vs Nearest)'}
        </button>
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
      <p className="text-[11px] text-slate-500">
        Identical order stream, seed and duration for both policies. Results persist in SQLite.
      </p>

      {result && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded border border-slate-700/60 bg-slate-900/60 p-3">
            <div className="mb-2 text-xs uppercase text-slate-400">Metric comparison</div>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={chartData}>
                <CartesianGrid stroke="#1e293b" />
                <XAxis dataKey="metric" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="FCFS" fill="#38bdf8" />
                <Bar dataKey="Nearest" fill="#f472b6" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2">
            <div className="rounded border border-slate-700/60 bg-slate-900/60 p-3">
              <div className="mb-2 text-xs uppercase text-slate-400">Nearest vs FCFS (Δ%)</div>
              <table className="w-full text-xs">
                <tbody>
                  {pctRows.map(([k, v, u]) => (
                    <tr key={k as string} className="border-t border-slate-800">
                      <td className="py-1 text-slate-400">{k}</td>
                      <td className={`text-right font-semibold ${(v as number) > 0 ? 'text-green-400' : (v as number) < 0 ? 'text-red-400' : 'text-slate-300'}`}>
                        {(v as number) > 0 ? '+' : ''}{v}{u}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded border border-slate-700/60 bg-slate-900/60 p-3 text-[11px] text-slate-400">
              <div>Seed {result.config.seed} · {result.config.robot_count} robots · {result.config.order_rate} orders/s · {result.config.duration_s}s ({result.config.ticks_per_policy} ticks/policy)</div>
              <div className="mt-1">FCFS: {result.fcfs.delivered} deliveries, {result.fcfs.avg_delivery_s}s avg, {result.fcfs.collisions_actual} actual collisions</div>
              <div>Nearest: {result.nearest.delivered} deliveries, {result.nearest.avg_delivery_s}s avg, {result.nearest.collisions_actual} actual collisions</div>
            </div>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="rounded border border-slate-700/60 bg-slate-900/60 p-3">
          <div className="mb-2 text-xs uppercase text-slate-400">Throughput history (SQLite)</div>
          <ResponsiveContainer width="100%" height={160}>
            <LineChart data={[...history].reverse()}>
              <CartesianGrid stroke="#1e293b" />
              <XAxis dataKey="id" tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line dataKey="throughput_per_min" name="throughput/min" stroke="#38bdf8" dot={false} />
              <Line dataKey="delivered" name="delivered" stroke="#4ade80" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}
