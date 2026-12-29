import { InfoTip } from '@/components/ui/info-tip'
import { isLayerBorneOut } from '@/lib/drillholes/layers'
import type { MappedUnit } from '@/lib/drillholes/mapped'
import { cn } from '@/lib/utils'
import { layerColor, type Layers } from './useLayers'

const tenth = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const metres = (value: number) => `${tenth.format(value)} m`

/** The layers by colour, each with how far hidden holes were missed by. */
export function LayersNote({
  layers,
  loose,
  faults,
  hole,
  unit,
}: {
  layers: Layers
  /** The colour of loose ground. */
  loose: string
  /** How the beds treat faults. */
  faults: string
  /** The chosen hole's name. */
  hole: string
  /** The rock mapped there, where known. */
  unit: MappedUnit | null
}) {
  const drawn = typeof layers === 'object' ? layers.model : null
  return (
    <section
      aria-label="Layers between holes"
      className="absolute left-1 top-6 flex max-h-[calc(100%_-_4rem)] max-w-[min(15rem,calc(100%_-_3.5rem))] flex-col rounded-sm bg-card/95 px-1.5 py-1 text-2xs tabular-nums text-foreground shadow-sm"
    >
      {!drawn ? (
        <p>{layers === 'working' ? 'Working out the layers…' : 'This browser could not work it out.'}</p>
      ) : !drawn.layers.length ? (
        <p>These logs name no layer that three holes share.</p>
      ) : (
        <>
          <p className="flex items-center justify-between gap-3 font-medium">
            Layer estimate · typical miss
            <InfoTip label="About these layers">
              A picture of what may lie between the holes, from their logs alone. Each hole was hidden in turn, with any
              on the same pad, and its layers worked out from the rest. The figure is the middle miss. A layer drawn
              faint was missed by as much as one average for every hole, or could be checked in fewer than five.
              <span className="mt-2 block">
                Near holes count most, by the square of the distance, out to {drawn.reach.toLocaleString('en-CA')} m.
                Loose ground goes by its thickness and beds of rock by their level. A hole that stopped short sets a
                limit. Names that come again down a hole are rock types, not layers, and are left out. Casing counts as
                loose ground, and drillers often set it a little into rock.
              </span>
              <span className="mt-2 block">{faults}</span>
              {drawn.layers.map(({ name, check }) => (
                <span key={name} className="mt-1 block">
                  {name}: {check.holes} holes, {check.tested} checked
                  {check.tested > 0 && `, ${metres(check.miss)} out against ${metres(check.flatMiss)} for one average`}.
                </span>
              ))}
            </InfoTip>
          </p>
          <ul className="min-h-0 overflow-y-auto">
            {drawn.layers.map(({ name, cover, check }, index) => (
              <li key={name} className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-sm"
                  style={{ background: layerColor(index, cover, loose) }}
                />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <span className={cn(!isLayerBorneOut(check) && 'text-warning')}>
                  {check.tested ? metres(check.miss) : 'not checked'}
                  {!isLayerBorneOut(check) && ' · faint'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {unit && (
        <p className="mt-0.5 text-muted-foreground" title={[unit.rock, unit.age].filter(Boolean).join(', ')}>
          Mapped at {hole}: {unit.name || unit.rock}
        </p>
      )}
    </section>
  )
}
