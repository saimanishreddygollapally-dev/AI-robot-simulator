import type { ReactNode } from 'react'
import type { Metrics, OrderState, RobotState, SimState } from './types'
import { control } from './api'

export const ROBOT_COLORS = ['#38bdf8', '#f472b6', '#4ade80', '#fbbf24', '#a78bfa',
  '#fb923c', '#34d399', '#f87171', '#22d3ee', '#e879f9', '#facc15', '#60a5fa',
  '#2dd4bf', '#f97316', '#84cc16']

export const STATUS_STYLE: Record<string, string> = {
  idle: 'bg-slate-700/60 text-slate-300',
  to_pickup: 'bg-sky-500/15 text-sky-300',
  loading: 'bg-emerald-500/15 text-emerald-300',
  to_delivery: 'bg-amber-500/15 text-amber-300',
  charging: 'bg-cyan-500/15 text-cyan-300',
  queued: 'bg-slate-700/60 text-slate-400',
  assigned: 'bg-sky-500/15 text-sky-300',
  picked: 'bg-amber-500/15 text-amber-300',
  delivered: 'bg-emerald-500/15 text-emerald-400',
}

export const STATUS_LABEL: Record<string, string> = {
  idle: 'IDLE', to_pickup: 'TO PICKUP', loading: 'LOADING',
  to_delivery: 'TO DELIVERY', charging: 'CHARGING',
  queued: 'QUEUED', assigned: 'ASSIGNED', picked: 'PICKED', delivered: 'DELIVERED',
}

export function MetricCard({ label, value, sub, accent }: {
  label: string; value: string | number; sub?: string; accent?: string
}) {
  return (
    <div className="rounded-md border border-slate-700/70 bg-gradient-to-b from-slate-900/80 to-slate-950/80 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">
        {accent && <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />}
        {label}
      </div>
      <div className="mt-0.5 text-xl font-bold tabular-nums text-slate-100">{value}</div>
      {sub && <div className="mt-0.5 text-[10px] tabular-nums text-slate-500">{sub}</div>}
    </div>
  )
}

export function MetricsBar({ m }: { m: Metrics }) {
  const utilColor = m.utilization > 0.7 ? '#fbbf24' : '#38bdf8'
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <MetricCard label="Delivered" value={m.delivered} sub={`${m.throughput_per_min}/min`} accent="#4ade80" />
      <MetricCard label="Queue" value={m.queued} sub={`${m.in_progress} active`} accent="#fbbf24" />
      <MetricCard label="Avg Delivery" value={`${m.avg_delivery_s}s`} accent="#38bdf8" />
      <MetricCard label="Distance" value={m.total_distance.toLocaleString()}
        sub={`${m.avg_distance_per_robot}/robot`} accent="#a78bfa" />
      <MetricCard label="Utilization" value={`${Math.round(m.utilization * 100)}%`}
        sub="fleet moving" accent={utilColor} />
      <MetricCard label="Collisions" value={m.collisions_actual} accent="#f87171"
        sub={`${m.collisions_prevented} prevented · ${m.deadlocks_recovered} DL`} />
    </div>
  )
}

function BatteryBar({ battery }: { battery: number }) {
  const col = battery > 50 ? '#34d399' : battery > 25 ? '#fbbf24' : '#ef4444'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
      <div className="h-full rounded-full transition-all" style={{ width: `${battery}%`, background: col }} />
    </div>
  )
}

export function RobotFleet({ robots, selectedId, onSelect }: {
  robots: RobotState[]; selectedId: number | null; onSelect: (id: number | null) => void
}) {
  return (
    <div className="rounded-md border border-slate-700/70 bg-slate-900/60">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Fleet</span>
        <span className="text-[10px] tabular-nums text-slate-500">{robots.length} units</span>
      </div>
      <div className="max-h-56 divide-y divide-slate-800/70 overflow-y-auto">
        {robots.map(r => {
          const col = ROBOT_COLORS[r.id % ROBOT_COLORS.length]
          const sel = selectedId === r.id
          return (
            <button key={r.id} onClick={() => onSelect(sel ? null : r.id)}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors ${
                sel ? 'bg-amber-500/10' : 'hover:bg-slate-800/50'}`}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: col }} />
              <span className="w-8 text-[11px] font-bold text-slate-200">R{r.id}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className={`rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wide ${STATUS_STYLE[r.status] ?? 'bg-slate-700 text-slate-300'}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                  <span className="text-[9px] tabular-nums text-slate-500">{Math.round(r.battery)}%</span>
                </div>
                <BatteryBar battery={r.battery} />
              </div>
              <span className="w-14 shrink-0 text-right text-[9px] tabular-nums text-slate-500">
                {r.order_id != null ? `#${r.order_id}` : '—'}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function RobotDetail({ robot }: { robot: RobotState | null }) {
  if (!robot) {
    return (
      <div className="rounded-md border border-dashed border-slate-700/70 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-500">
        Click a robot on the map to inspect it.
      </div>
    )
  }
  const col = ROBOT_COLORS[robot.id % ROBOT_COLORS.length]
  return (
    <div className="rounded-md border border-amber-500/30 bg-slate-900/70 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-3 w-3 rounded-sm" style={{ background: col }} />
        <span className="text-sm font-bold text-slate-100">Robot R{robot.id}</span>
        <span className={`ml-auto rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${STATUS_STYLE[robot.status] ?? ''}`}>
          {STATUS_LABEL[robot.status] ?? robot.status}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
        <span className="text-slate-500">Position</span>
        <span className="text-right font-mono tabular-nums text-slate-200">({robot.x}, {robot.y})</span>
        <span className="text-slate-500">Heading</span>
        <span className="text-right font-mono tabular-nums text-slate-200">{Math.round(robot.angle)}°</span>
        <span className="text-slate-500">Battery</span>
        <span className="text-right font-mono tabular-nums text-slate-200">{Math.round(robot.battery)}%</span>
        <span className="text-slate-500">Current task</span>
        <span className="text-right text-slate-200">{robot.order_id != null ? `Order #${robot.order_id}` : 'None'}</span>
        <span className="text-slate-500">Planned route</span>
        <span className="text-right font-mono tabular-nums text-slate-200">{robot.path.length} cells</span>
      </div>
      <div className="mt-2"><BatteryBar battery={robot.battery} /></div>
    </div>
  )
}

export function OrderQueue({ orders }: { orders: OrderState[] }) {
  const recent = [...orders].reverse().slice(0, 16)
  return (
    <div className="rounded-md border border-slate-700/70 bg-slate-900/60">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Orders</span>
        <span className="text-[10px] tabular-nums text-slate-500">{recent.length} shown</span>
      </div>
      <div className="max-h-44 divide-y divide-slate-800/60 overflow-y-auto">
        {recent.map(o => (
          <div key={o.id} className="flex items-center gap-2 px-3 py-1 text-[11px]">
            <span className="w-10 font-bold text-slate-300">#{o.id}</span>
            <span className="font-mono text-[10px] text-slate-500">
              {o.pickup[0]},{o.pickup[1]} <span className="text-slate-600">→</span> {o.delivery[0]},{o.delivery[1]}
            </span>
            <span className={`ml-auto rounded px-1.5 py-px text-[9px] font-semibold uppercase ${STATUS_STYLE[o.status] ?? ''}`}>
              {STATUS_LABEL[o.status] ?? o.status}
            </span>
            {o.assigned != null && <span className="w-7 text-right text-[9px] text-slate-500">R{o.assigned}</span>}
            <span className="w-9 text-right text-[9px] tabular-nums text-slate-600">{Math.round(o.wait_ticks / 10)}s</span>
          </div>
        ))}
        {recent.length === 0 && <div className="px-3 py-3 text-[11px] text-slate-600">No orders yet.</div>}
      </div>
    </div>
  )
}

export function EventLog({ state }: { state: SimState | null }) {
  const log = state?.log ?? []
  const kindColor: Record<string, string> = {
    deliver: 'text-emerald-400', deadlock: 'text-red-400', charge: 'text-cyan-400',
    reroute: 'text-violet-400', assign: 'text-sky-400', error: 'text-red-500',
  }
  return (
    <div className="rounded-md border border-slate-700/70 bg-slate-900/60">
      <div className="border-b border-slate-800 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
        Event Log
      </div>
      <div className="h-32 space-y-0.5 overflow-y-auto px-3 py-1.5 text-[10px]">
        {[...log].reverse().map((e, i) => (
          <div key={i} className="flex gap-2 font-mono">
            <span className="shrink-0 tabular-nums text-slate-600">t{e.tick}</span>
            <span className={`w-14 shrink-0 font-semibold uppercase ${kindColor[e.kind] ?? 'text-slate-400'}`}>{e.kind}</span>
            <span className="truncate text-slate-400">{e.msg}</span>
          </div>
        ))}
        {log.length === 0 && <div className="text-slate-600">Waiting for events…</div>}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
      {children}
    </label>
  )
}

const inputCls = 'w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px] text-slate-200 focus:border-cyan-500/60 focus:outline-none'

export function Controls({ state }: { state: SimState | null }) {
  const send = (body: Record<string, unknown>) => control(body)
  return (
    <div className="rounded-md border border-slate-700/70 bg-slate-900/60 p-3">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Simulation Control</div>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => send({ action: state?.running ? 'pause' : 'resume' })}
          className={`rounded px-3 py-1.5 text-[11px] font-bold ${
            state?.running ? 'bg-amber-500/90 text-slate-950 hover:bg-amber-400' : 'bg-emerald-500/90 text-slate-950 hover:bg-emerald-400'}`}>
          {state?.running ? '❚❚ Pause' : '▶ Resume'}
        </button>
        <button onClick={() => send({ action: 'reset' })}
          className="rounded border border-slate-600 px-3 py-1.5 text-[11px] font-bold text-slate-300 hover:border-slate-400 hover:text-white">
          ↺ Reset
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="Speed">
          <select defaultValue="1" onChange={e => send({ action: 'config', speed: Number(e.target.value) })} className={inputCls}>
            {[0.5, 1, 2, 4, 8].map(s => <option key={s} value={s}>{s}×</option>)}
          </select>
        </Field>
        <Field label="Scheduler">
          <select defaultValue="fcfs" onChange={e => send({ action: 'config', scheduler: e.target.value })} className={inputCls}>
            <option value="fcfs">FCFS</option>
            <option value="nearest">Nearest</option>
          </select>
        </Field>
        <Field label="Robots">
          <input type="number" min={1} max={100} defaultValue={6}
            onBlur={e => send({ action: 'config', robot_count: Number(e.target.value) })}
            className={inputCls} />
        </Field>
        <Field label="Orders/s">
          <input type="number" min={0} max={10} step={0.1} defaultValue={0.4}
            onBlur={e => send({ action: 'config', order_rate: Number(e.target.value) })}
            className={inputCls} />
        </Field>
      </div>
      <p className="mt-2 text-[9px] text-slate-600">Changing robots / rate / scheduler rebuilds the simulation.</p>
    </div>
  )
}
