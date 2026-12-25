import { useEffect, useRef } from 'react'
import type { SimState, WorldInfo } from './types'

const ROBOT_COLORS = ['#38bdf8', '#f472b6', '#4ade80', '#fbbf24', '#a78bfa',
  '#fb923c', '#34d399', '#f87171', '#22d3ee', '#e879f9', '#facc15', '#60a5fa',
  '#2dd4bf', '#f97316', '#84cc16', '#e879f9']

const STATUS_COLOR: Record<string, string> = {
  idle: '#64748b', to_pickup: '#38bdf8', loading: '#4ade80',
  to_delivery: '#fbbf24', charging: '#22d3ee', parking: '#94a3b8',
}
const CELL = { FLOOR: 0, SHELF: 1, PICKUP: 2, DELIVERY: 3, CHARGER: 4 }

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

interface View { s: number; ox: number; oy: number }

export default function WarehouseCanvas({ world, state, selectedId, onSelect }: {
  world: WorldInfo; state: SimState | null
  selectedId: number | null
  onSelect: (id: number | null) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const cellsRef = useRef<Uint8Array | null>(null)
  const prevRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const lastTsRef = useRef(0)
  const stateRef = useRef<SimState | null>(null)
  const viewRef = useRef<View>({ s: 12, ox: 0, oy: 0 })
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const selRef = useRef<number | null>(null)
  const rafRef = useRef(0)
  const sizeRef = useRef({ w: 0, h: 0 })
  stateRef.current = state
  selRef.current = selectedId

  useEffect(() => { cellsRef.current = decodeCells(world) }, [world])

  // Fit the world to the canvas whenever the container size changes.
  // A ResizeObserver covers flex/grid relayouts that window 'resize' misses.
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const fit = () => {
      const cw = c.clientWidth, ch = c.clientHeight
      if (cw < 2 || ch < 2) return
      sizeRef.current = { w: cw, h: ch }
      const s = Math.min(cw / world.w, ch / world.h) * 0.96
      viewRef.current = {
        s: Math.max(s, 0.5),
        ox: (cw - s * world.w) / 2,
        oy: (ch - s * world.h) / 2,
      }
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(c)
    window.addEventListener('resize', fit)
    return () => { ro.disconnect(); window.removeEventListener('resize', fit) }
  }, [world])

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r)
      else ctx.rect(x, y, w, h)
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = viewRef.current
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left, my = e.clientY - rect.top
      const k = e.deltaY < 0 ? 1.15 : 1 / 1.15
      const ns = Math.min(48, Math.max(4, v.s * k))
      // zoom around cursor
      v.ox = mx - ((mx - v.ox) / v.s) * ns
      v.oy = my - ((my - v.oy) / v.s) * ns
      v.s = ns
    }
    const onDown = (e: PointerEvent) => {
      dragRef.current = { x: e.clientX, y: e.clientY, moved: false }
      canvas.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const dx = e.clientX - d.x, dy = e.clientY - d.y
      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
      if (d.moved) {
        const v = viewRef.current
        v.ox += dx; v.oy += dy
        d.x = e.clientX; d.y = e.clientY
      }
    }
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current
      dragRef.current = null
      if (!d || d.moved) return
      // click: hit-test robots
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left, my = e.clientY - rect.top
      const st = stateRef.current
      if (st) {
        const v = viewRef.current
        let best: number | null = null, bd = 1e9
        for (const r of st.robots) {
          const rx = v.ox + (r.x + 0.5) * v.s
          const ry = v.oy + (r.y + 0.5) * v.s
          const dist = Math.hypot(rx - mx, ry - my)
          if (dist < v.s * 0.9 && dist < bd) { bd = dist; best = r.id }
        }
        onSelect(best)
      }
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)

    const draw = (ts: number) => {
      const st = stateRef.current
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const cw = canvas.clientWidth, ch = canvas.clientHeight
      // Integer backing store; compare rounded ints so we don't reset
      // (and clear) the canvas every frame on fractional dpr sizes.
      const bw = Math.max(1, Math.round(cw * dpr))
      const bh = Math.max(1, Math.round(ch * dpr))
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw
        canvas.height = bh
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#070b10'
      ctx.fillRect(0, 0, cw, ch)
      const cells = cellsRef.current
      const v = viewRef.current
      if (!cells) { rafRef.current = requestAnimationFrame(draw); return }
      const { s, ox, oy } = v
      const px = (x: number) => ox + x * s
      const py = (y: number) => oy + y * s
      const alpha = st ? Math.min(1, (ts - lastTsRef.current) / 120) : 1
      if (st) lastTsRef.current = ts

      // ---- floor ----
      ctx.fillStyle = '#0d131b'
      ctx.fillRect(ox, oy, world.w * s, world.h * s)
      // subtle grid
      ctx.strokeStyle = 'rgba(56,189,248,0.045)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = 0; x <= world.w; x++) { ctx.moveTo(px(x), oy); ctx.lineTo(px(x), oy + world.h * s) }
      for (let y = 0; y <= world.h; y++) { ctx.moveTo(ox, py(y)); ctx.lineTo(ox + world.w * s, py(y)) }
      ctx.stroke()
      // floor edge
      ctx.strokeStyle = 'rgba(56,189,248,0.25)'
      ctx.strokeRect(ox, oy, world.w * s, world.h * s)

      // ---- stations (under shelves visually fine since zones are border rows) ----
      const station = (x: number, y: number, color: string, label: string) => {
        const X = px(x), Y = py(y)
        ctx.fillStyle = color + '14'
        ctx.fillRect(X, Y, s, s)
        ctx.strokeStyle = color + '88'
        ctx.setLineDash([s * 0.18, s * 0.12])
        ctx.strokeRect(X + s * 0.08, Y + s * 0.08, s * 0.84, s * 0.84)
        ctx.setLineDash([])
        if (s > 9) {
          ctx.fillStyle = color
          ctx.font = `700 ${Math.max(7, s * 0.3)}px ui-monospace, monospace`
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillText(label, X + s / 2, Y + s / 2)
        }
      }
      for (const [x, y] of world.pickups) station(x, y, '#4ade80', 'P')
      for (const [x, y] of world.deliveries) station(x, y, '#fbbf24', 'D')
      for (const [x, y] of world.chargers) station(x, y, '#22d3ee', 'C')

      // ---- shelves ----
      for (let y = 0; y < world.h; y++) {
        for (let x = 0; x < world.w; x++) {
          if (cells[y * world.w + x] !== CELL.SHELF) continue
          const X = px(x), Y = py(y)
          ctx.fillStyle = '#141d29'
          ctx.fillRect(X, Y, s, s)
          ctx.fillStyle = '#1b2635'
          ctx.fillRect(X + s * 0.06, Y + s * 0.06, s * 0.88, s * 0.34)
          ctx.strokeStyle = 'rgba(148,163,184,0.14)'
          ctx.strokeRect(X + 0.5, Y + 0.5, s - 1, s - 1)
        }
      }

      if (!st) { rafRef.current = requestAnimationFrame(draw); return }

      // ---- order markers ----
      for (const o of st.orders) {
        if (o.status === 'delivered') continue
        const active = o.status === 'assigned' || o.status === 'picked'
        const [qx, qy] = o.pickup, [dx, dy] = o.delivery
        ctx.fillStyle = active ? '#38bdf8' : '#475569'
        ctx.beginPath(); ctx.arc(px(qx + 0.5), py(qy + 0.5), Math.max(2, s * 0.12), 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = '#f59e0b'
        ctx.beginPath(); ctx.arc(px(dx + 0.5), py(dy + 0.5), Math.max(2, s * 0.12), 0, Math.PI * 2); ctx.stroke()
      }

      // ---- paths + robots ----
      const sel = selRef.current
      for (const r of st.robots) {
        const prev = prevRef.current.get(r.id)
        let rx = r.x + 0.5, ry = r.y + 0.5
        if (prev) {
          rx = prev.x + 0.5 + (r.x - prev.x) * alpha
          ry = prev.y + 0.5 + (r.y - prev.y) * alpha
        }
        prevRef.current.set(r.id, { x: rx - 0.5, y: ry - 0.5 })
        const X = px(rx), Y = py(ry)
        const col = ROBOT_COLORS[r.id % ROBOT_COLORS.length]
        const isSel = sel === r.id

        // planned route
        if (r.path.length > 1) {
          ctx.strokeStyle = isSel ? 'rgba(56,189,248,0.55)' : 'rgba(56,189,248,0.16)'
          ctx.lineWidth = isSel ? 1.6 : 1
          ctx.setLineDash(isSel ? [] : [s * 0.22, s * 0.18])
          ctx.beginPath()
          ctx.moveTo(X, Y)
          for (const [cx2, cy2] of r.path.slice(0, 80)) ctx.lineTo(px(cx2 + 0.5), py(cy2 + 0.5))
          ctx.stroke()
          ctx.setLineDash([])
        }

        // selection ring
        if (isSel) {
          ctx.strokeStyle = '#fbbf24'
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(X, Y, s * 0.62, 0, Math.PI * 2)
          ctx.stroke()
        }

        // battery arc
        const batCol = r.battery > 25 ? '#34d399' : '#ef4444'
        ctx.strokeStyle = batCol + 'cc'
        ctx.lineWidth = Math.max(1.5, s * 0.07)
        ctx.beginPath()
        ctx.arc(X, Y, s * 0.46, -Math.PI / 2, -Math.PI / 2 + (r.battery / 100) * Math.PI * 2)
        ctx.stroke()

        // body
        const bw = s * 0.62, bh = s * 0.46
        ctx.save()
        ctx.translate(X, Y)
        ctx.rotate((r.angle * Math.PI) / 180)
        ctx.fillStyle = '#0a0e13'
        ctx.beginPath(); roundRect(-bw / 2 - s * 0.04, -bh / 2 - s * 0.04, bw + s * 0.08, bh + s * 0.08, s * 0.12); ctx.fill()
        ctx.fillStyle = col
        ctx.beginPath(); roundRect(-bw / 2, -bh / 2, bw, bh, s * 0.1); ctx.fill()
        // directional chevron
        ctx.fillStyle = '#0a0e13'
        ctx.beginPath()
        ctx.moveTo(bw / 2, 0)
        ctx.lineTo(bw / 2 - s * 0.2, -bh * 0.32)
        ctx.lineTo(bw / 2 - s * 0.2, bh * 0.32)
        ctx.closePath(); ctx.fill()
        // top stripe
        ctx.fillStyle = 'rgba(255,255,255,0.35)'
        ctx.fillRect(-bw / 2 + s * 0.06, -bh / 2 + s * 0.05, bw * 0.4, bh * 0.18)
        ctx.restore()

        // carrying indicator (box on top when loaded/inbound)
        if (r.status === 'to_delivery' || r.status === 'loading') {
          ctx.fillStyle = '#fbbf24'
          ctx.fillRect(X - s * 0.12, Y - s * 0.52, s * 0.24, s * 0.18)
          ctx.strokeStyle = '#0a0e13'
          ctx.strokeRect(X - s * 0.12, Y - s * 0.52, s * 0.24, s * 0.18)
        }

        // ID label
        if (s > 6) {
          ctx.font = `700 ${Math.max(8, s * 0.3)}px ui-monospace, monospace`
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillStyle = '#0a0e13'
          ctx.fillText(`R${r.id}`, X, Y + 0.5)
        }
        // status dot
        ctx.fillStyle = STATUS_COLOR[r.status] ?? '#64748b'
        ctx.beginPath()
        ctx.arc(X - s * 0.34, Y - s * 0.34, Math.max(1.6, s * 0.08), 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#0a0e13'
        ctx.lineWidth = 1
        ctx.stroke()
      }
      rafRef.current = requestAnimationFrame(draw)
    }
    if (!rafRef.current) rafRef.current = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
    }
  }, [world, onSelect])

  return (
    <div className="relative h-full w-full">
      <canvas ref={ref} className="h-full w-full cursor-grab active:cursor-grabbing" />
      <div className="pointer-events-none absolute bottom-2 left-3 flex gap-3 text-[10px] text-slate-500">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#4ade80]" />PICKUP</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#fbbf24]" />DELIVERY</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#22d3ee]" />CHARGE</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#141d29] ring-1 ring-slate-600" />SHELF</span>
        <span className="text-slate-600">scroll = zoom · drag = pan · click robot = inspect</span>
      </div>
    </div>
  )
}
