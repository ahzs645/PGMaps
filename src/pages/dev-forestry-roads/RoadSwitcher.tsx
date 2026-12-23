import { RoadSelect } from './Controls'
import { ROAD_TOUR_ANCHORS } from './tours/roadTour'
import { Columns3 } from 'lucide-react'
import { distinctRoadColors } from './roadColors'
import { shortRoadNames } from './roadNames'
import { planningCost } from './foundRoadSearch'
import { alternativeCostLabel } from './alternativeCosts'
import type { Alignment, RoadAnalysis } from './types'

const money = (value: number) =>
  value >= 1_000_000 ? `$${(value / 1_000_000).toFixed(2)}M` : `$${Math.round(value / 1000)}k`

/**
 * Stays on screen whichever tab or view is open, so every chart and table can be flipped between roads.
 * It belongs in the header line: a row of its own takes enough height to fold the charts' legends and bands.
 */
export function RoadSwitcher({
  alignments,
  analyses,
  activeId,
  disabled,
  onSelect,
  onCompare,
  className = '',
}: {
  alignments: Alignment[]
  analyses: Map<string, RoadAnalysis>
  activeId: string
  disabled?: boolean
  onSelect: (id: string) => void
  onCompare?: () => void
  className?: string
}) {
  if (alignments.length < 2) return null
  const names = shortRoadNames(alignments.map((road) => road.name))
  const colors = distinctRoadColors(alignments)
  const options = alignments.map((road, i) => {
    const result = analyses.get(road.id)
    // A mapped road already exists: label it as such rather than with a build cost it does not have.
    const cost = road.mappedRoad
      ? 'mapped'
      : result && !alternativeCostLabel(result)
        ? money(planningCost(road, result.estimatedCost).total)
        : null
    // A native option is text only, so the road's colour is shown beside the select instead.
    return { value: road.id, title: road.name, label: cost ? `${names[i]} · ${cost}` : names[i] }
  })
  return (
    <nav
      aria-label="Switch road"
      className={`flex min-w-0 items-center gap-1 ${className}`}
      data-testid="road-switcher"
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: colors.get(activeId) }} aria-hidden />
      <RoadSelect
        className="h-7 min-w-0 flex-1 touch:h-9 md:max-w-80"
        value={activeId}
        onValueChange={onSelect}
        options={options}
        disabled={disabled}
        ariaLabel="Viewing road"
        tutorialId={ROAD_TOUR_ANCHORS.road}
      />
      {onCompare && (
        <button
          type="button"
          onClick={onCompare}
          data-tutorial-id={ROAD_TOUR_ANCHORS.compareOpen}
          title="Compare all roads"
          aria-label="Compare all"
          className="flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground touch:h-9"
        >
          <Columns3 aria-hidden="true" className="size-3.5" />
          {/* On the desktop header line the select needs the room; the title and label carry the name. */}
          <span className="md:hidden">Compare all</span>
        </button>
      )}
    </nav>
  )
}
