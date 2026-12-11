import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { CutMode, Grid, LayerDelta } from '../geometry'
import { layerDelta, visibleCells } from '../geometry'
import type { Lang } from '../i18n'
import { t } from '../i18n'
import type { Projection, View } from '../types'
import ViewSwitch from './ViewSwitch'

interface Props {
  grid: Grid
  cut: CutMode
  lang: Lang
  layerTop: number
  onLayerTop: (v: number) => void
  ghost: boolean
  deltaOnly: boolean
  onGhost: (v: boolean) => void
  onDeltaOnly: (v: boolean) => void
  projection: Projection
  onProjection: (p: Projection) => void
  view: View
  onView: (v: View) => void
}

interface SceneRef {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  persp: THREE.PerspectiveCamera
  ortho: THREE.OrthographicCamera
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera
  controls: OrbitControls
  group: THREE.Group
  lastFit: string
  lastSy: number
  mode: Projection
  tween: {
    fromDir: THREE.Vector3
    quat: THREE.Quaternion
    distance: number
    start: number
    duration: number
  } | null
  gizmo: Gizmo | null
}

const KEEP_COLOR = 0xc8bca6
const CUT_COLOR = 0xbf5738

function disposeGroup(group: THREE.Group) {
  for (let i = group.children.length - 1; i >= 0; i--) {
    const child = group.children[i]
    group.remove(child)
    child.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
      else if (mat) mat.dispose()
    })
  }
}

function configureControls(controls: OrbitControls) {
  controls.enableDamping = true
  controls.dampingFactor = 0.09
  controls.screenSpacePanning = true
  controls.minDistance = 4
  controls.maxDistance = 12000
  controls.minPolarAngle = 0.001
  controls.maxPolarAngle = Math.PI - 0.001
  controls.rotateSpeed = 0.85
}

function setSizes(s: SceneRef, w: number, h: number) {
  const aspect = w / Math.max(1, h)
  s.persp.aspect = aspect
  s.persp.updateProjectionMatrix()
  const vSize = s.ortho.top - s.ortho.bottom
  s.ortho.left = (-vSize * aspect) / 2
  s.ortho.right = (vSize * aspect) / 2
  s.ortho.updateProjectionMatrix()
}

function fitCamera(s: SceneRef, grid: Grid) {
  s.tween = null
  const { sx, sy, sz } = grid
  const radius = Math.sqrt(sx * sx + sy * sy + sz * sz) / 2
  const target = new THREE.Vector3(0, sy / 2, 0)
  const dir = new THREE.Vector3(0.92, 0.7, 1.16).normalize()
  const aspect = Math.max(0.35, s.persp.aspect || 1)

  if (s.mode === 'persp') {
    const vFov = (s.persp.fov * Math.PI) / 180
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect)
    const dist =
      Math.max(radius / Math.sin(vFov / 2), radius / Math.sin(hFov / 2)) * 1.16
    s.persp.position.copy(target).addScaledVector(dir, dist)
    s.persp.near = Math.max(0.1, dist / 400)
    s.persp.far = dist * 12
    s.persp.updateProjectionMatrix()
    s.controls.minDistance = Math.max(2, radius * 0.12)
    s.controls.maxDistance = Math.max(60, dist * 8)
    s.camera = s.persp
  } else {
    const need = radius * 1.14
    const vSize = aspect >= 1 ? need * 2 : (need * 2) / aspect
    const hSize = vSize * aspect
    s.ortho.left = -hSize / 2
    s.ortho.right = hSize / 2
    s.ortho.top = vSize / 2
    s.ortho.bottom = -vSize / 2
    s.ortho.zoom = 1
    const dist = Math.max(radius * 3, 20)
    s.ortho.near = 0.1
    s.ortho.far = dist * 12 + radius * 4
    s.ortho.position.copy(target).addScaledVector(dir, dist)
    s.ortho.up.set(0, 1, 0)
    s.ortho.lookAt(target)
    s.ortho.updateProjectionMatrix()
    s.controls.minDistance = Math.max(2, radius * 0.12)
    s.controls.maxDistance = Math.max(60, dist * 8)
    s.camera = s.ortho
  }

  s.controls.target.copy(target)
  s.controls.update()
}

function switchProjection(s: SceneRef, mode: Projection) {
  if (s.mode === mode) return
  s.tween = null
  const target = s.controls.target.clone()
  const current = s.camera
  const dir = current.position.clone().sub(target)
  if (dir.lengthSq() < 1e-9) dir.set(1, 1, 1)
  dir.normalize()
  const aspect = Math.max(0.35, s.persp.aspect || 1)

  if (mode === 'ortho') {
    const dist = Math.max(1, current.position.distanceTo(target))
    const vFov = (s.persp.fov * Math.PI) / 180
    const vSize = 2 * dist * Math.tan(vFov / 2)
    const hSize = vSize * aspect
    s.ortho.left = -hSize / 2
    s.ortho.right = hSize / 2
    s.ortho.top = vSize / 2
    s.ortho.bottom = -vSize / 2
    s.ortho.zoom = 1
    s.ortho.near = 0.1
    s.ortho.far = Math.max(2000, dist * 20)
    s.ortho.position.copy(current.position)
    s.ortho.up.copy(current.up)
    s.ortho.lookAt(target)
    s.ortho.updateProjectionMatrix()
  } else {
    const vSize = (s.ortho.top - s.ortho.bottom) / Math.max(1e-6, s.ortho.zoom)
    const vFov = (s.persp.fov * Math.PI) / 180
    const dist = Math.max(1, vSize / 2 / Math.tan(vFov / 2))
    s.persp.position.copy(target).addScaledVector(dir, dist)
    s.persp.near = Math.max(0.1, dist / 400)
    s.persp.far = dist * 12
    s.persp.up.copy(current.up)
    s.persp.updateProjectionMatrix()
  }

  const next = mode === 'ortho' ? s.ortho : s.persp
  s.controls.dispose()
  const controls = new OrbitControls(next, s.renderer.domElement)
  configureControls(controls)
  controls.addEventListener('start', () => {
    s.tween = null
  })
  controls.target.copy(target)
  controls.update()
  s.controls = controls
  s.camera = next
  s.mode = mode
}

interface Gizmo {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  clickables: THREE.Object3D[]
  axisParts: { dir: THREE.Vector3; object: THREE.Object3D }[]
  hover: THREE.Object3D | null
  drag: {
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    moved: boolean
    clickDir: THREE.Vector3 | null
  } | null
}

const GIZMO_AXES = [
  { axis: new THREE.Vector3(1, 0, 0), color: 0xe0644f, css: '#e0644f', label: 'X' },
  { axis: new THREE.Vector3(0, 1, 0), color: 0x8fc07a, css: '#8fc07a', label: 'Y' },
  { axis: new THREE.Vector3(0, 0, 1), color: 0x6a9fdd, css: '#6a9fdd', label: 'Z' },
]

type Side = 'top' | 'bottom' | 'left' | 'right' | 'front' | 'back'

const SIDE_LABELS: Record<Lang, Record<Side, string>> = {
  ru: { top: 'ВЕРХ', bottom: 'НИЗ', left: 'ЛЕВО', right: 'ПРАВО', front: 'ПЕРЕД', back: 'ЗАД' },
  uk: { top: 'ВЕРХ', bottom: 'НИЗ', left: 'ЛІВО', right: 'ПРАВО', front: 'ПЕРЕД', back: 'ЗАД' },
  en: { top: 'TOP', bottom: 'BOTTOM', left: 'LEFT', right: 'RIGHT', front: 'FRONT', back: 'BACK' },
}

const FACE_CSS = '#c7d4dd'

function makeFaceTexture(label: string, css: string): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#16212a'
    ctx.fillRect(0, 0, size, size)
    ctx.strokeStyle = css
    ctx.lineWidth = 5
    ctx.strokeRect(5, 5, size - 10, size - 10)
    ctx.fillStyle = css
    const family = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    let fontSize = 42
    ctx.font = `600 ${fontSize}px ${family}`
    while (fontSize > 16 && ctx.measureText(label).width > size - 24) {
      fontSize -= 2
      ctx.font = `600 ${fontSize}px ${family}`
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, size / 2, size / 2 + 2)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function makeAxisLabel(text: string, css: string): THREE.Sprite {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, size, size)
    ctx.fillStyle = css
    ctx.font = '700 86px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, size / 2, size / 2 + 4)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
  )
  sprite.scale.set(0.72, 0.72, 0.72)
  return sprite
}

function buildGizmo(host: HTMLElement, lang: Lang): Gizmo | null {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  } catch {
    return null
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.className = 'gizmo-canvas'
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-2.4, 2.4, 2.4, -2.4, 0.1, 40)
  camera.position.set(4, 3, 5)
  camera.lookAt(0, 0, 0)

  const clickables: THREE.Object3D[] = []
  const axisParts: { dir: THREE.Vector3; object: THREE.Object3D }[] = []

  const half = 1.0
  const planeGeo = new THREE.PlaneGeometry(half * 2, half * 2)
  const faceDefs: {
    side: Side
    dir: [number, number, number]
    pos: [number, number, number]
    rot: [number, number, number]
  }[] = [
    { side: 'right', dir: [1, 0, 0], pos: [half, 0, 0], rot: [0, Math.PI / 2, 0] },
    { side: 'left', dir: [-1, 0, 0], pos: [-half, 0, 0], rot: [0, -Math.PI / 2, 0] },
    { side: 'top', dir: [0, 1, 0], pos: [0, half, 0], rot: [-Math.PI / 2, 0, 0] },
    { side: 'bottom', dir: [0, -1, 0], pos: [0, -half, 0], rot: [Math.PI / 2, 0, 0] },
    { side: 'front', dir: [0, 0, 1], pos: [0, 0, half], rot: [0, 0, 0] },
    { side: 'back', dir: [0, 0, -1], pos: [0, 0, -half], rot: [0, Math.PI, 0] },
  ]
  for (const f of faceDefs) {
    const plane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ map: makeFaceTexture(SIDE_LABELS[lang][f.side], FACE_CSS) }),
    )
    plane.position.set(f.pos[0], f.pos[1], f.pos[2])
    plane.rotation.set(f.rot[0], f.rot[1], f.rot[2])
    plane.userData.dir = new THREE.Vector3(f.dir[0], f.dir[1], f.dir[2])
    plane.userData.kind = 'face'
    plane.userData.side = f.side
    plane.userData.baseColor = 0xffffff
    plane.userData.basePos = plane.position.clone()
    scene.add(plane)
    clickables.push(plane)
  }

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(half * 2, half * 2, half * 2)),
    new THREE.LineBasicMaterial({ color: 0x8fa7b4, transparent: true, opacity: 0.5 }),
  )
  scene.add(edges)

  const yUp = new THREE.Vector3(0, 1, 0)
  for (const a of GIZMO_AXES) {
    for (const sign of [1, -1]) {
      const dir = a.axis.clone().multiplyScalar(sign)

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 1.4, 8),
        new THREE.MeshBasicMaterial({ color: a.color }),
      )
      shaft.quaternion.setFromUnitVectors(yUp, dir)
      shaft.position.copy(dir).multiplyScalar(0.7)
      shaft.userData.dir = dir.clone()
      shaft.userData.kind = 'axis'
      shaft.userData.baseColor = a.color
      scene.add(shaft)
      clickables.push(shaft)
      axisParts.push({ dir: dir.clone(), object: shaft })

      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.26, 12),
        new THREE.MeshBasicMaterial({ color: a.color }),
      )
      cone.quaternion.setFromUnitVectors(yUp, dir)
      cone.position.copy(dir).multiplyScalar(1.48)
      cone.userData.dir = dir.clone()
      cone.userData.kind = 'axis'
      cone.userData.baseColor = a.color
      scene.add(cone)
      clickables.push(cone)
      axisParts.push({ dir: dir.clone(), object: cone })
    }

    const label = makeAxisLabel(a.label, a.css)
    label.position.copy(a.axis).multiplyScalar(1.92)
    label.userData.dir = a.axis.clone()
    label.userData.kind = 'label'
    label.userData.baseColor = 0xffffff
    scene.add(label)
    clickables.push(label)
    axisParts.push({ dir: a.axis.clone(), object: label })
  }

  renderer.domElement.style.cursor = 'default'
  return { renderer, scene, camera, clickables, axisParts, hover: null, drag: null }
}

function updateGizmoLabels(gizmo: Gizmo, lang: Lang) {
  gizmo.scene.traverse((o) => {
    const side = o.userData.side as Side | undefined
    if (!side) return
    const material = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined
    if (!material) return
    const old = material.map
    material.map = makeFaceTexture(SIDE_LABELS[lang][side], FACE_CSS)
    material.needsUpdate = true
    if (old) old.dispose()
  })
}

function disposeGizmo(gizmo: Gizmo | null) {  if (!gizmo) return
  gizmo.scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined
    const disposeMat = (m: THREE.Material) => {
      const withMap = m as THREE.Material & { map?: THREE.Texture | null }
      if (withMap.map) withMap.map.dispose()
      m.dispose()
    }
    if (Array.isArray(material)) material.forEach(disposeMat)
    else if (material) disposeMat(material)
  })
  gizmo.renderer.dispose()
  gizmo.renderer.domElement.remove()
}

function snapToDirection(s: SceneRef, dir: THREE.Vector3) {
  const target = s.controls.target.clone()
  const offset = s.camera.position.clone().sub(target)
  const distance = Math.max(0.001, offset.length())
  const fromDir = offset.clone().normalize()
  const toDir = dir.clone().normalize()
  // Top/bottom views sit exactly on the polar singularity, where the roll is
  // undefined and changes between clicks. A tiny fixed tilt makes them stable.
  if (Math.abs(toDir.y) > 0.999) {
    toDir.z += 0.003
    toDir.normalize()
  }
  s.tween = {
    fromDir,
    quat: new THREE.Quaternion().setFromUnitVectors(fromDir, toDir),
    distance,
    start: performance.now(),
    duration: 420,
  }
}

function orbitBy(s: SceneRef, dx: number, dy: number) {
  const target = s.controls.target
  const offset = s.camera.position.clone().sub(target)
  const spherical = new THREE.Spherical().setFromVector3(offset)
  spherical.theta -= dx * 0.012
  spherical.phi = THREE.MathUtils.clamp(
    spherical.phi - dy * 0.012,
    0.001,
    Math.PI - 0.001,
  )
  s.camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(spherical))
}

function applyGizmoHover(object: THREE.Object3D, on: boolean) {
  const material = (object as THREE.Mesh).material as
    | (THREE.Material & { color?: THREE.Color })
    | undefined
  const kind = object.userData.kind as string | undefined
  const base =
    typeof object.userData.baseColor === 'number' ? object.userData.baseColor : 0xffffff

  if (material?.color) {
    if (!on) material.color.setHex(base)
    else if (kind === 'face' || kind === 'label') material.color.setHex(0xf2cf8a)
    else material.color.setHex(base).lerp(new THREE.Color(0xffffff), 0.65)
  }

  if (kind === 'face') {
    const basePos = object.userData.basePos as THREE.Vector3 | undefined
    const dir = object.userData.dir as THREE.Vector3 | undefined
    if (basePos) {
      if (on && dir) object.position.copy(basePos).addScaledVector(dir, 0.045)
      else object.position.copy(basePos)
    }
  } else if (kind === 'label') {
    ;(object as THREE.Sprite).scale.setScalar(on ? 0.8 : 0.72)
  }
}

function setGizmoHover(gizmo: Gizmo, next: THREE.Object3D | null) {
  if (gizmo.hover === next) return
  if (gizmo.hover) applyGizmoHover(gizmo.hover, false)
  gizmo.hover = next
  if (next) applyGizmoHover(next, true)
  gizmo.renderer.domElement.style.cursor = next ? 'grab' : 'default'
}

function pickGizmo(gizmo: Gizmo, clientX: number, clientY: number): THREE.Object3D | null {
  const rect = gizmo.renderer.domElement.getBoundingClientRect()
  const px = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
  const py = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1)
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(px, py), gizmo.camera)
  const hits = ray.intersectObjects(gizmo.clickables, false)
  const hit = hits.find((h) => h.object.visible)
  return hit ? hit.object : null
}

function buildScene(
  group: THREE.Group,
  grid: Grid,
  cut: CutMode,
  maxJ: number,
  ghost: boolean,
  deltaOnly: boolean,
  delta: LayerDelta,
) {
  if (!grid.cells || !grid.surface) return
  if (grid.surfaceCount > 400_000) return
  const { n, nx, ny, sx, sy, sz } = grid
  const isCut = cut === 'shape'
  const vis = visibleCells(grid, maxJ)
  const cutActive = maxJ < ny - 1
  const deltaMode = deltaOnly && cutActive
  const topCells: number[] = []
  const bodyCells: number[] = []
  for (let q = 0; q < vis.length; q++) {
    const idx = vis[q]
    if (cutActive) {
      const j = Math.floor(idx / nx) % ny
      if (j === maxJ) {
        topCells.push(idx)
        continue
      }
    }
    bodyCells.push(idx)
  }

  const plainTop: number[] = []
  const addedTop: number[] = []
  for (const idx of topCells) {
    const i = idx % nx
    const k = Math.floor(idx / (nx * ny))
    if (delta.added[i + nx * k]) addedTop.push(idx)
    else plainTop.push(idx)
  }

  const ghostCells: number[] = []
  if (cutActive && maxJ > 0 && (ghost || deltaMode)) {
    for (let k = 0; k < grid.nz; k++) {
      for (let i = 0; i < nx; i++) {
        if (delta.removed[i + nx * k]) {
          ghostCells.push(i + nx * ((maxJ - 1) + ny * k))
        }
      }
    }
  }

  if (vis.length > 0) {
    const gap = Math.max(0.035, n * 0.032)
    const cube = Math.max(0.06, n - gap)
    const geo = new THREE.BoxGeometry(cube, cube, cube)
    const ghostGeo = new THREE.BoxGeometry(cube + 0.05, cube + 0.05, cube + 0.05)
    const m = new THREE.Matrix4()

    const addMesh = (
      indices: number[],
      material: THREE.Material,
      geometry: THREE.BufferGeometry = geo,
    ) => {
      if (!indices.length) return
      const mesh = new THREE.InstancedMesh(geometry, material, indices.length)
      mesh.frustumCulled = false
      for (let q = 0; q < indices.length; q++) {
        const idx = indices[q]
        const i = idx % nx
        const j = Math.floor(idx / nx) % ny
        const k = Math.floor(idx / (nx * ny))
        m.makeTranslation(
          (i + 0.5) * n - sx / 2,
          (j + 0.5) * n,
          (k + 0.5) * n - sz / 2,
        )
        mesh.setMatrixAt(q, m)
      }
      mesh.instanceMatrix.needsUpdate = true
      group.add(mesh)
    }

    const bodyMat = new THREE.MeshStandardMaterial({
      color: isCut ? CUT_COLOR : KEEP_COLOR,
      roughness: isCut ? 0.58 : 0.88,
      metalness: 0.04,
      emissive: isCut ? 0x2a0a04 : 0x000000,
      emissiveIntensity: isCut ? 0.5 : 0,
    })
    const topMat = new THREE.MeshStandardMaterial({
      color: isCut ? 0xff9458 : 0xf0b03a,
      roughness: isCut ? 0.5 : 0.7,
      metalness: 0.04,
      emissive: isCut ? 0x401607 : 0x3d2a08,
      emissiveIntensity: isCut ? 0.55 : 0.7,
    })
    const addedMat = new THREE.MeshStandardMaterial({
      color: isCut ? 0xffc08a : 0xffd166,
      roughness: 0.62,
      metalness: 0.04,
      emissive: isCut ? 0x401607 : 0x3d2a08,
      emissiveIntensity: 0.75,
    })
    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0x8fb6c8,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
    const removedGhostMat = new THREE.MeshBasicMaterial({
      color: 0xe08a72,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })

    if (deltaMode) {
      addMesh(addedTop, addedMat)
      addMesh(ghostCells, removedGhostMat, ghostGeo)
    } else {
      addMesh(bodyCells, bodyMat)
      if (cutActive) {
        addMesh(plainTop, topMat)
        addMesh(addedTop, addedMat)
        if (ghost) addMesh(ghostCells, ghostMat, ghostGeo)
      }
    }
  }
  // floor
  const floorGeo = new THREE.PlaneGeometry(sx, sz)
  const floorMat = new THREE.MeshBasicMaterial({
    color: 0x0a1015,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  })
  const floor = new THREE.Mesh(floorGeo, floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.02
  group.add(floor)

  // block grid (16 voxels) on all six faces of the bounding box
  const xs: number[] = []
  const ys: number[] = []
  const zs: number[] = []
  for (let x = 16; x < sx; x += 16) xs.push(x)
  for (let y = 16; y < sy; y += 16) ys.push(y)
  for (let z = 16; z < sz; z += 16) zs.push(z)

  const lines: number[] = []
  const px = (v: number) => v - sx / 2
  const pz = (v: number) => v - sz / 2

  // bottom and top (XZ planes)
  for (const yFace of [0.01, sy]) {
    for (const x of xs) {
      lines.push(px(x), yFace, pz(0), px(x), yFace, pz(sz))
    }
    for (const z of zs) {
      lines.push(px(0), yFace, pz(z), px(sx), yFace, pz(z))
    }
  }
  // front and back (XY planes)
  for (const zFace of [0, sz]) {
    for (const x of xs) {
      lines.push(px(x), 0, pz(zFace), px(x), sy, pz(zFace))
    }
    for (const y of ys) {
      lines.push(px(0), y, pz(zFace), px(sx), y, pz(zFace))
    }
  }
  // left and right (ZY planes)
  for (const xFace of [0, sx]) {
    for (const z of zs) {
      lines.push(px(xFace), 0, pz(z), px(xFace), sy, pz(z))
    }
    for (const y of ys) {
      lines.push(px(xFace), y, pz(0), px(xFace), y, pz(sz))
    }
  }
  const gridGeo = new THREE.BufferGeometry()
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
  const gridMat = new THREE.LineBasicMaterial({
    color: 0x5b7f90,
    transparent: true,
    opacity: 0.42,
  })
  group.add(new THREE.LineSegments(gridGeo, gridMat))

  // bounding box edges
  const x0 = -sx / 2
  const x1 = sx / 2
  const z0 = -sz / 2
  const z1 = sz / 2
  const y0 = 0
  const y1 = sy
  const box: number[] = []
  const corners: [number, number][] = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ]
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]
    const [bx, bz] = corners[(i + 1) % 4]
    box.push(ax, y0, az, bx, y0, bz)
    box.push(ax, y1, az, bx, y1, bz)
    box.push(ax, y0, az, ax, y1, az)
  }
  const boxGeo = new THREE.BufferGeometry()
  boxGeo.setAttribute('position', new THREE.Float32BufferAttribute(box, 3))
  const boxMat = new THREE.LineBasicMaterial({
    color: 0x8ea9b5,
    transparent: true,
    opacity: 0.26,
  })
  group.add(new THREE.LineSegments(boxGeo, boxMat))
}

export default function Viewer3D({
  grid,
  cut,
  lang,
  layerTop,
  onLayerTop,
  ghost,
  deltaOnly,
  onGhost,
  onDeltaOnly,
  projection,
  onProjection,
  view,
  onView,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const gizmoHostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<SceneRef | null>(null)
  const langRef = useRef(lang)
  langRef.current = lang
  const forceFit = useRef(false)
  const [fitTick, setFitTick] = useState(0)
  const [contextLost, setContextLost] = useState(false)

  const maxJ = Math.max(0, Math.min(grid.ny - 1, Math.floor(layerTop)))
  const delta = useMemo(() => layerDelta(grid, maxJ), [grid, maxJ])
  const cutActive = maxJ < grid.ny - 1

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setContextLost(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.domElement.className = 'webgl'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const persp = new THREE.PerspectiveCamera(36, 1, 0.1, 20000)
    persp.position.set(1, 0.8, 1.2)
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20000)
    ortho.position.copy(persp.position)

    const controls = new OrbitControls(persp, renderer.domElement)
    configureControls(controls)

    const hemi = new THREE.HemisphereLight(0xdfe9f2, 0x241a12, 1.3)
    const key = new THREE.DirectionalLight(0xfff1da, 2.5)
    key.position.set(0.55, 1, 0.35)
    const fill = new THREE.DirectionalLight(0x9fc4d6, 1.15)
    fill.position.set(-0.8, 0.45, -0.6)
    const rim = new THREE.DirectionalLight(0xffffff, 0.45)
    rim.position.set(0, -0.6, 0.2)
    scene.add(hemi, key, fill, rim)

    const group = new THREE.Group()
    scene.add(group)

    const state: SceneRef = {
      renderer,
      scene,
      persp,
      ortho,
      camera: persp,
      controls,
      group,
      lastFit: '',
      lastSy: 0,
      mode: 'persp',
      tween: null,
      gizmo: null,
    }

    const gizmoHost = gizmoHostRef.current
    const gizmo = gizmoHost ? buildGizmo(gizmoHost, langRef.current) : null
    state.gizmo = gizmo
    if (gizmoHost) gizmoHost.style.display = gizmo ? '' : 'none'

    let gizmoRo: ResizeObserver | null = null
    if (gizmo && gizmoHost) {
      const resizeGizmo = () => {
        const w = gizmoHost.clientWidth || 112
        const h = gizmoHost.clientHeight || 112
        gizmo.renderer.setSize(w, h, false)
        const aspect = w / Math.max(1, h)
        const half = 2.4
        gizmo.camera.left = -half * aspect
        gizmo.camera.right = half * aspect
        gizmo.camera.top = half
        gizmo.camera.bottom = -half
        gizmo.camera.updateProjectionMatrix()
      }
      resizeGizmo()
      gizmoRo = new ResizeObserver(resizeGizmo)
      gizmoRo.observe(gizmoHost)
    }

    const onGizmoDown = (e: PointerEvent) => {
      const s = sceneRef.current
      if (!s || !s.gizmo || e.button !== 0) return
      e.preventDefault()
      const g = s.gizmo
      const hit = pickGizmo(g, e.clientX, e.clientY)
      g.drag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        clickDir: (hit?.userData.dir as THREE.Vector3 | undefined)?.clone() ?? null,
      }
      try {
        g.renderer.domElement.setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      g.renderer.domElement.style.cursor = 'grabbing'
      s.tween = null
    }

    const onGizmoMove = (e: PointerEvent) => {
      const s = sceneRef.current
      if (!s || !s.gizmo) return
      const g = s.gizmo
      const drag = g.drag
      if (drag && drag.pointerId === e.pointerId) {
        const dx = e.clientX - drag.lastX
        const dy = e.clientY - drag.lastY
        drag.lastX = e.clientX
        drag.lastY = e.clientY
        if (!drag.moved) {
          if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return
          drag.moved = true
          setGizmoHover(g, null)
          g.renderer.domElement.style.cursor = 'grabbing'
        }
        s.tween = null
        orbitBy(s, dx, dy)
        return
      }
      setGizmoHover(g, pickGizmo(g, e.clientX, e.clientY))
    }

    const finishGizmoDrag = (e: PointerEvent, click: boolean) => {
      const s = sceneRef.current
      if (!s || !s.gizmo) return
      const g = s.gizmo
      const drag = g.drag
      if (!drag || drag.pointerId !== e.pointerId) return
      g.drag = null
      try {
        g.renderer.domElement.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      g.renderer.domElement.style.cursor = 'default'
      if (click && !drag.moved && drag.clickDir) {
        setGizmoHover(g, null)
        snapToDirection(s, drag.clickDir)
      } else {
        setGizmoHover(g, pickGizmo(g, e.clientX, e.clientY))
      }
    }

    const onGizmoUp = (e: PointerEvent) => finishGizmoDrag(e, true)
    const onGizmoCancel = (e: PointerEvent) => finishGizmoDrag(e, false)
    const onGizmoLeave = () => {
      const s = sceneRef.current
      if (!s?.gizmo || s.gizmo.drag) return
      setGizmoHover(s.gizmo, null)
    }
    if (gizmo) {
      const el = gizmo.renderer.domElement
      el.addEventListener('pointerdown', onGizmoDown)
      el.addEventListener('pointermove', onGizmoMove)
      el.addEventListener('pointerup', onGizmoUp)
      el.addEventListener('pointercancel', onGizmoCancel)
      el.addEventListener('pointerleave', onGizmoLeave)
    }

    state.controls.addEventListener('start', () => {
      state.tween = null
    })

    const resize = () => {
      const w = host.clientWidth || 1
      const h = host.clientHeight || 1
      renderer.setSize(w, h, false)
      setSizes(state, w, h)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(host)

    let raf = 0
    const loop = () => {
      const tw = state.tween
      if (tw) {
        const t = Math.min(1, (performance.now() - tw.start) / tw.duration)
        const e = t * t * (3 - 2 * t)
        const q = new THREE.Quaternion().slerp(tw.quat, e)
        const dir = tw.fromDir.clone().applyQuaternion(q)
        state.camera.position.copy(state.controls.target).addScaledVector(dir, tw.distance)
        if (t >= 1) state.tween = null
      }
      state.controls.update()

      if (state.gizmo) {
        const g = state.gizmo
        const dir = state.camera.position.clone().sub(state.controls.target)
        if (dir.lengthSq() < 1e-8) dir.set(1, 1, 1)
        dir.normalize()
        g.camera.position.copy(dir).multiplyScalar(6)
        g.camera.up.copy(state.camera.up)
        g.camera.lookAt(0, 0, 0)
        for (const part of g.axisParts) {
          part.object.visible = part.dir.dot(dir) < 0.92
        }
        g.renderer.render(g.scene, g.camera)
      }

      renderer.render(scene, state.camera)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    const onLost = (e: Event) => {
      e.preventDefault()
      setContextLost(true)
    }
    renderer.domElement.addEventListener('webglcontextlost', onLost)

    sceneRef.current = state

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      if (gizmoRo) gizmoRo.disconnect()
      renderer.domElement.removeEventListener('webglcontextlost', onLost)
      if (gizmo) {
        const el = gizmo.renderer.domElement
        el.removeEventListener('pointerdown', onGizmoDown)
        el.removeEventListener('pointermove', onGizmoMove)
        el.removeEventListener('pointerup', onGizmoUp)
        el.removeEventListener('pointercancel', onGizmoCancel)
        el.removeEventListener('pointerleave', onGizmoLeave)
      }
      state.controls.dispose()
      disposeGroup(group)
      disposeGizmo(gizmo)
      renderer.dispose()
      renderer.domElement.remove()
      sceneRef.current = null
    }
  }, [])

  useEffect(() => {
    const s = sceneRef.current
    if (!s) return
    disposeGroup(s.group)
    buildScene(s.group, grid, cut, maxJ, ghost, deltaOnly, delta)

    const sig = `${grid.sx}x${grid.sy}x${grid.sz}`
    if (!s.lastFit || forceFit.current) {
      s.lastFit = sig
      s.lastSy = grid.sy
      fitCamera(s, grid)
      forceFit.current = false
    } else if (grid.sy !== s.lastSy) {
      // Preserve the user's camera; only follow the model's vertical centre.
      const delta = (grid.sy - s.lastSy) / 2
      s.controls.target.y += delta
      s.camera.position.y += delta
      s.controls.update()
      s.lastSy = grid.sy
    }
  }, [grid, cut, maxJ, ghost, deltaOnly, delta, fitTick])

  useEffect(() => {
    const s = sceneRef.current
    if (!s) return
    switchProjection(s, projection)
  }, [projection])

  useEffect(() => {
    const s = sceneRef.current
    if (s?.gizmo) updateGizmoLabels(s.gizmo, lang)
  }, [lang])

  const resetView = () => {
    forceFit.current = true
    setFitTick((v) => v + 1)
  }

  return (
    <div className="view3d">
      <div className="view3d-host" ref={hostRef}>
        <ViewSwitch view={view} onView={onView} />
      </div>
      <div className="gizmo" ref={gizmoHostRef} title={t(lang, 'gizmoHint')} />

      {grid.tooBig && (
        <div className="overlay-msg">
          <strong>{t(lang, 'tooBig')}</strong>
        </div>
      )}

      {!grid.tooBig && grid.surfaceCount > 400_000 && (
        <div className="overlay-msg">
          <strong>{t(lang, 'tooHeavy')}</strong>
        </div>
      )}

      {contextLost && (
        <div className="overlay-msg">
          <strong>{t(lang, 'webglError')}</strong>
        </div>
      )}

      {!grid.tooBig && grid.surfaceCount === 0 && (
        <div className="overlay-msg">
          <span>{t(lang, 'emptyShape')}</span>
        </div>
      )}

      {grid.surfaceCount > 260_000 && (
        <div className="perf-pill">{t(lang, 'perfWarning')}</div>
      )}

      <button className="ghost-btn reset3d" onClick={resetView} type="button">
        {t(lang, 'resetView')}
      </button>

      {deltaOnly && cutActive && delta.addedCount === 0 && delta.removedCount === 0 && (
        <div className="no-changes">{t(lang, 'noChanges')}</div>
      )}

      <div className="view3d-bar">
        <div className="foot-legend vd-legend">
          <span className={deltaOnly ? 'is-muted' : ''}>
            <i
              className="sw"
              style={{ background: cut === 'shape' ? '#bf5738' : '#c8bca6' }}
            />
            {t(lang, cut === 'shape' ? 'redLegend' : 'keepLegend')}
          </span>
          <span className={cutActive && !deltaOnly ? '' : 'is-muted'}>
            <i
              className="sw"
              style={{ background: cut === 'shape' ? '#ff9458' : '#f0b03a' }}
            />
            {t(lang, 'currentLayer')}
          </span>
          <span className={cutActive ? '' : 'is-muted'}>
            <i
              className="sw"
              style={{ background: cut === 'shape' ? '#ffc08a' : '#ffd166' }}
            />
            {t(lang, 'addedCells')}
          </span>
          <span className={cutActive && ghost && !deltaOnly && maxJ > 0 ? '' : 'is-muted'}>
            <i className="sw" style={{ background: '#8fb6c8' }} />
            {t(lang, 'ghostLayer')}
          </span>
          <span className={cutActive && deltaOnly ? '' : 'is-muted'}>
            <i className="sw" style={{ background: '#e08a72' }} />
            {t(lang, 'removedCells')}
          </span>
          <span>
            <i className="sw sw-line" />
            {t(lang, 'blockGridLegend')}
          </span>
        </div>

        <div className="layer-block">
          <div className="layer-readout">
            <span className="layer-name">
              {t(lang, 'layer')} {maxJ + 1} / {grid.ny}
            </span>
            <span className="layer-detail">
              Y {maxJ * grid.n}–{maxJ * grid.n + grid.n - 1} · {t(lang, 'block')}{' '}
              {Math.floor((maxJ * grid.n) / 16)}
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
            </span>
          </div>
          <div className="layer-control">
            <button
              type="button"
              className="step-btn"
              onClick={() => onLayerTop(Math.max(0, maxJ - 1))}
              disabled={maxJ <= 0}
              aria-label={`${t(lang, 'layer')} −`}
            >
              −
            </button>
            <button
              type="button"
              className="step-btn"
              onClick={() => onLayerTop(Math.min(grid.ny - 1, maxJ + 1))}
              disabled={maxJ >= grid.ny - 1}
              aria-label={`${t(lang, 'layer')} +`}
            >
              +
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, grid.ny - 1)}
              step={1}
              value={maxJ}
              onChange={(e) => onLayerTop(Number(e.target.value))}
              aria-label={t(lang, 'layer')}
            />
          </div>
          <div className="layer-toggles">
            <button
              type="button"
              className={`toggle-chip${ghost ? ' on' : ''}`}
              onClick={() => onGhost(!ghost)}
              aria-pressed={ghost}
            >
              {t(lang, 'ghostLayer')}
            </button>
            <button
              type="button"
              className={`toggle-chip${deltaOnly ? ' on' : ''}`}
              onClick={() => onDeltaOnly(!deltaOnly)}
              aria-pressed={deltaOnly}
            >
              {t(lang, 'deltaOnly')}
            </button>
          </div>
        </div>

        <div className="seg proj-toggle" role="group" aria-label={t(lang, 'view')}>
          <button
            type="button"
            className={projection === 'persp' ? 'active' : ''}
            onClick={() => onProjection('persp')}
          >
            {t(lang, 'persp')}
          </button>
          <button
            type="button"
            className={projection === 'ortho' ? 'active' : ''}
            onClick={() => onProjection('ortho')}
          >
            {t(lang, 'ortho')}
          </button>
        </div>
      </div>
    </div>
  )
}
