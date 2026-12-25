import { useState } from 'react'
import { useSim, useWorld } from './api'
import WarehouseCanvas from './WarehouseCanvas'
import { MetricsBar, OrderQueue, EventLog, Controls } from './panels'
import BenchmarkPanel from './BenchmarkPanel'

export default function App() {
  const world = useWorld()
  const { state, connected } = useSim()
  const [tab, setTab] = useState<'sim' | 'bench'>('sim')

  return (
    <div className="flex h-screen flex-col bg-[#0a0e13] text-slate-200">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold tracking-widest text-sky-400">WAREHOUSEFLOW</span>
          <span className="text-[10px] uppercase text-slate-500">autonomous multi-robot simulator</span>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className={connected ? 'text-green-400' : 'text-red-400'}>
            {connected ? '● live' : '○ reconnecting'}
          </span>
          <span className="text-slate-500">
            tick {state?.tick ?? 0} · t{Math.round((state?.metrics.sim_seconds ?? 0))}s · {state?.scheduler ?? 'fcfs'}
          </span>
        </div>
      </header>

      <nav className="flex gap-1 border-b border-slate-800 px-4 py-1 text-xs">
        {(['sim', 'bench'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`rounded px-3 py-1 ${tab === t ? 'bg-slate-800 text-sky-300' : 'text-slate-400 hover:text-slate-200'}`}>
            {t === 'sim' ? 'Simulation' : 'Benchmarks'}
          </button>
        ))}
      </nav>

      {tab === 'sim' ? (
        <main className="grid min-h-0 flex-1 grid-cols-1 gap-2 p-2 lg:grid-cols-[1fr_320px]">
          <div className="flex min-h-0 flex-col gap-2">
            <div className="min-h-0 flex-1 rounded border border-slate-800 bg-black/40">
              {world ? <WarehouseCanvas world={world} state={state} /> : <div className="p-4 text-slate-500">loading…</div>}
            </div>
            <div className="shrink-0">
              {state && <MetricsBar m={state.metrics} />}
            </div>
          </div>
          <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            <Controls state={state} />
            {state && <OrderQueue orders={state.orders} />}
            <EventLog state={state} />
            <div className="rounded border border-slate-700/60 bg-slate-900/60 p-2 text-[10px] leading-4 text-slate-500">
              <span className="text-green-400">■</span> pickup&nbsp;
              <span className="text-amber-400">■</span> delivery&nbsp;
              <span className="text-cyan-400">■</span> charger&nbsp;
              <span className="text-slate-500">■</span> shelf<br />
              Robots: colored body + battery ring + status dot. Path = planned route.
            </div>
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
