import { useEffect, useMemo, useRef, useState } from 'react'
import type { CutMode, Grid, LayerDelta } from '../geometry'
import { clamp, layerDelta } from '../geometry'
import type { Lang } from '../i18n'
import { t } from '../i18n'
import type { Axis, View } from '../types'
import ViewSwitch from './ViewSwitch'

type Size = { w: number; h: number }

interface Props {
  grid: Grid
  cut: CutMode
  lang: Lang
  axis: Axis
  layer: number
  onAxis: (a: Axis) => void
  onLayer: (n: number) => void
  ghost: boolean
  deltaOnly: boolean
  onGhost: (v: boolean) => void
  onDeltaOnly: (v: boolean) => void
  view: View
  onView: (v: View) => void
}

const KEEP = '#bdb09a'
const CUT = '#b44a31'
const ADDED = '#ffd166'
const GHOST_FILL = 'rgba(143,182,200,0.46)'
const REMOVED_FILL = 'rgba(224,138,114,0.5)'
const ACCENT = '#e2c07a'

interface ViewGeom {
  cols: number
  rows: number
  cell: number
  base: number
  scale: number
  originX: number
  originY: number
  hAxis: Axis
  vAxis: Axis
  vUp: boolean
  hVox: number
  vVox: number
}

function computeView(
  grid: Grid,
  axis: Axis,
  size: Size,
  zoom: number,
  pan: { x: number; y: number },
): ViewGeom {
  const cols = axis === 'x' ? grid.nz : grid.nx
  const rows = axis === 'y' ? grid.nz : grid.ny
  const hVox = axis === 'x' ? grid.sz : grid.sx
  const vVox = axis === 'y' ? grid.sz : grid.sy
  const hAxis: Axis = axis === 'x' ? 'z' : 'x'
  const vAxis: Axis = axis === 'y' ? 'z' : 'y'
  const vUp = axis !== 'y'

  const pad = 32
  const availW = Math.max(20, size.w - pad * 2)
  const availH = Math.max(20, size.h - pad * 2)
  let base = Math.min(availW / cols, availH / rows)
  base = Math.min(base, 30)
  base = Math.max(base, 0.15)
  const scale = base * zoom
  const originX = (size.w - cols * scale) / 2 + pan.x
  const originY = (size.h - rows * scale) / 2 + pan.y

  return {
    cols,
    rows,
    cell: grid.n,
    base,
    scale,
    originX,
    originY,
    hAxis,
    vAxis,
    vUp,
    hVox,
    vVox,
  }
}

function cellAt(
  grid: Grid,
  axis: Axis,
  layer: number,
  col: number,
  row: number,
): { i: number; j: number; k: number } {
  if (axis === 'y') return { i: col, j: layer, k: row }
  if (axis === 'z') return { i: col, j: grid.ny - 1 - row, k: layer }
  return { i: layer, j: grid.ny - 1 - row, k: col }
}

function isInsideAt(grid: Grid, i: number, j: number, k: number): boolean {
  if (!grid.cells) return false
  if (i < 0 || j < 0 || k < 0 || i >= grid.nx || j >= grid.ny || k >= grid.nz) return false
  return grid.cells[i + grid.nx * (j + grid.ny * k)] === 1
}

function drawBase(
  ctx: CanvasRenderingContext2D,
  grid: Grid,
  cut: CutMode,
  axis: Axis,
  layer: number,
  v: ViewGeom,
  size: Size,
  delta: LayerDelta | null,
  ghost: boolean,
  deltaOnly: boolean,
) {
  const { cols, rows, scale, originX, originY, cell } = v

  ctx.fillStyle = 'rgba(8,13,17,0.5)'
  ctx.fillRect(originX, originY, cols * scale, rows * scale)

  if (axis === 'y' && delta) {
    const nx = grid.nx
    for (let row = 0; row < rows; row++) {
      const py = originY + row * scale
      for (let col = 0; col < cols; col++) {
        const { i, j, k } = cellAt(grid, axis, layer, col, row)
        const inside = isInsideAt(grid, i, j, k)
        const added = delta.added[col + nx * row] === 1
        if (deltaOnly) {
          if (added) ctx.fillStyle = ADDED
          else continue
        } else {
          ctx.fillStyle = inside ? (added ? ADDED : KEEP) : CUT
        }
        ctx.fillRect(originX + col * scale, py, scale + 0.6, scale + 0.6)
      }
    }
    if (deltaOnly || ghost) {
      ctx.fillStyle = deltaOnly ? REMOVED_FILL : GHOST_FILL
      for (let row = 0; row < rows; row++) {
        const py = originY + row * scale
        for (let col = 0; col < cols; col++) {
          if (delta.removed[col + nx * row]) {
            ctx.fillRect(originX + col * scale, py, scale + 0.6, scale + 0.6)
          }
        }
      }
    }
  } else {
    let lastKept: boolean | null = null
    for (let row = 0; row < rows; row++) {
      const py = originY + row * scale
      for (let col = 0; col < cols; col++) {
        const { i, j, k } = cellAt(grid, axis, layer, col, row)
        const inside = isInsideAt(grid, i, j, k)
        const kept = cut === 'around' ? inside : !inside
        if (kept !== lastKept) {
          ctx.fillStyle = kept ? KEEP : CUT
          lastKept = kept
        }
        ctx.fillRect(originX + col * scale, py, scale + 0.6, scale + 0.6)
      }
    }
  }

  // detail cell grid
  if (scale >= 3.4) {
    ctx.strokeStyle = 'rgba(8,12,16,0.26)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let c = 0; c <= cols; c++) {
      const x = Math.round(originX + c * scale) + 0.5
      ctx.moveTo(x, originY)
      ctx.lineTo(x, originY + rows * scale)
    }
    for (let r = 0; r <= rows; r++) {
      const y = Math.round(originY + r * scale) + 0.5
      ctx.moveTo(originX, y)
      ctx.lineTo(originX + cols * scale, y)
    }
    ctx.stroke()
  }

  // block edges (16 voxels)
  ctx.strokeStyle = 'rgba(232,226,212,0.4)'
  ctx.lineWidth = 1.15
  ctx.beginPath()
  for (let vx = 16; vx < v.hVox; vx += 16) {
    const x = originX + (vx / cell) * scale
    ctx.moveTo(x, originY)
    ctx.lineTo(x, originY + rows * scale)
  }
  const hBottom = originY + rows * scale
  for (let vy = 16; vy < v.vVox; vy += 16) {
    const y = v.vUp
      ? hBottom - (vy / cell) * scale
      : originY + (vy / cell) * scale
    ctx.moveTo(originX, y)
    ctx.lineTo(originX + cols * scale, y)
  }
  ctx.stroke()

  // symmetry axes through the centre of the build box
  const midH = originX + (v.hVox / 2 / cell) * scale
  const midV = v.vUp
    ? originY + rows * scale - (v.vVox / 2 / cell) * scale
    : originY + (v.vVox / 2 / cell) * scale
  ctx.save()
  ctx.setLineDash([3, 4])
  ctx.strokeStyle = 'rgba(217,182,115,0.55)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(midH, originY)
  ctx.lineTo(midH, originY + rows * scale)
  ctx.moveTo(originX, midV)
  ctx.lineTo(originX + cols * scale, midV)
  ctx.stroke()
  ctx.restore()

  // block index labels
  ctx.font = '10px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  ctx.fillStyle = 'rgba(163,180,192,0.92)'
  const pxBlock = (16 / cell) * scale
  if (pxBlock >= 19) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    const nb = Math.ceil(v.hVox / 16)
    for (let b = 0; b < nb; b++) {
      const center = Math.min(b * 16 + 8, v.hVox - 0.5)
      const x = originX + (center / cell) * scale
      ctx.fillText(String(b), x, originY - 7)
    }
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    const nbv = Math.ceil(v.vVox / 16)
    for (let b = 0; b < nbv; b++) {
      const center = Math.min(b * 16 + 8, v.vVox - 0.5)
      const y = v.vUp
        ? hBottom - (center / cell) * scale
        : originY + (center / cell) * scale
      ctx.fillText(String(b), originX - 7, y)
    }
  }

  // box
  ctx.strokeStyle = 'rgba(226,232,236,0.2)'
  ctx.lineWidth = 1
  ctx.strokeRect(originX + 0.5, originY + 0.5, cols * scale - 1, rows * scale - 1)

  // axis hints, bottom-right
  ctx.textAlign = 'right'
  ctx.textBaseline = 'bottom'
  ctx.font = '10.5px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  ctx.fillStyle = 'rgba(166,184,196,0.75)'
  ctx.fillText(`${v.hAxis.toUpperCase()} →`, size.w - 12, size.h - 22)
  ctx.fillText(`${v.vAxis.toUpperCase()} ${v.vUp ? '↑' : '↓'}`, size.w - 12, size.h - 10)
}

export default function PlanView({
  grid,
  cut,
  lang,
  axis,
  layer,
  onAxis,
  onLayer,
  ghost,
  deltaOnly,
  onGhost,
  onDeltaOnly,
  view,
  onView,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const overRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<ViewGeom | null>(null)
  const zoomRef = useRef(1)
  const dragRef = useRef<{
    sx: number
    sy: number
    ox: number
    oy: number
    moved: boolean
  } | null>(null)

  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hover, setHover] = useState<{ col: number; row: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  zoomRef.current = zoom

  const layerCount = axis === 'x' ? grid.nx : axis === 'y' ? grid.ny : grid.nz
  const layerIdx = clamp(layer, 0, Math.max(0, layerCount - 1))
  const delta = useMemo(
    () => (axis === 'y' ? layerDelta(grid, layerIdx) : null),
    [axis, grid, layerIdx],
  )
  const isY = axis === 'y'
  const noChanges =
    deltaOnly &&
    isY &&
    delta !== null &&
    delta.addedCount === 0 &&
    delta.removedCount === 0

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      setSize({ w: el.clientWidth, h: el.clientHeight })
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setHover(null)
  }, [axis])

  useEffect(() => {
    setHover(null)
  }, [grid.nx, grid.ny, grid.nz, grid.n])

  useEffect(() => {
    const cvs = baseRef.current
    if (!cvs || size.w <= 0 || size.h <= 0) return
    const v = computeView(grid, axis, size, zoom, pan)
    viewRef.current = v

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const bw = Math.max(1, Math.round(size.w * dpr))
    const bh = Math.max(1, Math.round(size.h * dpr))
    if (cvs.width !== bw) cvs.width = bw
    if (cvs.height !== bh) cvs.height = bh
    const ctx = cvs.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)
    drawBase(ctx, grid, cut, axis, layerIdx, v, size, delta, ghost, deltaOnly)
  }, [grid, cut, axis, layerIdx, size.w, size.h, zoom, pan, delta, ghost, deltaOnly])

  useEffect(() => {
    const cvs = overRef.current
    if (!cvs || size.w <= 0 || size.h <= 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const bw = Math.max(1, Math.round(size.w * dpr))
    const bh = Math.max(1, Math.round(size.h * dpr))
    if (cvs.width !== bw) cvs.width = bw
    if (cvs.height !== bh) cvs.height = bh
    const ctx = cvs.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)
    if (!hover) return
    const v = viewRef.current
    if (!v) return
    if (hover.col < 0 || hover.row < 0 || hover.col >= v.cols || hover.row >= v.rows) return
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 2
    ctx.strokeRect(
      v.originX + hover.col * v.scale + 1,
      v.originY + hover.row * v.scale + 1,
      Math.max(1, v.scale - 2),
      Math.max(1, v.scale - 2),
    )
  }, [hover, size.w, size.h, zoom, pan, axis, layerIdx, grid])

  useEffect(() => {
    const cvs = baseRef.current
    if (!cvs) return
    const onWheel = (e: WheelEvent) => {
      const v = viewRef.current
      if (!v) return
      e.preventDefault()
      const rect = cvs.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const worldX = (mx - v.originX) / v.scale
      const worldY = (my - v.originY) / v.scale
      const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16
      const nz = clamp(zoomRef.current * factor, 0.5, 12)
      const ns = v.base * nz
      const ox = mx - worldX * ns
      const oy = my - worldY * ns
      setZoom(nz)
      setPan({
        x: ox - (size.w - v.cols * ns) / 2,
        y: oy - (size.h - v.rows * ns) / 2,
      })
    }
    cvs.addEventListener('wheel', onWheel, { passive: false })
    return () => cvs.removeEventListener('wheel', onWheel)
  }, [size.w, size.h])

  const zoomBy = (f: number) => {
    const v = viewRef.current
    if (!v) return
    const nz = clamp(zoom * f, 0.5, 12)
    const ns = v.base * nz
    const cx = size.w / 2
    const cy = size.h / 2
    const wx = (cx - v.originX) / v.scale
    const wy = (cy - v.originY) / v.scale
    const ox = cx - wx * ns
    const oy = cy - wy * ns
    setZoom(nz)
    setPan({
      x: ox - (size.w - v.cols * ns) / 2,
      y: oy - (size.h - v.rows * ns) / 2,
    })
  }

  const resetView = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setHover(null)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    const el = e.currentTarget
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y, moved: false }
    setDragging(true)
    setHover(null)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const v = viewRef.current
    if (!v) return
    const drag = dragRef.current
    if (drag) {
      const dx = e.clientX - drag.sx
      const dy = e.clientY - drag.sy
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
      if (drag.moved) {
        setPan({ x: drag.ox + dx, y: drag.oy + dy })
        return
      }
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const col = Math.floor((mx - v.originX) / v.scale)
    const row = Math.floor((my - v.originY) / v.scale)
    if (col >= 0 && row >= 0 && col < v.cols && row < v.rows) {
      setHover({ col, row })
    } else {
      setHover(null)
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      dragRef.current = null
    }
    setDragging(false)
  }

  let hoverText: { cell: string; vox: string; block: string } | null = null
  const hoverCols = axis === 'x' ? grid.nz : grid.nx
  const hoverRows = axis === 'y' ? grid.nz : grid.ny
  if (hover && hover.col >= 0 && hover.row >= 0 && hover.col < hoverCols && hover.row < hoverRows) {
    const { i, j, k } = cellAt(grid, axis, layerIdx, hover.col, hover.row)
    const n = grid.n
    const x0 = i * n
    const y0 = j * n
    const z0 = k * n
    hoverText = {
      cell: `${t(lang, 'hoverCell')} X${i} Y${j} Z${k}`,
      vox: `${t(lang, 'voxRange')} ${x0}–${x0 + n - 1} / ${y0}–${y0 + n - 1} / ${z0}–${z0 + n - 1}`,
      block: `${t(lang, 'block')} ${Math.floor(x0 / 16)} / ${Math.floor(y0 / 16)} / ${Math.floor(z0 / 16)}`,
    }
  }

  const axisWord = axis === 'y' ? t(lang, 'layer') : t(lang, 'slice')
  const sliceStart = layerIdx * grid.n
  const sliceEnd = sliceStart + grid.n - 1

  const axes: { id: Axis; name: string }[] = [
    { id: 'x', name: t(lang, 'zy') },
    { id: 'y', name: t(lang, 'xz') },
    { id: 'z', name: t(lang, 'xy') },
  ]

  return (
    <div className="plan">
      <div className="plan-canvas" ref={wrapRef}>
        <canvas
          ref={baseRef}
          className={`slice-canvas${dragging ? ' dragging' : ''}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => {
            if (!dragRef.current) setHover(null)
          }}
        />
        <canvas ref={overRef} className="slice-overlay" />

        <ViewSwitch view={view} onView={onView} />

        {noChanges && <div className="no-changes">{t(lang, 'noChanges')}</div>}

        {hoverText && (
          <div className="hover-info">
            <span>{hoverText.cell}</span>
            <span>{hoverText.vox}</span>
            <span>{hoverText.block}</span>
          </div>
        )}

        {grid.tooBig && (
          <div className="overlay-msg">
            <strong>{t(lang, 'tooBig')}</strong>
          </div>
        )}
      </div>

      <div className="plan-bar">
        <div className="seg axis-tabs">
          {axes.map((a) => (
            <button
              key={a.id}
              type="button"
              className={axis === a.id ? 'active' : ''}
              onClick={() => onAxis(a.id)}
              aria-pressed={axis === a.id}
            >
              <b>{a.id.toUpperCase()}</b>
              <small>{a.name}</small>
            </button>
          ))}
        </div>

        <div className="layer-block">
          <div className="layer-readout">
            <span className="layer-name">
              {axisWord} {layerIdx + 1} / {layerCount}
            </span>
            <span className="layer-detail">
              {axis.toUpperCase()} {sliceStart}–{sliceEnd} · {t(lang, 'block')}{' '}
              {Math.floor(sliceStart / 16)}
              {isY && delta && (
                <span
                  className="delta-counts"
                  title={`${t(lang, 'addedCells')} / ${t(lang, 'removedCells')}`}
                >
                  {' · '}
                  <b className="delta-add">+{delta.addedCount}</b>
                  {delta.removedCount > 0 && (
                    <>
                      {' / '}
                      <b className="delta-rem">−{delta.removedCount}</b>
                    </>
                  )}
                </span>
              )}
            </span>
          </div>
          <div className="layer-control">
            <button
              type="button"
              className="step-btn"
              onClick={() => onLayer(Math.max(0, layerIdx - 1))}
              disabled={layerIdx <= 0}
              aria-label={`${t(lang, 'layer')} −`}
            >
              −
            </button>
            <button
              type="button"
              className="step-btn"
              onClick={() => onLayer(Math.min(layerCount - 1, layerIdx + 1))}
              disabled={layerIdx >= layerCount - 1}
              aria-label={`${t(lang, 'layer')} +`}
            >
              +
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, layerCount - 1)}
              step={1}
              value={layerIdx}
              onChange={(e) => onLayer(Number(e.target.value))}
              aria-label={t(lang, 'layer')}
            />
          </div>
          <div className="layer-toggles">
            <button
              type="button"
              className={`toggle-chip${ghost && isY ? ' on' : ''}`}
              onClick={() => onGhost(!ghost)}
              disabled={!isY}
              aria-pressed={ghost}
            >
              {t(lang, 'ghostLayer')}
            </button>
            <button
              type="button"
              className={`toggle-chip${deltaOnly && isY ? ' on' : ''}`}
              onClick={() => onDeltaOnly(!deltaOnly)}
              disabled={!isY}
              aria-pressed={deltaOnly}
            >
              {t(lang, 'deltaOnly')}
            </button>
          </div>
        </div>

        <div className="zoom-tools">
          <button type="button" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">
            −
          </button>
          <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in">
            +
          </button>
          <button type="button" onClick={resetView} aria-label={t(lang, 'resetView')}>
            ⤢
          </button>
        </div>
      </div>
    </div>
  )
}
