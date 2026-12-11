export type ShapeKind = 'arc' | 'oval' | 'dome' | 'sphere'

export default function ShapeIcon({
  kind,
  size = 26,
}: {
  kind: ShapeKind
  size?: number
}) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {kind === 'arc' && (
        <>
          <path d="M4 26 A12 12 0 0 1 28 26" {...common} />
          <path d="M4 26h24" {...common} opacity={0.4} />
        </>
      )}
      {kind === 'oval' && <ellipse cx="16" cy="16" rx="13" ry="9" {...common} />}
      {kind === 'dome' && (
        <>
          <path d="M4 26 A12 12 0 0 1 28 26" {...common} />
          <path d="M4 26h24" {...common} opacity={0.4} />
          <ellipse cx="16" cy="26" rx="12" ry="3.6" {...common} opacity={0.38} />
        </>
      )}
      {kind === 'sphere' && (
        <>
          <circle cx="16" cy="16" r="11.5" {...common} />
          <ellipse cx="16" cy="16" rx="11.5" ry="4" {...common} opacity={0.38} />
        </>
      )}
    </svg>
  )
}
