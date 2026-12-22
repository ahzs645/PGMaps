import { useMemo } from 'react'
import { usePanelRead } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import type { Shape } from '../block-planning/plan'
import { cutAtom, type Cutting } from './auto/state/web'
import { LEAST_PART_HA } from './cut'
import { pathOf, viewOf } from './outline'
import { ha } from './wording'

const idle: Cutting = { status: 'idle' }

/** Offers the block without the ground a rule closes to harvest, shown before it is used. */
export function TakeOut({
  ids,
  geometry,
  hectares,
  busy,
  use,
}: {
  ids: string[]
  geometry: Shape
  hectares: number
  busy: boolean
  use: (cut: Shape) => void
}) {
  const { state, start, cancel } = usePanelRead(cutAtom, idle)
  const cut = state.status === 'done' ? state.cut : undefined
  const drawn = useMemo(
    () => cut?.geometry && { view: viewOf(geometry, 1.15), whole: pathOf(geometry), left: pathOf(cut.geometry) },
    [cut, geometry],
  )
  if (state.status === 'reading')
    return (
      <div className="mt-3 flex items-center gap-2">
        <p role="status">Reading where that ground is…</p>
        <Button size="sm" variant="outline" onClick={cancel}>
          Stop
        </Button>
      </div>
    )
  if (!cut)
    return (
      <div className="mt-3">
        <Button size="sm" disabled={busy} onClick={() => start({ ids, geometry })}>
          Take that ground out
        </Button>
        {state.status === 'done' && (
          <p role="alert" className="mt-2 text-destructive">
            {state.failed}
          </p>
        )}
      </div>
    )
  return (
    <section aria-label="The block without that ground" className="mt-3 space-y-2 border-t pt-3">
      {drawn && (
        <svg
          viewBox={drawn.view}
          className="aspect-[2/1] w-full rounded-md border bg-muted/40"
          role="img"
          aria-label="What is left of the block, with the ground taken out in red"
        >
          <path d={drawn.whole} fillRule="evenodd" className="fill-danger/30" />
          <path
            d={drawn.left}
            fillRule="evenodd"
            vectorEffect="non-scaling-stroke"
            strokeWidth="2"
            className="fill-muted stroke-foreground"
          />
        </svg>
      )}
      <p>
        {cut.geometry ? (
          <>
            <strong>{ha(cut.hectares)}</strong> of {ha(hectares)} is left, in{' '}
            {cut.parts === 1 ? 'one piece' : `${cut.parts} pieces`}.
          </>
        ) : (
          'Nothing worth harvesting would be left.'
        )}
        <InfoTip label="About the new boundary">
          <span className="block">
            {ha(cut.closedHa)} of closed ground comes out
            {cut.smallHa >= 0.05 && `, with ${ha(cut.smallHa)} in pieces under ${LEAST_PART_HA} ha`}.
          </span>
          <span className="mt-1.5 block">
            It is saved as a new version of the block for this schedule and checked again. The boundary you have now is
            kept, and its road comes along.
          </span>
        </InfoTip>
      </p>
      <div className="flex flex-wrap gap-2">
        {cut.geometry && (
          <Button size="sm" disabled={busy} onClick={() => use(cut.geometry!)}>
            Use this boundary
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={cancel}>
          {cut.geometry ? 'Cancel' : 'Close'}
        </Button>
      </div>
    </section>
  )
}
