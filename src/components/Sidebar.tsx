import { useEffect, useState } from 'react'
import type { Grid, Params, ShapeKind } from '../geometry'
import { DETAIL_LEVELS } from '../geometry'
import type { Lang, Key } from '../i18n'
import { t } from '../i18n'
import type { Unit } from '../types'
import ShapeIcon from './ShapeIcon'

const VOX = 16
const SHAPES: ShapeKind[] = ['arc', 'oval', 'dome', 'sphere']

interface Props {
  p: Params
  lang: Lang
  unit: Unit
  grid: Grid
  heightAuto: boolean
  sphereUniform: boolean
  onPatch: (patch: Partial<Params>) => void
  onKind: (kind: ShapeKind) => void
  onDim: (key: 'width' | 'height' | 'depth' | 'sphere', voxels: number) => void
  onUnit: (u: Unit) => void
  onDetail: (n: number) => void
  onSphereUniform: (v: boolean) => void
  onReset: () => void
}

function fmt(v: number): string {
  const r = Math.round(v * 10000) / 10000
  return String(r)
}

function fmtBlocks(voxels: number): string {
  return String(Math.round((voxels / VOX) * 100) / 100)
}

function NumField({
  value,
  onChange,
  min,
  max,
  step,
  suffix,
}: {
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step: number
  suffix: string
}) {
  const [text, setText] = useState(() => fmt(value))
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (!focused) setText(fmt(value))
  }, [value, focused])

  return (
    <span className="field">
      <input
        type="number"
        inputMode="decimal"
        value={text}
        min={min}
        max={max}
        step={step}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          setText(fmt(value))
        }}
        onChange={(e) => {
          const raw = e.target.value
          setText(raw)
          const num = Number(raw.replace(',', '.'))
          if (raw.trim() === '' || !Number.isFinite(num)) return
          if (num < min || num > max) return
          onChange(num)
        }}
      />
      <span className="suffix">{suffix}</span>
    </span>
  )
}

function DimRow({
  label,
  tag,
  voxels,
  unit,
  lang,
  onChange,
}: {
  label: string
  tag?: string
  voxels: number
  unit: Unit
  lang: Lang
  onChange: (voxels: number) => void
}) {
  const disp = unit === 'blocks' ? voxels / VOX : voxels
  const min = unit === 'blocks' ? 1 / VOX : 1
  const max = unit === 'blocks' ? 32 : 512
  const step = unit === 'blocks' ? 0.0625 : 1
  const sub =
    unit === 'blocks'
      ? `${voxels} ${t(lang, 'sizeVoxels')}`
      : `${fmtBlocks(voxels)} ${t(lang, 'sizeBlocks')}`

  return (
    <div className="dim">
      <div className="dim-top">
        <span className="dim-name">
          {label}
          {tag && <em>{tag}</em>}
        </span>
        <NumField
          value={disp}
          min={min}
          max={max}
          step={step}
          suffix={unit === 'blocks' ? t(lang, 'shortBlocks') : t(lang, 'shortVoxels')}
          onChange={(v) => onChange(Math.max(1, Math.round(unit === 'blocks' ? v * VOX : v)))}
        />
      </div>
      <div className="dim-sub">{sub}</div>
    </div>
  )
}

export default function Sidebar({
  p,
  lang,
  unit,
  grid,
  heightAuto,
  sphereUniform,
  onPatch,
  onKind,
  onDim,
  onUnit,
  onDetail,
  onSphereUniform,
  onReset,
}: Props) {
  const is2d = p.kind === 'arc' || p.kind === 'oval'
  const [copied, setCopied] = useState(false)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <aside className="sidebar">
      <section className="section">
        <div className="section-label">{t(lang, 'shape')}</div>
        <div className="shape-grid">
          {SHAPES.map((k) => (
            <button
              key={k}
              type="button"
              className={`shape-card${p.kind === k ? ' active' : ''}`}
              onClick={() => onKind(k)}
              aria-pressed={p.kind === k}
            >
              <span className="card-ic">
                <ShapeIcon kind={k} />
              </span>
              <span className="card-txt">
                <b>{t(lang, k)}</b>
                <small>{t(lang, `${k}Desc` as Key)}</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-label">
          <span>{t(lang, 'dimensions')}</span>
          <span className="unit-toggle seg tiny">
            <button
              type="button"
              className={unit === 'blocks' ? 'active' : ''}
              onClick={() => onUnit('blocks')}
            >
              {t(lang, 'blocks')}
            </button>
            <button
              type="button"
              className={unit === 'voxels' ? 'active' : ''}
              onClick={() => onUnit('voxels')}
            >
              {t(lang, 'voxels')}
            </button>
          </span>
        </div>

        {p.kind === 'arc' && (
          <>
            <DimRow
              label={t(lang, 'width')}
              voxels={p.width}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('width', v)}
            />
            <DimRow
              label={t(lang, 'height')}
              tag={heightAuto ? t(lang, 'auto') : undefined}
              voxels={p.height}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('height', v)}
            />
            <DimRow
              label={t(lang, 'reliefDepth')}
              voxels={p.depth}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('depth', v)}
            />
          </>
        )}

        {p.kind === 'oval' && (
          <>
            <DimRow
              label={t(lang, 'width')}
              voxels={p.width}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('width', v)}
            />
            <DimRow
              label={t(lang, 'height')}
              voxels={p.height}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('height', v)}
            />
            <DimRow
              label={t(lang, 'reliefDepth')}
              voxels={p.depth}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('depth', v)}
            />
          </>
        )}

        {p.kind === 'dome' && (
          <>
            <DimRow
              label={t(lang, 'width')}
              voxels={p.width}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('width', v)}
            />
            <DimRow
              label={t(lang, 'length')}
              voxels={p.depth}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('depth', v)}
            />
            <DimRow
              label={t(lang, 'height')}
              voxels={p.height}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('height', v)}
            />
          </>
        )}

        {p.kind === 'sphere' &&
          (sphereUniform ? (
            <DimRow
              label={t(lang, 'diameter')}
              voxels={p.width}
              unit={unit}
              lang={lang}
              onChange={(v) => onDim('sphere', v)}
            />
          ) : (
            <>
              <DimRow
                label={`${t(lang, 'diameter')} X`}
                voxels={p.width}
                unit={unit}
                lang={lang}
                onChange={(v) => onDim('width', v)}
              />
              <DimRow
                label={`${t(lang, 'diameter')} Y`}
                voxels={p.height}
                unit={unit}
                lang={lang}
                onChange={(v) => onDim('height', v)}
              />
              <DimRow
                label={`${t(lang, 'diameter')} Z`}
                voxels={p.depth}
                unit={unit}
                lang={lang}
                onChange={(v) => onDim('depth', v)}
              />
            </>
          ))}

        {p.kind === 'sphere' && (
          <label className="check">
            <input
              type="checkbox"
              checked={!sphereUniform}
              onChange={(e) => onSphereUniform(!e.target.checked)}
            />
            {t(lang, 'ellipsoid')}
          </label>
        )}
      </section>

      <section className="section">
        <div className="section-label">{t(lang, 'fill')}</div>
        <div className="seg">
          <button
            type="button"
            className={p.fill === 'solid' ? 'active' : ''}
            onClick={() => onPatch({ fill: 'solid' })}
          >
            {t(lang, 'solid')}
          </button>
          <button
            type="button"
            className={p.fill === 'shell' ? 'active' : ''}
            onClick={() => onPatch({ fill: 'shell', thickness: p.detail })}
          >
            {t(lang, is2d ? 'outline' : 'shell')}
          </button>
        </div>
        {p.fill === 'shell' && (
          <div className="thickness-row">
            <span className="dim-name">{t(lang, 'thickness')}</span>
            <NumField
              value={p.thickness}
              min={1}
              max={128}
              step={1}
              suffix={t(lang, 'shortVoxels')}
              onChange={(v) => onPatch({ thickness: Math.max(1, Math.round(v)) })}
            />
          </div>
        )}
        {p.fill === 'shell' && <div className="hint">{t(lang, 'thicknessHint')}</div>}
      </section>

      <section className="section">
        <div className="section-label">{t(lang, 'detail')}</div>
        <div className="chips detail-chips">
          {DETAIL_LEVELS.map((v) => (
            <button
              key={v}
              type="button"
              className={p.detail === v ? 'on' : ''}
              onClick={() => onDetail(v)}
            >
              {v}×{v}
            </button>
          ))}
        </div>
        <div className="hint">{t(lang, 'detailHint')}</div>
      </section>

      <section className="section">
        <div className="info">
          <div className="info-row">
            <span className="k">{t(lang, 'buildSize')}</span>
            <span className="v">
              {grid.sx} × {grid.sy} × {grid.sz}
              <em>{t(lang, 'shortVoxels')}</em>
            </span>
          </div>
          <div className="info-row">
            <span className="k" />
            <span className="v dimv">
              {fmtBlocks(grid.sx)} × {fmtBlocks(grid.sy)} × {fmtBlocks(grid.sz)}
              <em>{t(lang, 'shortBlocks')}</em>
            </span>
          </div>
          <div className="info-row">
            <span className="k">{t(lang, 'cells')}</span>
            <span className="v">
              {grid.nx} × {grid.ny} × {grid.nz}
              <em>N={grid.n}</em>
            </span>
          </div>
        </div>

        <details className="help">
          <summary>{t(lang, 'help')}</summary>
          <p>{t(lang, 'helpText')}</p>
        </details>

        <button type="button" className="link-btn" onClick={copyLink}>
          {copied ? t(lang, 'linkCopied') : t(lang, 'copyLink')}
        </button>

        <button type="button" className="reset-btn" onClick={onReset}>
          {t(lang, 'reset')}
        </button>
      </section>
    </aside>
  )
}
