import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import Viewer3D from './components/Viewer3D'
import PlanView from './components/PlanView'
import ShapeIcon from './components/ShapeIcon'
import type { Params, ShapeKind } from './geometry'
import {
  MAX_AXIS_VOXELS,
  buildGrid,
  computeDims,
  defaultAxis,
  snapDetail,
} from './geometry'
import type { Lang } from './i18n'
import { LANGS, t } from './i18n'
import type { Axis, Projection, Unit, View } from './types'

const DEFAULTS: Params = {
  kind: 'arc',
  width: 112,
  height: 56,
  depth: 16,
  detail: 1,
  fill: 'solid',
  thickness: 1,
  cut: 'around',
}

interface PlanSnapshot {
  params: Params
  heightAuto: boolean
  sphereUniform: boolean
}

function sameParams(a: Params, b: Params): boolean {
  return (
    a.kind === b.kind &&
    a.width === b.width &&
    a.height === b.height &&
    a.depth === b.depth &&
    a.detail === b.detail &&
    a.fill === b.fill &&
    a.thickness === b.thickness &&
    a.cut === b.cut
  )
}

function blurActiveInput() {
  const active = document.activeElement as HTMLElement | null
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT')
  ) {
    active.blur()
  }
}

function paramsForKind(kind: ShapeKind, prev: Params): Params {
  const fill: Params['fill'] = kind === 'arc' || kind === 'oval' ? 'solid' : 'shell'
  return {
    ...prev,
    kind,
    fill,
    thickness: prev.detail,
    cut: 'around',
  }
}

function defaultLayerFor(
  axis: Axis,
  d: { nx: number; ny: number; nz: number },
  kind: ShapeKind,
): number {
  if (axis === 'y') return kind === 'sphere' ? Math.floor(d.ny / 2) : 0
  return Math.floor((axis === 'x' ? d.nx : d.nz) / 2)
}

function defaultYLayer(kind: ShapeKind, d: { ny: number }): number {
  if (kind === 'dome') return 0
  if (kind === 'sphere') return Math.floor(d.ny / 2)
  return Math.max(0, d.ny - 1)
}

function detectLang(): Lang {
  try {
    const saved = localStorage.getItem('rm.lang')
    if (saved === 'ru' || saved === 'uk' || saved === 'en') return saved
  } catch {
    /* ignore */
  }
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'ru').toLowerCase()
  if (nav.startsWith('uk')) return 'uk'
  if (nav.startsWith('en')) return 'en'
  return 'ru'
}

function readHash(): {
  params: Params
  lang: Lang
  view: View
  unit: Unit
  layerY: number
} | null {
  if (typeof location === 'undefined' || !location.hash) return null
  const q = new URLSearchParams(location.hash.slice(1))
  const params: Params = { ...DEFAULTS }
  const kinds: ShapeKind[] = ['arc', 'oval', 'dome', 'sphere']
  const k = q.get('k')
  if (k && kinds.includes(k as ShapeKind)) params.kind = k as ShapeKind

  const num = (key: string, fallback: number, min: number, max: number) => {
    const raw = q.get(key)
    if (!raw) return fallback
    const n = Number(raw)
    if (!Number.isFinite(n)) return fallback
    return Math.max(min, Math.min(max, Math.round(n)))
  }

  params.width = num('w', params.width, 1, MAX_AXIS_VOXELS)
  params.height = num('h', params.height, 1, MAX_AXIS_VOXELS)
  params.depth = num('d', params.depth, 1, MAX_AXIS_VOXELS)
  params.detail = snapDetail(num('n', params.detail, 1, 16))
  params.thickness = num('t', params.detail, 1, 128)
  const f = q.get('f')
  if (f === 'solid' || f === 'shell') params.fill = f

  const langQ = q.get('lang')
  const lang: Lang = langQ === 'uk' || langQ === 'en' || langQ === 'ru' ? langQ : detectLang()
  const viewQ = q.get('view')
  const view: View = viewQ === '2d' || viewQ === '3d' ? viewQ : '3d'
  const unitQ = q.get('unit')
  const unit: Unit = unitQ === 'voxels' || unitQ === 'blocks' ? unitQ : params.kind === 'sphere' ? 'voxels' : 'blocks'

  const dims = computeDims(params)
  let layerY = defaultYLayer(params.kind, dims)
  const lyRaw = q.get('ly')
  if (lyRaw) {
    const n = Number(lyRaw)
    if (Number.isFinite(n)) {
      layerY = Math.max(0, Math.min(dims.ny - 1, Math.round(n)))
    }
  }

  return { params, lang, view, unit, layerY }
}

const BOOT = readHash()
const BOOT_PARAMS = BOOT?.params ?? DEFAULTS
const BOOT_GRID = computeDims(BOOT_PARAMS)
const BOOT_AXIS = defaultAxis(BOOT_PARAMS.kind)
const BOOT_LAYER_Y = BOOT?.layerY ?? defaultYLayer(BOOT_PARAMS.kind, BOOT_GRID)

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3.8 12h16.4M12 3.8v16.4" stroke="currentColor" strokeWidth="0.9" opacity="0.55" />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" opacity="0.9" />
    </svg>
  )
}

export default function App() {
  const [params, setParams] = useState<Params>(BOOT_PARAMS)
  const [lang, setLang] = useState<Lang>(BOOT?.lang ?? detectLang())
  const [view, setView] = useState<View>(BOOT?.view ?? '3d')
  const [unit, setUnit] = useState<Unit>(
    BOOT?.unit ?? (BOOT_PARAMS.kind === 'sphere' ? 'voxels' : 'blocks'),
  )
  const [heightAuto, setHeightAuto] = useState(
    BOOT_PARAMS.kind === 'arc' && BOOT_PARAMS.height === Math.round(BOOT_PARAMS.width / 2),
  )
  const [sphereUniform, setSphereUniform] = useState(
    BOOT_PARAMS.kind === 'sphere' &&
      BOOT_PARAMS.width === BOOT_PARAMS.height &&
      BOOT_PARAMS.height === BOOT_PARAMS.depth,
  )
  const [axis, setAxis] = useState<Axis>(BOOT_AXIS)
  const [layerY, setLayerY] = useState<number>(BOOT_LAYER_Y)
  const [sliceLayer, setSliceLayer] = useState(() =>
    defaultLayerFor(BOOT_AXIS, BOOT_GRID, BOOT_PARAMS.kind),
  )
  const [ghost, setGhost] = useState(true)
  const [deltaOnly, setDeltaOnly] = useState(false)
  const [projection, setProjection] = useState<Projection>('persp')

  const undoStackRef = useRef<PlanSnapshot[]>([])
  const redoStackRef = useRef<PlanSnapshot[]>([])
  const prevSnapRef = useRef<PlanSnapshot>({ params, heightAuto, sphereUniform })
  const currentSnapRef = useRef<PlanSnapshot>({ params, heightAuto, sphereUniform })
  const skipHistoryRef = useRef(false)
  const lastUndoPushRef = useRef(0)

  currentSnapRef.current = { params, heightAuto, sphereUniform }

  const grid = useMemo(() => buildGrid(params), [params])
  const effectiveLayerY = Math.min(Math.max(0, layerY), Math.max(0, grid.ny - 1))

  useEffect(() => {
    if (layerY > grid.ny - 1) setLayerY(Math.max(0, grid.ny - 1))
  }, [grid.ny, layerY])

  useEffect(() => {
    try {
      localStorage.setItem('rm.lang', lang)
    } catch {
      /* ignore */
    }
    const q = new URLSearchParams()
    q.set('k', params.kind)
    q.set('w', String(params.width))
    q.set('h', String(params.height))
    q.set('d', String(params.depth))
    q.set('n', String(params.detail))
    q.set('f', params.fill)
    q.set('t', String(params.thickness))
    q.set('lang', lang)
    q.set('view', view)
    q.set('unit', unit)
    q.set('ly', String(effectiveLayerY))
    try {
      history.replaceState(null, '', `#${q.toString()}`)
    } catch {
      /* ignore */
    }
  }, [params, lang, view, unit, effectiveLayerY])

  useEffect(() => {
    const snap: PlanSnapshot = { params, heightAuto, sphereUniform }
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false
      prevSnapRef.current = snap
      return
    }
    const prev = prevSnapRef.current
    if (
      sameParams(prev.params, params) &&
      prev.heightAuto === heightAuto &&
      prev.sphereUniform === sphereUniform
    ) {
      return
    }
    redoStackRef.current = []
    const now = performance.now()
    if (now - lastUndoPushRef.current > 700) {
      undoStackRef.current.push(prev)
      if (undoStackRef.current.length > 40) undoStackRef.current.shift()
    }
    lastUndoPushRef.current = now
    prevSnapRef.current = snap
  }, [params, heightAuto, sphereUniform])

  const undo = useCallback(() => {
    const entry = undoStackRef.current.pop()
    if (!entry) return
    redoStackRef.current.push(currentSnapRef.current)
    if (redoStackRef.current.length > 40) redoStackRef.current.shift()
    skipHistoryRef.current = true
    lastUndoPushRef.current = 0
    prevSnapRef.current = entry
    setParams(entry.params)
    setHeightAuto(entry.heightAuto)
    setSphereUniform(entry.sphereUniform)
    blurActiveInput()
  }, [])

  const redo = useCallback(() => {
    const entry = redoStackRef.current.pop()
    if (!entry) return
    undoStackRef.current.push(currentSnapRef.current)
    if (undoStackRef.current.length > 40) undoStackRef.current.shift()
    skipHistoryRef.current = true
    lastUndoPushRef.current = 0
    prevSnapRef.current = entry
    setParams(entry.params)
    setHeightAuto(entry.heightAuto)
    setSphereUniform(entry.sphereUniform)
    blurActiveInput()
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)
      const isUndo = key === 'z' && !e.shiftKey
      if (!isUndo && !isRedo) return
      const stack = isRedo ? redoStackRef.current : undoStackRef.current
      if (stack.length === 0) return
      e.preventDefault()
      if (isRedo) redo()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo, redo])

  const patch = (next: Partial<Params>) => {
    setParams((prev) => ({ ...prev, ...next }))
  }

  const onKind = (kind: ShapeKind) => {
    if (kind === params.kind) return
    lastUndoPushRef.current = 0
    const next = paramsForKind(kind, params)
    setParams(next)
    setHeightAuto(kind === 'arc' && next.height === Math.round(next.width / 2))
    setSphereUniform(
      kind === 'sphere' &&
        next.width === next.height &&
        next.height === next.depth,
    )
    setUnit(kind === 'sphere' ? 'voxels' : 'blocks')
    const dims = computeDims(next)
    setLayerY(defaultYLayer(kind, dims))
    const a = defaultAxis(kind)
    setAxis(a)
    if (a !== 'y') setSliceLayer(defaultLayerFor(a, dims, kind))
  }

  const onDim = (key: 'width' | 'height' | 'depth' | 'sphere', voxels: number) => {
    if (key === 'height') setHeightAuto(false)
    setParams((prev) => {
      const v = Math.max(1, Math.min(MAX_AXIS_VOXELS, Math.round(voxels)))
      const next = { ...prev }
      if (key === 'sphere') {
        next.width = v
        next.height = v
        next.depth = v
      } else if (key === 'width') {
        next.width = v
        if (next.kind === 'arc' && heightAuto) next.height = Math.max(2, Math.round(v / 2))
        if (next.kind === 'sphere' && sphereUniform) {
          next.height = v
          next.depth = v
        }
      } else if (key === 'height') {
        next.height = v
        if (next.kind === 'sphere' && sphereUniform) {
          next.width = v
          next.depth = v
        }
      } else {
        next.depth = v
        if (next.kind === 'sphere' && sphereUniform) {
          next.width = v
          next.height = v
        }
      }
      return next
    })
  }

  const onDetail = (n: number) => {
    const nn = snapDetail(n)
    setParams((prev) => ({
      ...prev,
      detail: nn,
      thickness: prev.thickness === prev.detail ? nn : prev.thickness,
    }))
  }

  const onSphereUniform = (v: boolean) => {
    setSphereUniform(v)
    if (v) {
      setParams((prev) => ({ ...prev, height: prev.width, depth: prev.width }))
    }
  }

  const onAxis = (a: Axis) => {
    setAxis(a)
    if (a !== 'y') setSliceLayer(defaultLayerFor(a, grid, params.kind))
  }

  const onReset = () => {
    lastUndoPushRef.current = 0
    setParams(DEFAULTS)
    setHeightAuto(true)
    setSphereUniform(true)
    setUnit('blocks')
    setView('3d')
    setAxis('z')
    setProjection('persp')
    setGhost(true)
    setDeltaOnly(false)
    const dims = computeDims(DEFAULTS)
    setLayerY(defaultYLayer(DEFAULTS.kind, dims))
    setSliceLayer(defaultLayerFor('z', dims, DEFAULTS.kind))
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Logo />
          </span>
          <div className="brand-text">
            <h1>{t(lang, 'title')}</h1>
            <p>{t(lang, 'tagline')}</p>
          </div>
        </div>
        <div className="spacer" />
        <div className="seg lang-toggle" role="group" aria-label={t(lang, 'lang')}>
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={lang === l.id ? 'active' : ''}
              onClick={() => setLang(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </header>

      <main className="main">
        <Sidebar
          p={params}
          lang={lang}
          unit={unit}
          grid={grid}
          heightAuto={heightAuto}
          sphereUniform={sphereUniform}
          onPatch={patch}
          onKind={onKind}
          onDim={onDim}
          onUnit={setUnit}
          onDetail={onDetail}
          onSphereUniform={onSphereUniform}
          onReset={onReset}
        />

        <section className="stage">
          <div className="stage-head">
            <span className="stage-icon">
              <ShapeIcon kind={params.kind} size={20} />
            </span>
            <span className="stage-title">{t(lang, params.kind)}</span>
            <span className="stage-sub">
              {grid.sx} × {grid.sy} × {grid.sz} {t(lang, 'shortVoxels')}
              {grid.n > 1
                ? ` · ${t(lang, 'gridLabel')} ${grid.nx} × ${grid.ny} × ${grid.nz}`
                : ''}
            </span>
          </div>

          <div className={`stage-body view-${view}`}>
            {view === '3d' ? (
              <Viewer3D
                grid={grid}
                cut={params.cut}
                lang={lang}
                layerTop={effectiveLayerY}
                onLayerTop={setLayerY}
                ghost={ghost}
                deltaOnly={deltaOnly}
                onGhost={setGhost}
                onDeltaOnly={setDeltaOnly}
                projection={projection}
                onProjection={setProjection}
                view={view}
                onView={setView}
              />
            ) : (
              <PlanView
                grid={grid}
                cut={params.cut}
                lang={lang}
                axis={axis}
                layer={axis === 'y' ? effectiveLayerY : sliceLayer}
                onAxis={onAxis}
                onLayer={(v) => {
                  if (axis === 'y') setLayerY(v)
                  else setSliceLayer(v)
                }}
                ghost={ghost}
                deltaOnly={deltaOnly}
                onGhost={setGhost}
                onDeltaOnly={setDeltaOnly}
                view={view}
                onView={setView}
              />
            )}
          </div>

          <div className="stage-foot">
            {view === '3d' ? (
              t(lang, 'orbitHint')
            ) : (
              <div className="foot-legend">
                <span className={deltaOnly ? 'is-muted' : ''}>
                  <i className="sw" style={{ background: '#bdb09a' }} />
                  {t(lang, 'keepLegend')}
                </span>
                <span className={deltaOnly ? 'is-muted' : ''}>
                  <i className="sw" style={{ background: '#b44a31' }} />
                  {t(lang, 'redLegend')}
                </span>
                <span>
                  <i className="sw sw-line" />
                  {t(lang, 'blockGridLegend')}
                </span>
                <span className={axis === 'y' ? '' : 'is-muted'}>
                  <i className="sw" style={{ background: '#ffd166' }} />
                  {t(lang, 'addedCells')}
                </span>
                <span className={axis === 'y' && ghost && !deltaOnly ? '' : 'is-muted'}>
                  <i className="sw" style={{ background: '#8fb6c8' }} />
                  {t(lang, 'ghostLayer')}
                </span>
                <span className={axis === 'y' && deltaOnly ? '' : 'is-muted'}>
                  <i className="sw" style={{ background: '#e08a72' }} />
                  {t(lang, 'removedCells')}
                </span>
                <span className="foot-sep">·</span>
                <span className="foot-hint">{t(lang, 'planHint')}</span>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}
