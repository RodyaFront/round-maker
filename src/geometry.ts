export type ShapeKind = 'arc' | 'oval' | 'dome' | 'sphere'
export type CutMode = 'around' | 'shape'
export type FillMode = 'solid' | 'shell'

export interface Params {
  kind: ShapeKind
  width: number // requested, voxels
  height: number // requested, voxels
  depth: number // requested, voxels
  detail: number // cell size in voxels
  fill: FillMode
  thickness: number // voxels
  cut: CutMode
}

export interface Dims {
  n: number
  nx: number
  ny: number
  nz: number
  sx: number
  sy: number
  sz: number
  total: number
  tooBig: boolean
}

export interface Grid extends Dims {
  cells: Uint8Array | null
  surface: Int32Array | null
  surfaceCount: number
}

export const MAX_AXIS_VOXELS = 512
export const MAX_CELLS = 12_000_000

/** Detail levels that map to real chisel modes, plus a whole block. */
export const DETAIL_LEVELS: number[] = [1, 2, 4, 8, 16]

export function snapDetail(n: number): number {
  let best = DETAIL_LEVELS[0]
  let bestD = Math.abs(n - best)
  for (let i = 1; i < DETAIL_LEVELS.length; i++) {
    const l = DETAIL_LEVELS[i]
    const d = Math.abs(n - l)
    if (d < bestD || (d === bestD && l > best)) {
      best = l
      bestD = d
    }
  }
  return best
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

export function clampInt(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(v)))
}

export function computeDims(p: Params): Dims {
  const n = clampInt(p.detail || 1, 1, 32)
  const reqX = clampInt(p.width || 1, 1, MAX_AXIS_VOXELS)
  const reqY = clampInt(p.height || 1, 1, MAX_AXIS_VOXELS)
  const reqZ = clampInt(p.depth || 1, 1, MAX_AXIS_VOXELS)

  const nx = Math.max(1, Math.round(reqX / n))
  const ny = Math.max(1, Math.round(reqY / n))
  const nz = Math.max(1, Math.round(reqZ / n))
  const total = nx * ny * nz

  return {
    n,
    nx,
    ny,
    nz,
    sx: nx * n,
    sy: ny * n,
    sz: nz * n,
    total,
    tooBig: total > MAX_CELLS,
  }
}

function makeInside(p: Params, d: Dims): (x: number, y: number, z: number) => boolean {
  const { kind, fill } = p
  const a = d.sx / 2
  const c = d.sz / 2
  const b = kind === 'arc' || kind === 'dome' ? d.sy : d.sy / 2
  const cy = kind === 'arc' || kind === 'dome' ? 0 : d.sy / 2
  const is2d = kind === 'arc' || kind === 'oval'

  const t = Math.max(0.0001, p.thickness)
  const a2 = a - t
  const b2 = b - t
  const c2 = c - t
  const hasInner = a2 > 0.01 && b2 > 0.01 && (is2d || c2 > 0.01)

  const outer = (x: number, y: number, z: number): boolean => {
    if (kind === 'arc') {
      const dx = (x - a) / a
      const dy = y / b
      return dx * dx + dy * dy <= 1
    }
    if (kind === 'oval') {
      const dx = (x - a) / a
      const dy = (y - cy) / b
      return dx * dx + dy * dy <= 1
    }
    if (kind === 'dome') {
      const dx = (x - a) / a
      const dy = y / b
      const dz = (z - c) / c
      return dx * dx + dy * dy + dz * dz <= 1
    }
    // sphere / ellipsoid
    const dx = (x - a) / a
    const dy = (y - cy) / b
    const dz = (z - c) / c
    return dx * dx + dy * dy + dz * dz <= 1
  }

  if (fill === 'solid' || !hasInner) return outer

  const inner = (x: number, y: number, z: number): boolean => {
    if (kind === 'arc') {
      const dx = (x - a) / a2
      const dy = y / b2
      return dx * dx + dy * dy <= 1
    }
    if (kind === 'oval') {
      const dx = (x - a) / a2
      const dy = (y - cy) / b2
      return dx * dx + dy * dy <= 1
    }
    if (kind === 'dome') {
      const dx = (x - a) / a2
      const dy = y / b2
      const dz = (z - c) / c2
      return dx * dx + dy * dy + dz * dz <= 1
    }
    const dx = (x - a) / a2
    const dy = (y - cy) / b2
    const dz = (z - c) / c2
    return dx * dx + dy * dy + dz * dz <= 1
  }

  return (x, y, z) => outer(x, y, z) && !inner(x, y, z)
}

export function buildGrid(p: Params): Grid {
  const d = computeDims(p)
  if (d.tooBig) {
    return { ...d, cells: null, surface: null, surfaceCount: 0 }
  }

  const { n, nx, ny, nz, total } = d
  const cells = new Uint8Array(total)
  const is2d = p.kind === 'arc' || p.kind === 'oval'
  const useMaskOutline = is2d && p.fill === 'shell'
  let idx = 0

  if (useMaskOutline) {
    // Filled mask in the XY plane; the shape is extruded along Z.
    const solid = makeInside({ ...p, fill: 'solid' }, d)
    const mask = new Uint8Array(nx * ny)
    for (let j = 0; j < ny; j++) {
      const y = (j + 0.5) * n
      for (let i = 0; i < nx; i++) {
        const x = (i + 0.5) * n
        mask[i + nx * j] = solid(x, y, 0) ? 1 : 0
      }
    }

    // Outline = boundary layers of the filled mask (4-neighbour).
    const remaining = mask.slice()
    const outline = new Uint8Array(nx * ny)
    const outside = (ii: number, jj: number): boolean => {
      if (ii < 0 || ii >= nx) return true
      if (jj >= ny) return true
      // An arc's base is an open edge, not a boundary side.
      if (jj < 0) return p.kind !== 'arc'
      return remaining[ii + nx * jj] === 0
    }
    const layers = Math.max(1, Math.round(p.thickness / n))
    for (let layer = 0; layer < layers; layer++) {
      const peel: number[] = []
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const id = i + nx * j
          if (!remaining[id]) continue
          if (
            outside(i - 1, j) ||
            outside(i + 1, j) ||
            outside(i, j - 1) ||
            outside(i, j + 1)
          ) {
            peel.push(id)
          }
        }
      }
      for (const id of peel) {
        outline[id] = 1
        remaining[id] = 0
      }
    }

    // Replicate the 2D outline through the extrusion depth.
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          cells[idx++] = outline[i + nx * j]
        }
      }
    }
  } else {
    const inside = makeInside(p, d)
    for (let k = 0; k < nz; k++) {
      const z = (k + 0.5) * n
      for (let j = 0; j < ny; j++) {
        const y = (j + 0.5) * n
        for (let i = 0; i < nx; i++) {
          const x = (i + 0.5) * n
          cells[idx++] = inside(x, y, z) ? 1 : 0
        }
      }
    }
  }

  const at = (i: number, j: number, k: number): boolean => {
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return false
    return cells[i + nx * (j + ny * k)] === 1
  }

  const surfaceList: number[] = []
  idx = 0
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++, idx++) {
        if (!cells[idx]) continue
        if (
          !at(i - 1, j, k) ||
          !at(i + 1, j, k) ||
          !at(i, j - 1, k) ||
          !at(i, j + 1, k) ||
          !at(i, j, k - 1) ||
          !at(i, j, k + 1)
        ) {
          surfaceList.push(idx)
        }
      }
    }
  }

  return {
    ...d,
    cells,
    surface: Int32Array.from(surfaceList),
    surfaceCount: surfaceList.length,
  }
}

/** Index of a cell in the flat array. */
export function cellIndex(g: Dims, i: number, j: number, k: number): number {
  return i + g.nx * (j + g.ny * k)
}

export function indexToCell(g: Dims, idx: number): { i: number; j: number; k: number } {
  const i = idx % g.nx
  const j = Math.floor(idx / g.nx) % g.ny
  const k = Math.floor(idx / (g.nx * g.ny))
  return { i, j, k }
}

export function cellsAtLayer(g: Dims, axis: 'x' | 'y' | 'z', layer: number): number {
  return axis === 'x' ? g.nx : axis === 'y' ? g.ny : g.nz
}

export function isCellInside(g: Grid, i: number, j: number, k: number): boolean {
  if (!g.cells) return false
  if (i < 0 || j < 0 || k < 0 || i >= g.nx || j >= g.ny || k >= g.nz) return false
  return g.cells[i + g.nx * (j + g.ny * k)] === 1
}

/** Is this cell kept (material that stays) for the given cut mode? */
export function isKept(inside: boolean, cut: CutMode): boolean {
  return cut === 'around' ? inside : !inside
}

const EMPTY_I32 = new Int32Array(0)

/**
 * Cells visible when only layers 0..maxJ are shown (a horizontal cutaway).
 * The cut face is made of the top faces of the cells at maxJ.
 */
export function visibleCells(g: Grid, maxJ: number): Int32Array {
  if (!g.cells || !g.surface) return EMPTY_I32
  const top = Math.min(g.ny - 1, Math.max(0, Math.floor(maxJ)))
  if (top >= g.ny - 1) return g.surface

  const { nx, ny, nz, cells } = g
  const at = (i: number, j: number, k: number): boolean => {
    if (i < 0 || k < 0 || i >= nx || k >= nz) return false
    if (j < 0 || j > top) return false
    return cells[i + nx * (j + ny * k)] === 1
  }

  const list: number[] = []
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j <= top; j++) {
      for (let i = 0; i < nx; i++) {
        if (!at(i, j, k)) continue
        if (
          !at(i - 1, j, k) ||
          !at(i + 1, j, k) ||
          !at(i, j - 1, k) ||
          !at(i, j + 1, k) ||
          !at(i, j, k - 1) ||
          !at(i, j, k + 1)
        ) {
          list.push(i + nx * (j + ny * k))
        }
      }
    }
  }
  return Int32Array.from(list)
}

export function defaultAxis(kind: ShapeKind): 'x' | 'y' | 'z' {
  return kind === 'dome' || kind === 'sphere' ? 'y' : 'z'
}

export interface LayerDelta {
  added: Uint8Array
  removed: Uint8Array
  addedCount: number
  removedCount: number
  total: number
}

/** Differences between the Y cell layer and the layer below it. */
export function layerDelta(g: Grid, layer: number): LayerDelta {
  const added = new Uint8Array(g.nx * g.nz)
  const removed = new Uint8Array(g.nx * g.nz)
  if (!g.cells) {
    return { added, removed, addedCount: 0, removedCount: 0, total: 0 }
  }
  const L = clamp(Math.round(layer), 0, Math.max(0, g.ny - 1))
  let addedCount = 0
  let removedCount = 0
  let total = 0
  for (let k = 0; k < g.nz; k++) {
    for (let i = 0; i < g.nx; i++) {
      const cur = g.cells[i + g.nx * (L + g.ny * k)] === 1
      const prev = L > 0 && g.cells[i + g.nx * (L - 1 + g.ny * k)] === 1
      const id = i + g.nx * k
      if (cur) total++
      if (cur && !prev) {
        added[id] = 1
        addedCount++
      } else if (!cur && prev) {
        removed[id] = 1
        removedCount++
      }
    }
  }
  return { added, removed, addedCount, removedCount, total }
}
