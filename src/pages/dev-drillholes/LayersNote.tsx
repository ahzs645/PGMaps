import { InfoTip } from '@/components/ui/info-tip'
import { slopeWords, type Fault } from '@/lib/drillholes/faults'
import { isLayerBorneOut, type LayerCheck } from '@/lib/drillholes/layers'
import type { MappedUnit } from '@/lib/drillholes/mapped'
import { cn } from '@/lib/utils'
import { layerColor, type Layers } from './useLayers'
import type { Strata } from './useStrata'

const tenth = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const metres = (value: number) => `${(value < 20 ? tenth : whole).format(value)} m`
const counted = (count: number, noun: string) => `${whole.format(count)} ${noun}${count === 1 ? '' : 's'}`

const WAITING = {
  deep: 'Open the well file under View settings to draw the deep layers.',
  map: 'Reading the Province’s geological map…',
}
const MOST_FAULTS_TOLD = 6

/** The layers by colour, each with how far hidden holes were missed by. */
export function LayersNote({
  layers,
  strata: { naming, mapped, sums },
  waiting,
  loose,
  faults,
  stepping,
  searching,
  sections,
  hole,
  unit,
}: {
  layers: Layers | null
  strata: Strata
  /** What has to arrive before there is anything to draw. */
  waiting: keyof typeof WAITING | false
  /** The colour of loose ground. */
  loose: string
  faults: readonly Fault[]
  /** Whether beds step at them. */
  stepping: boolean
  /** Still asking the map for faults. */
  searching: boolean
  /** How many cross sections the layers use. */
  sections: number
  /** The chosen hole's name. */
  hole: string
  /** The rock mapped there, where known. */
  unit: MappedUnit | null
}) {
  const drawn = layers !== null && typeof layers === 'object' ? layers.model : null
  const deep = naming === 'deep'
  const noun = deep ? 'well' : 'hole'
  return (
    <section
      aria-label="Layers between holes"
      className="absolute left-1 top-6 flex max-h-[calc(100%_-_4rem)] max-w-[min(15rem,calc(100%_-_3.5rem))] flex-col rounded-sm bg-card/95 px-1.5 py-1 text-2xs tabular-nums text-foreground shadow-sm"
    >
      {waiting ? (
        <p>
          {waiting === 'map' && mapped === 'failed' ? 'The geological map could not be read here.' : WAITING[waiting]}
        </p>
      ) : !drawn ? (
        <p>{layers === 'failed' ? 'This browser could not work it out.' : 'Working out the layers…'}</p>
      ) : !drawn.layers.length ? (
        <p>
          {deep
            ? 'No three deep wells near here share a formation.'
            : 'These logs name no layer that three holes share.'}
        </p>
      ) : (
        <>
          <p className="flex items-center justify-between gap-3 font-medium">
            Layer estimate · typical miss
            <InfoTip label="About these layers">
              A picture of what may lie between the {noun}s, from {deep ? 'formation tops' : 'logs'}
              {sections > 0 && ` and ${counted(sections, 'cross section')}`} alone. Each {noun} was hidden in turn
              {deep ? '' : ', with any on the same pad'}, and its layers worked out from the rest.
              {sections > 0 && ' A cross section was hidden whole.'} The figure is the middle miss. A layer drawn faint
              was missed by as much as one average for every {noun}, or could be checked in fewer than five.
              <span className="mt-2 block">
                Near {noun}s count most, by the square of the distance, out to {whole.format(drawn.reach)} m.{' '}
                {deep
                  ? 'Only wells drilled straight down are used. Folds and faults between them are not known, so in the foothills most layers are drawn faint.'
                  : 'Loose ground goes by its thickness and beds of rock by their level. A hole that stopped short sets a limit. Names that come again down a hole are rock types, not layers, and are left out. Casing counts as loose ground, and drillers often set it a little into rock.'}
              </span>
              {naming === 'formations' && (
                <span className="mt-2 block">
                  Loose ground is matched by what it is made of. Rock is matched to the units on the Province’s
                  geological map: sure where the log names one, likely where the rock fits the unit mapped at the hole,
                  and a guess where only the map or an older unit nearby speaks for it. The log shows each match.
                </span>
              )}
              {!deep && <Faults faults={faults} stepping={stepping} searching={searching} />}
              {drawn.layers.map(({ name, check }) => (
                <span key={name} className="mt-1 block">
                  {name}: {told(check, noun)}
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
                <span className="min-w-0 flex-1 truncate" title={name}>
                  {name}
                </span>
                <span className={cn(!isLayerBorneOut(check) && 'text-warning')}>
                  {check.tested ? metres(check.miss) : 'not checked'}
                  {!isLayerBorneOut(check) && ' · faint'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {sums && !waiting && <Shares sums={sums} />}
      {unit && !waiting && (
        <p className="mt-0.5 text-muted-foreground" title={[unit.rock, unit.age].filter(Boolean).join(', ')}>
          Mapped at {hole}: {unit.name || unit.rock}
        </p>
      )}
      {deep && !waiting && <p className="mt-0.5 text-muted-foreground">Tops: BC Energy Regulator</p>}
    </section>
  )
}

const told = ({ holes, sections, tested, miss, flatMiss }: LayerCheck, noun: string) =>
  [
    [holes > 0 && counted(holes, noun), sections > 0 && counted(sections, 'section')].filter(Boolean).join(' and '),
    `${tested} checked`,
    tested > 0 && `${metres(miss)} out against ${metres(flatMiss)} for one average`,
  ]
    .filter(Boolean)
    .join(', ') + '.'

function Shares({ sums: { high, medium, low, none } }: { sums: NonNullable<Strata['sums']> }) {
  const all = high + medium + low + none
  if (!all) return null
  const share = (part: number) => `${Math.round((part / all) * 100)}%`
  return (
    <p className="mt-0.5">
      Matched: {share(high)} sure, {share(medium)} likely, {share(low)} a guess, {share(none)} not
    </p>
  )
}

function Faults({ faults, stepping, searching }: { faults: readonly Fault[]; stepping: boolean; searching: boolean }) {
  if (!faults.length)
    return (
      <span className="mt-2 block">
        {searching ? 'Looking for mapped faults.' : 'No fault is known here, so no bed steps at one.'}
      </span>
    )
  const sloped = faults.filter(({ slope }) => slope)
  const read = sloped.some(({ slope }) => slope?.how === 'trace')
  return (
    <span className="mt-2 block">
      {stepping
        ? 'Rock beds step at the faults, drawn as dark sheets. Mapped lines can be hundreds of metres out.'
        : 'Beds run smoothly through the known faults.'}{' '}
      {sloped.length} of {counted(faults.length, 'fault line')} {sloped.length === 1 ? 'has' : 'have'} a slope; the rest
      are taken as upright. The Province’s map gives neither names nor slopes.
      {read && ' A slope with ± was worked out from how the mapped line bends over the hills.'}
      {sloped.slice(0, MOST_FAULTS_TOLD).map((fault, index) => (
        <span key={index} className="block">
          {fault.name || fault.kind || 'Fault'}: {slopeWords(fault.slope)}
        </span>
      ))}
    </span>
  )
}
