import type { ReactNode } from 'react'
import { Info, MapPin, Mountain, TriangleAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'

/**
 * The road view's status, top left, as small chips that open their details, so it takes no more of the view than a
 * button row: the figure (the share of the block's ground in view from the nearest station, `data-ground-visible`),
 * where the eye stands when it is not on the road (and the way back), and the route overview's note. Each chip is a
 * `ToolbarPopover`, so a press elsewhere or Escape closes it as every other panel does.
 */
export function RoadViewStatus({
  preliminary,
  phase,
  exposure,
  exposureName,
  about,
  standing,
  onBackToRoad,
  extra,
}: {
  /** The route overview (terrain only, raised 150 m), before an assessment. */
  preliminary: boolean
  phase: 'before' | 'after'
  /** The nearest station's figure for the block, or null when there is none yet. */
  exposure: { visiblePercent: number; unknownPercent?: number | null } | null
  exposureName: string
  /** What the figure measures and how the view is drawn: the popover's text. */
  about: ReactNode
  /** Standing at a viewpoint off the road: where, and the road it came from. */
  standing: { name: string; previousName: string } | null
  onBackToRoad: () => void
  /** Anything else the page shows here (the roadside demo's cue), under the chips. */
  extra?: ReactNode
}) {
  const phaseText = phase === 'before' ? 'Before harvest' : 'After harvest'
  const incomplete = !!exposure && (exposure.unknownPercent ?? 0) > 0
  const percent = exposure && !incomplete ? `${exposure.visiblePercent.toFixed(0)}%` : null
  const figureLabel = percent
    ? `${phaseText}: ${percent} of ${exposureName} in view`
    : incomplete
      ? `${phaseText}: terrain incomplete here`
      : phaseText
  return (
    <div className="flex max-w-[20rem] flex-col items-start gap-1" role="group" aria-label="Road view status">
      <div className="flex items-center gap-1">
        {preliminary ? (
          <ToolbarPopover
            label="Route overview"
            icon={<Mountain className="size-3.5" aria-hidden="true" />}
            caption={<span className="text-2xs font-medium">Overview · 150 m up</span>}
            width={288}
            buttonClassName="h-7 bg-background/95 shadow-sm touch:h-10"
          >
            <div className="space-y-1.5 p-3 text-xs leading-5">
              <p className="font-medium">Route overview · raised 150 m</p>
              <p className="text-muted-foreground">
                Red is ground seen from driver-height samples along the road; pause for a detailed calculation at the
                stopped position. Terrain only, at true scale: no trees, buildings or cutblock figures. Return to the
                map to add cutblocks and run the assessment.
              </p>
            </div>
          </ToolbarPopover>
        ) : (
          <ToolbarPopover
            label={figureLabel}
            icon={
              incomplete ? (
                <TriangleAlert className="size-3.5 text-warning" aria-hidden="true" />
              ) : (
                <Info className="size-3.5" aria-hidden="true" />
              )
            }
            caption={
              percent ? (
                <span className="text-xs font-semibold tabular-nums" data-ground-visible>
                  {percent}
                </span>
              ) : incomplete ? (
                <span className="text-2xs text-warning">Incomplete</span>
              ) : undefined
            }
            width={304}
            buttonClassName="h-7 bg-background/95 shadow-sm touch:h-10"
          >
            <div className="space-y-1.5 p-3 text-xs leading-5" data-testid="road-view-figure">
              <p className="font-medium">
                {phaseText}
                {percent && (
                  <>
                    {' '}
                    · <span className="tabular-nums">{percent}</span> of {exposureName} in view
                  </>
                )}
                {incomplete && <span className="text-warning"> · terrain incomplete here</span>}
              </p>
              <div className="text-muted-foreground">{about}</div>
            </div>
          </ToolbarPopover>
        )}
        {standing && !preliminary && (
          <ToolbarPopover
            label={`Standing at ${standing.name}`}
            icon={<MapPin className="size-3.5" aria-hidden="true" />}
            width={256}
            buttonClassName="h-7 w-7 bg-background/95 shadow-sm touch:size-10"
          >
            {(close) => (
              <div className="space-y-2 p-3 text-xs">
                <p>
                  Standing at <span className="font-medium">{standing.name}</span>
                </p>
                <Button
                  variant="outline"
                  size="xs"
                  className="touch:h-10"
                  data-autofocus
                  onClick={() => {
                    close()
                    onBackToRoad()
                  }}
                >
                  Back to {standing.previousName || 'the road'}
                </Button>
              </div>
            )}
          </ToolbarPopover>
        )}
      </div>
      {extra}
    </div>
  )
}
