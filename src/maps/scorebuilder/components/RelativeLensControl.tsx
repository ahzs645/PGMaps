import { GitCompareArrows } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CommuteFocus } from '../lib/commuteLens'
import {
  isCommuteMode,
  RELATIVE_LENS_ACTIVE_COLOR,
  RELATIVE_LENS_MODES,
  type RelativeLensClasses,
  type RelativeLensMode,
} from '../lib/relativeLens'

interface RelativeLensControlProps {
  mode: RelativeLensMode
  onModeChange: (mode: RelativeLensMode) => void
  classes: RelativeLensClasses | null
  /** Whether the regions map to census subdivisions, so the commuting modes apply. */
  commuteAvailable?: boolean
  commuteFocus?: CommuteFocus | null
  commuteStatus?: 'loading' | 'missing' | 'ready'
  activeName: string | null
  pinned: boolean
  isDesktop: boolean
}

/**
 * The map's "compare to" lens switch, its legend and its caption: which region the map is
 * relative to, and whether it follows the pointer or is pinned by the selection.
 */
export function RelativeLensControl({
  mode,
  onModeChange,
  classes,
  commuteAvailable = false,
  commuteFocus = null,
  commuteStatus = 'ready',
  activeName,
  pinned,
  isDesktop,
}: RelativeLensControlProps) {
  const description = RELATIVE_LENS_MODES.find((entry) => entry.value === mode)?.description
  const modes = RELATIVE_LENS_MODES.filter((entry) => commuteAvailable || !entry.commuting)
  const commute = isCommuteMode(mode)
  return (
    <section
      className={cn(
        'absolute z-20 w-[min(17rem,calc(100%-1rem))] rounded-lg border border-border bg-background/95 p-2 text-xs shadow-xl backdrop-blur',
        isDesktop ? 'left-3 top-[3.75rem]' : 'right-2 top-[calc(env(safe-area-inset-top)+7.1rem)]',
      )}
      aria-label="Compare regions"
      data-relative-lens="true"
    >
      <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
        <GitCompareArrows className="h-3.5 w-3.5 text-teal-600 dark:text-teal-300" />
        Compare regions
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-muted/40 p-0.5" role="radiogroup">
        {modes.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={mode === entry.value}
            title={entry.description}
            onClick={() => onModeChange(entry.value)}
            className={cn(
              'rounded px-1.5 py-1 font-medium leading-tight transition-colors',
              mode === entry.value
                ? 'bg-teal-600 text-white shadow-sm'
                : 'text-muted-foreground hover:bg-background hover:text-foreground',
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {mode !== 'off' && (
        <div className="mt-2 space-y-1.5">
          <p className="leading-snug text-muted-foreground">
            {commute && commuteStatus !== 'ready' ? (
              commuteStatus === 'loading' ? (
                'Loading commuting flows…'
              ) : (
                'Commuting flows are not available in this build.'
              )
            ) : commute && activeName && !commuteFocus?.workers ? (
              <>
                No commuting flows recorded for <span className="font-semibold text-foreground">{activeName}</span>.
              </>
            ) : commute && commuteFocus ? (
              <>
                {pinned ? 'Pinned: ' : ''}
                <span className="font-semibold text-foreground">{commuteFocus.name}</span>
                {mode === 'commuteOut' ? ': ' : ' jobs: '}
                {commuteFocus.workers.toLocaleString()}
                {mode === 'commuteOut' ? ' commuters, ' : ' workers, '}
                {Math.round(commuteFocus.ownShare * 100)}%{' '}
                {mode === 'commuteOut' ? 'working there too' : 'living there too'}
                {activeName && activeName !== commuteFocus.name ? ` (from ${activeName})` : ''}
              </>
            ) : activeName ? (
              <>
                {pinned ? 'Pinned: ' : 'Compared with '}
                <span className="font-semibold text-foreground">{activeName}</span>
                {pinned ? ' (clear the selection to follow the pointer)' : ''}
              </>
            ) : (
              'Hover over a region to compare every other region with it.'
            )}
          </p>
          {classes && (
            <ul className="space-y-0.5" aria-label={description}>
              <li className="flex items-center gap-1.5">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: RELATIVE_LENS_ACTIVE_COLOR }} />
                <span>{commute ? 'The hovered region' : 'The compared region'}</span>
              </li>
              {classes.colors.map((color, index) => (
                <li key={color} className="flex items-center gap-1.5">
                  <span className="h-3 w-3 shrink-0 rounded-sm border border-black/10" style={{ background: color }} />
                  <span>{classes.labels[index]}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="leading-snug text-muted-foreground/80">{description}</p>
        </div>
      )}
    </section>
  )
}
