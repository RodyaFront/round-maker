import type { View } from '../types'

export default function ViewSwitch({
  view,
  onView,
}: {
  view: View
  onView: (v: View) => void
}) {
  return (
    <div className="seg view-switch" role="group" aria-label="3D / 2D">
      <button
        type="button"
        className={view === '3d' ? 'active' : ''}
        onClick={() => onView('3d')}
        aria-pressed={view === '3d'}
      >
        3D
      </button>
      <button
        type="button"
        className={view === '2d' ? 'active' : ''}
        onClick={() => onView('2d')}
        aria-pressed={view === '2d'}
      >
        2D
      </button>
    </div>
  )
}
