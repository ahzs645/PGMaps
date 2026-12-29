import { useEffect, useMemo } from 'react'
import { CircleCheck, CircleHelp, CircleX, Info } from 'lucide-react'
import * as Option from 'effect/Option'
import { AsyncResult } from 'effect/reactivity'
import { OfficeLayersButton } from '@/components/dev/OfficeLayers'
import { InfoTip } from '@/components/ui/info-tip'
import { featuresBounds } from '@/lib/featureBounds'
import { officeReadAtom, useOfficeLayers, type OfficeRead } from '@/lib/forestry/officeLayers/web'
import type { LayerUse } from '@/lib/forestry/officeLayers/model'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { Shape } from '../block-planning/plan'
import { officeOverlap } from './officeOverlap'

const NONE: Record<string, OfficeRead> = {}
const marks: Record<LayerUse, { Icon: typeof CircleX; colour: string }> = {
  out: { Icon: CircleX, colour: 'text-danger' },
  avoid: { Icon: CircleHelp, colour: 'text-warning' },
  reference: { Icon: Info, colour: 'text-muted-foreground' },
}

/** What the office's own layers put on the block. Read when the rules are opened, from the office's own server. */
export function OfficeOverlaps({ geometry }: { geometry: Shape }) {
  const layers = useOfficeLayers()
  const [run, read] = useOwnedRun(officeReadAtom)
  const reads = Option.getOrElse(AsyncResult.value(run), () => NONE)
  const bounds = useMemo(() => featuresBounds([{ geometry }]), [geometry])
  useEffect(() => {
    if (layers.length && bounds) read({ layers, bounds })
  }, [layers, bounds, read])
  const found = useMemo(
    () => layers.map((layer) => ({ layer, ...officeOverlap(layer, reads[layer.id], geometry) })),
    [layers, reads, geometry],
  )
  return (
    <section aria-label="Your office’s layers" className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1 text-lg font-semibold">
          Your office’s layers
          <InfoTip label="Your office’s layers">
            Your browser reads these from your office’s own server. Only a box round the block is sent, and only there.
            They are not counted in the answer above or in the report.
          </InfoTip>
        </h2>
        <OfficeLayersButton label={layers.length ? 'Change layers' : 'Connect a server'} />
      </div>
      {found.length > 0 && (
        <ul className="mt-2 space-y-1.5 text-sm">
          {found.map(({ layer, state, words }) => {
            const { Icon, colour } =
              state === 'clear' ? { Icon: CircleCheck, colour: 'text-success' } : marks[layer.use]
            return (
              <li key={layer.id} className="flex items-start gap-2">
                <Icon
                  className={
                    'mt-0.5 size-4 shrink-0 ' + (state === 'on' || state === 'clear' ? colour : 'text-muted-foreground')
                  }
                  aria-hidden="true"
                />
                <span>
                  <span className="font-medium">{layer.name}</span> · {words}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
