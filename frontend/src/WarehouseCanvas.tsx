import { useEffect, useRef } from 'react'
import type { SimState, WorldInfo } from './types'

const COLORS = ['#38bdf8', '#f472b6', '#4ade80', '#fbbf24', '#a78bfa',
  '#fb923c', '#34d399', '#f87171', '#22d3ee', '#e879f9', '#facc15', '#60a5fa']

const STATUS_COLOR: Record<string, string> = {
  idle: '#64748b', to_pickup: '#38bdf8', loading: '#4ade80',
  to_delivery: '#fbbf24', charging: '#22d3ee',
}

function decodeCells(w: WorldInfo): Uint8Array {
  const cells = new Uint8Array(w.w * w.h)
  w.cells_rle.forEach((row, y) => {
    let x = 0
    for (const [v, len] of row) {
      cells.fill(v, y * w.w + x, y * w.w + x + len)
      x += len
    }
  })
  return cells
}

export default function WarehouseCanvas({ world, state }: {
  world: WorldInfo; state: SimState | null
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const cellsRef = useRef<Uint8Array | null>(null)
  const prevRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const lastTsRef = useRef(0)
  const stateRef = useRef<SimState | null>(null)
  stateRef.current = state

  useEffect(() => { cellsRef.current = decodeCells(world) }, [world])

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let raf = 0
    const draw = (ts: number) => {
      const state = stateRef.current
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const cw = canvas.clientWidth, ch = canvas.clientHeight
      if (canvas.width !== cw * dpr) { canvas.width = cw * dpr; canvas.height = ch * dpr }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#0a0e13'
      ctx.fillRect(0, 0, cw, ch)
      const cells = cellsRef.current
      if (!cells) { raf = requestAnimationFrame(draw); return }
      const cwCell = cw / world.w, chCell = ch / world.h
      const cell = Math.min(cwCell, chCell)
      const ox = (cw - cell * world.w) / 2, oy = (ch - cell * world.h) / 2

      // interpolate robot positions between WS updates (~100ms)
      const now = ts
      const alpha = state ? Math.min(1, (now - lastTsRef.current) / 120) : 1
      if (state) lastTsRef.current = now
      const px = (x: number) => ox + (x + 0.5) * cell
      const py = (y: number) => oy + (y + 0.5) * cell

      // zones
      for (const [x, y] of world.pickups) {
        ctx.fillStyle = 'rgba(74,222,128,0.12)'
        ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell)
        ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1
        ctx.strokeRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2)
      }
      for (const [x, y] of world.deliveries) {
        ctx.fillStyle = 'rgba(251,191,36,0.12)'
        ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell)
        ctx.strokeStyle = '#fbbf24'
        ctx.strokeRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2)
      }
      for (const [x, y] of world.chargers) {
        ctx.strokeStyle = '#22d3ee'
        ctx.strokeRect(ox + x * cell + 2, oy + y * cell + 2, cell - 4, cell - 4)
        ctx.fillStyle = '#22d3ee'
        ctx.fillRect(ox + x * cell + cell / 2 - 1, oy + y * cell + cell / 2 - 3, 2, 6)
        ctx.fillRect(ox + x * cell + cell / 2 - 3, oy + y * cell + cell / 2 - 1, 6, 2)
      }
      // shelves
      for (let y = 0; y < world.h; y++) {
        for (let x = 0; x < world.w; x++) {
          const v = cells[y * world.w + x]
          if (v === 1) {
            ctx.fillStyle = '#1c2530'
            ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell)
            ctx.strokeStyle = '#2b3646'
            ctx.strokeRect(ox + x * cell + 0.5, oy + y * cell + 0.5, cell - 1, cell - 1)
          }
        }
      }
      // order markers (queued/assigned) — small diamonds at pickup/delivery
      if (state) {
        for (const o of state.orders) {
          if (o.status === 'delivered') continue
          const [qx, qy] = o.pickup, [dx, dy] = o.delivery
          ctx.fillStyle = o.status === 'assigned' || o.status === 'picked' ? '#38bdf8' : '#64748b'
          ctx.beginPath()
          ctx.arc(px(qx), py(qy), cell * 0.18, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = '#f59e0b'
          ctx.beginPath()
          ctx.arc(px(dx), py(dy), cell * 0.18, 0, Math.PI * 2)
          ctx.stroke()
        }
        // paths + robots
        for (const r of state.robots) {
          const prev = prevRef.current.get(r.id)
          let rx = r.x, ry = r.y
          if (prev) {
            rx = prev.x + (r.x - prev.x) * alpha
            ry = prev.y + (r.y - prev.y) * alpha
          }
          prevRef.current.set(r.id, { x: r.x, y: r.y })
          // path polyline
          if (r.path.length > 1) {
            ctx.strokeStyle = 'rgba(56,189,248,0.18)'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(px(rx), py(ry))
            for (const [cx2, cy2] of r.path.slice(0, 60)) {
              ctx.lineTo(px(cx2), py(cy2))
            }
            ctx.stroke()
          }
          const col = COLORS[r.id % COLORS.length]
          // battery ring
          ctx.strokeStyle = r.battery > 25 ? '#34d399' : '#ef4444'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(px(rx), py(ry), cell * 0.42, -Math.PI / 2,
            -Math.PI / 2 + (r.battery / 100) * Math.PI * 2)
          ctx.stroke()
          // body
          ctx.save()
          ctx.translate(px(rx), py(ry))
          ctx.rotate((r.angle * Math.PI) / 180)
          ctx.fillStyle = col
          ctx.beginPath()
          ctx.roundRect(-cell * 0.3, -cell * 0.22, cell * 0.6, cell * 0.44, cell * 0.1)
          ctx.fill()
          ctx.fillStyle = '#0a0e13'
          ctx.beginPath()
          ctx.moveTo(cell * 0.3, 0)
          ctx.lineTo(cell * 0.12, -cell * 0.14)
          ctx.lineTo(cell * 0.12, cell * 0.14)
          ctx.closePath()
          ctx.fill()
          ctx.restore()
          // status dot
          ctx.fillStyle = STATUS_COLOR[r.status] ?? '#64748b'
          ctx.beginPath()
          ctx.arc(px(rx) - cell * 0.3, py(ry) - cell * 0.3, cell * 0.09, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [world])

  return <canvas ref={ref} className="h-full w-full" />
}
