import type { Metrics, OrderState, SimState } from './types'
import { control } from './api'

const STATUS_STYLE: Record<string, string> = {
  idle: 'text-slate-400', to_pickup: 'text-sky-400', loading: 'text-green-400',
  to_delivery: 'text-amber-400', charging: 'text-cyan-400',
  queued: 'text-slate-500', assigned: 'text-sky-400', picked: 'text-amber-400',
  delivered: 'text-green-500',
}

export function MetricCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded border border-slate-700/60 bg-slate-900/60 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-lg font-semibold text-slate-100">{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  )
}

export function MetricsBar({ m }: { m: Metrics }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      <MetricCard label="Delivered" value={m.delivered} sub={`${m.throughput_per_min}/min`} />
      <MetricCard label="Queued" value={m.queued} sub={`${m.in_progress} active`} />
      <MetricCard label="Avg delivery" value={`${m.avg_delivery_s}s`} />
      <MetricCard label="Distance" value={m.total_distance.toLocaleString()} sub={`${m.avg_distance_per_robot}/robot`} />
      <MetricCard label="Utilization" value={`${Math.round(m.utilization * 100)}%`} />
      <MetricCard label="Collisions" value={m.collisions_actual}
        sub={`${m.collisions_prevented} prevented · ${m.deadlocks_recovered} DL`} />
    </div>
  )
}

export function OrderQueue({ orders }: { orders: OrderState[] }) {
  const recent = [...orders].reverse().slice(0, 14)
  return (
    <div className="rounded border border-slate-700/60 bg-slate-900/60 p-2">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Order Queue</div>
      <div className="max-h-40 space-y-0.5 overflow-y-auto text-[11px]">
        {recent.map(o => (
          <div key={o.id} className="flex items-center justify-between">
            <span className="text-slate-400">#{o.id}</span>
            <span className="text-slate-500">{o.pickup}→{o.delivery}</span>
            <span className={STATUS_STYLE[o.status]}>{o.status}{o.assigned != null ? ` r${o.assigned}` : ''}</span>
            <span className="text-slate-600">{Math.round(o.wait_ticks / 10)}s</span>
          </div>
        ))}
        {recent.length === 0 && <div className="text-slate-600">no orders yet</div>}
      </div>
    </div>
  )
}

export function EventLog({ state }: { state: SimState | null }) {
  const log = state?.log ?? []
  return (
    <div className="rounded border border-slate-700/60 bg-slate-900/60 p-2">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Event Log</div>
      <div className="h-36 space-y-0.5 overflow-y-auto text-[11px]">
        {[...log].reverse().map((e, i) => (
          <div key={i} className="flex gap-2">
            <span className="text-slate-600">t{e.tick}</span>
            <span className={
              e.kind === 'deliver' ? 'text-green-400' :
              e.kind === 'deadlock' ? 'text-red-400' :
              e.kind === 'charge' ? 'text-cyan-400' : 'text-slate-400'}>
              {e.kind}
            </span>
            <span className="truncate text-slate-400">{e.msg}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function Controls({ state }: { state: SimState | null }) {
  const send = (body: Record<string, unknown>) => control(body)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={() => send({ action: state?.running ? 'pause' : 'resume' })}
        className="rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500">
        {state?.running ? 'Pause' : 'Resume'}
      </button>
      <button onClick={() => send({ action: 'reset' })}
        className="rounded bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600">
        Reset
      </button>
      <label className="flex items-center gap-1 text-[11px] text-slate-400">
        Speed
        <select defaultValue="1" onChange={e => send({ action: 'config', speed: Number(e.target.value) })}
          className="rounded bg-slate-800 px-1 py-1 text-xs">
          {[0.5, 1, 2, 4, 8].map(s => <option key={s} value={s}>{s}x</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1 text-[11px] text-slate-400">
        Scheduler
        <select defaultValue="fcfs" onChange={e => send({ action: 'config', scheduler: e.target.value })}
          className="rounded bg-slate-800 px-1 py-1 text-xs">
          <option value="fcfs">FCFS</option>
          <option value="nearest">Nearest</option>
        </select>
      </label>
      <label className="flex items-center gap-1 text-[11px] text-slate-400">
        Robots
        <input type="number" min={1} max={100} defaultValue={6}
          onBlur={e => send({ action: 'config', robot_count: Number(e.target.value) })}
          className="w-14 rounded bg-slate-800 px-1 py-1 text-xs" />
      </label>
      <label className="flex items-center gap-1 text-[11px] text-slate-400">
        Orders/s
        <input type="number" min={0} max={10} step={0.1} defaultValue={0.4}
          onBlur={e => send({ action: 'config', order_rate: Number(e.target.value) })}
          className="w-14 rounded bg-slate-800 px-1 py-1 text-xs" />
      </label>
    </div>
  )
}
