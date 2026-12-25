import { useState } from 'react'
import { useSim, useWorld } from './api'
import WarehouseCanvas from './WarehouseCanvas'
import { MetricsBar, OrderQueue, EventLog, Controls, RobotFleet, RobotDetail } from './panels'
import BenchmarkPanel from './BenchmarkPanel'

export default function App() {
  const world = useWorld()
  const { state, connected } = useSim()
  const [tab, setTab] = useState<'sim' | 'bench'>('sim')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selectedRobot = state?.robots.find(r => r.id === selectedId) ?? null

  return (
    <div className="flex h-screen flex-col bg-[#070b10] text-slate-200">
      <header className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950/60 px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-[13px] font-black text-cyan-400">W</span>
          <div>
            <div className="text-sm font-bold tracking-[0.2em] text-slate-100">WAREHOUSE<span className="text-cyan-400">FLOW</span></div>
            <div className="text-[9px] uppercase tracking-[0.18em] text-slate-500">autonomous fleet operations console</div>
          </div>
        </div>
        <div className="flex items-center gap-4 text-[11px]">
          {state && (
            <div className="hidden items-center gap-3 font-mono tabular-nums text-slate-400 sm:flex">
              <span>SIM <b className="text-slate-200">{state.metrics.sim_seconds}s</b></span>
              <span>TICK <b className="text-slate-200">{state.tick}</b></span>
              <span>SCHED <b className="text-cyan-300">{state.scheduler.toUpperCase()}</b></span>
            </div>
          )}
          <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${connected ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'}`} />
            {connected ? 'LIVE' : 'RECONNECTING'}
          </span>
        </div>
      </header>

      <nav className="flex gap-1 border-b border-slate-800/80 bg-slate-950/40 px-4 py-1">
        {(['sim', 'bench'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`rounded-t px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider transition-colors ${
              tab === t ? 'bg-slate-900 text-cyan-300 shadow-[inset_0_2px_0_#22d3ee]' : 'text-slate-500 hover:text-slate-300'}`}>
            {t === 'sim' ? '▣ Simulation' : '◔ Benchmarks'}
          </button>
        ))}
      </nav>

      {tab === 'sim' ? (
        <main className="grid min-h-0 flex-1 grid-cols-1 gap-2 p-2 lg:grid-cols-[1fr_330px]">
          <div className="flex min-h-0 flex-col gap-2">
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-slate-800 bg-[#0d131b] shadow-inner">
              {world
                ? <WarehouseCanvas world={world} state={state} selectedId={selectedId} onSelect={setSelectedId} />
                : <div className="flex h-full items-center justify-center text-slate-500">Loading warehouse…</div>}
            </div>
            {state && <MetricsBar m={state.metrics} />}
          </div>
          <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-0.5">
            <Controls state={state} />
            {state && <RobotFleet robots={state.robots} selectedId={selectedId} onSelect={setSelectedId} />}
            <RobotDetail robot={selectedRobot} />
            {state && <OrderQueue orders={state.orders} />}
            <EventLog state={state} />
          </aside>
        </main>
      ) : (
        <main className="min-h-0 flex-1 overflow-y-auto p-3">
          <BenchmarkPanel />
        </main>
      )}
    </div>
  )
}
