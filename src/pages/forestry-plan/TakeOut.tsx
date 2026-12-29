import { useEffect, useMemo, useState } from 'react'
import { usePanelRead } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import type { Shape } from '../block-planning/plan'
import { cutAtom, type Cutting } from './auto/state/web'
import { LEAST_PART_HA, roadTakenOut, SMALL_PART_HA } from './cut'
import { pathOf, viewOf } from './outline'
import { ha, joined } from './wording'

const none: string[] = []
const idle: Cutting = { status: 'idle' }

/** Offers the block without the ground a rule closes to harvest or another company has published, shown before it is used. */
export function TakeOut({
  ids = none,
  shapes,
  geometry,
  hectares,
  road,
  followers,
  busy,
  use,
  close,
}: {
  ids?: string[]
  /** Ground already read, to take out with it. */
  shapes?: Shape[]
  /** Set where a window opens on the preview: it starts at once, and cancelling closes the window. */
  close?: () => void
  geometry: Shape
  hectares: number
  /** The road kept for the block, which comes along with the cut. */
  road?: Parameters<typeof roadTakenOut>[0]
  /** Schedules that take this block from the one shown. */
  followers: string[]
  busy: boolean
  use: (cut: Shape) => void
}) {
  const { state, start, cancel: reset } = usePanelRead(cutAtom, idle)
  const cancel = close ?? reset
  const waiting = Boolean(close) && state.status === 'idle'
  useEffect(() => {
    if (waiting) start({ ids, geometry, shapes })
  }, [waiting, start, ids, geometry, shapes])
  const [smallOut, setSmallOut] = useState(false)
  const read = state.status === 'done' ? state.cut : undefined
  const cut = useMemo(() => (read && smallOut && read.larger ? { ...read, ...read.larger } : read), [read, smallOut])
  const drawn = useMemo(
    () => cut?.geometry && { view: viewOf(geometry, 1.15), whole: pathOf(geometry), left: pathOf(cut.geometry) },
    [cut, geometry],
  )
  const roadM = useMemo(
    () => (road && cut?.geometry ? roadTakenOut(road, geometry, cut.geometry) : 0),
    [road, cut, geometry],
  )
  if (waiting || state.status === 'reading')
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
        <Button size="sm" disabled={busy} onClick={() => start({ ids, geometry, shapes })}>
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
    <section
      aria-label="The block without that ground"
      className={close ? 'space-y-2' : 'mt-3 space-y-2 border-t pt-3'}
    >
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
            {cut.parts === 1 ? 'one piece' : `${cut.parts} pieces of ${joined(cut.sizes.slice(0, cut.parts).map(ha))}`}.
            {cut.smallHa >= 0.05 &&
              ` ${ha(cut.smallHa)} in leftover pieces under ${LEAST_PART_HA} ha and thin strips comes out too.`}
            {roadM >= 1 && ` ${Math.round(roadM)} m of its road runs through the ground taken out, so check the road.`}
            {followers.length > 0 && ` This also changes ${followers.join(', ')}, which follows this schedule.`}
          </>
        ) : (
          'Nothing worth harvesting would be left.'
        )}
        <InfoTip label="About the new boundary">
          <span className="block">{ha(cut.closedHa)} comes out for that ground.</span>
          <span className="mt-1.5 block">
            It is saved as a new version of the block for this schedule and checked again. The boundary you have now is
            kept, and its road comes along.
          </span>
        </InfoTip>
      </p>
      {read?.larger && (
        <CheckboxField
          label={`Leave out pieces under ${SMALL_PART_HA} ha`}
          checked={smallOut}
          onCheckedChange={setSmallOut}
        />
      )}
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
