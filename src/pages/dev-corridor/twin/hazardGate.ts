/**
 * What stands in the way of a mission: the hazards of a place, where they are in the hours the mission is out. Some stop
 * it until somebody with the right to say so clears it by name; the rest are warnings. It knows only the hazards of
 * the replay, so an empty answer is not a clearance.
 */
import { metresBetween, nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { missionMinutes, type MissionPhase } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { riskLevel, valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { inside } from './exposure'
import { clock, formatReading, isDrill, type Point, type Source, type TwinCondition, type TwinSite } from './model'
import { dayRain } from './models'
import { sources } from './sources'
import type { SurveyDraft } from './survey'

/** Canadian Aviation Regulations 601.15: within 5 nautical miles of a forest fire and under 3,000 feet. */
export const FIRE_AIRSPACE = { metres: 5 * 1852, ceiling: 3000 * 0.3048 }
/** The cordon drafted for a gas rupture in `actions.ts`. */
export const CORDON = { metres: 2000, ceiling: 1000 }
/** People and a fire's edge: closer than the first is stopped, closer than the second is warned about. Set by hand. */
export const FIRE_FRONT = { stop: 1500, warn: 5000 }
/** How near a condition's own place people on foot stand on the same ground, metres. Set by hand. */
const REACH: Partial<Record<TwinCondition['kind'], number>> = { slope: 250, erosion: 200, river: 200 }

/** Millimetres in 24 h from which the forecast rain is warned about beside a river. The medium limit for rain. */
export const HEAVY_RAIN = 50

export interface Outing {
  kind: 'drone' | 'crew' | 'satellite'
  /** Hours from the replay's now, and minutes away. */
  start: number
  minutes: number
  /** Where it flies, or where its people stand. */
  points: readonly Point[]
  /** Metres above the ground, for a drone. */
  height?: number
  /** The condition it answers, if any. */
  condition?: string | null
}
export interface Hazard {
  id: string
  /** Whether it stops the mission until somebody clears it. */
  stop: boolean
  title: string
  text: string
  /** Who can clear it. */
  by?: string
  source?: Source
  drill: boolean
}
/** Who let a mission past what stopped it, for which start. */
export interface Clearance {
  who: string
  why: string
  hazards: string[]
  start: number
}

const far = (metres: number) =>
  metres < 950 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(1)} km`

/** The nearest a fire's edge comes to any of the points while the mission is out; null where nothing burns. */
function fireNear(site: TwinSite, { points, start, minutes }: Outing) {
  let best: { metres: number; time: number } | null = null
  for (const time of hoursOut(start, minutes)) {
    const ring = site.fire?.outlineAt(time) ?? []
    if (ring.length < 4) continue
    for (const point of points) {
      const metres = inside(point, ring) ? 0 : nearestOnLine(point, ring).distance
      if (!best || metres < best.metres) best = { metres, time }
    }
  }
  return best
}
const hoursOut = (start: number, minutes: number) => {
  const end = start + minutes / 60
  return [...Array.from({ length: Math.ceil(end - start) }, (_, i) => start + i), end]
}

/** The wettest 24 h that end while an outing is out, by the forecast; null where it is under the limit for heavy rain. */
function wetHour(site: TwinSite, { start, minutes }: Outing) {
  const totals = dayRain(site.stations[0])
  const [time, fallen] = hoursOut(start, minutes)
    .map((hour): [number, number] => [hour, valueAt(totals, hour)])
    .reduce((a, b) => (b[1] > a[1] ? b : a))
  return fallen >= HEAVY_RAIN ? { time, fallen } : null
}

export function hazardsOf(site: TwinSite, outing: Outing): Hazard[] {
  if (outing.kind === 'satellite' || !outing.points.length) return []
  const out: Hazard[] = []
  const own = site.conditions.find(({ id }) => id === outing.condition)
  const practising = !!own && isDrill(own)
  // A made-up hazard stops only the practice it belongs to. It warns a real mission, which it could not harm.
  const add = (hazard: Omit<Hazard, 'drill'>, drill: boolean) =>
    out.push(
      drill && !practising
        ? {
            ...hazard,
            stop: false,
            drill,
            text: `Practice only: this hazard is made up, so it holds nothing back. If it were real: ${hazard.text}`,
          }
        : { ...hazard, drill },
    )
  const drone = outing.kind === 'drone'

  const fire = fireNear(site, outing)
  if (fire) {
    const drill = site.conditions.some((item) => item.kind === 'fire' && isDrill(item))
    const how = drill ? 'in the drill' : fire.time > 0.05 ? 'in the outlook' : 'as satellites last saw it'
    const place = `${fire.metres ? `The fire's edge is ${far(fire.metres)} away` : 'The fire is already there'} at ${clock(site, fire.time)}, ${how}`
    if (drone && fire.metres < FIRE_AIRSPACE.metres && (outing.height ?? 0) < FIRE_AIRSPACE.ceiling)
      add(
        {
          id: 'fire-airspace',
          stop: true,
          title: 'Drones are not allowed near a wildfire',
          text: `${place}. In Canada no drone may fly within 9.3 km (5 nautical miles) of a forest fire below 3,000 feet (914 m): it can ground the water bombers. The only way round it is a request or permission from the fire service in charge.`,
          by: 'the BC Wildfire Service',
          source: sources.fireAirspace,
        },
        drill,
      )
    if (!drone && fire.metres < FIRE_FRONT.warn) {
      const stop = fire.metres < FIRE_FRONT.stop
      const answers = own?.kind === 'fire'
      add(
        {
          id: 'fire-front',
          stop,
          title: stop ? 'People would stand at the fire' : 'A wildfire is near',
          text: `${place}. ${
            !stop
              ? 'Agree a way out that does not pass the fire, and turn back if the wind shifts.'
              : answers
                ? 'Fighting it is the fire service\u2019s work. A line crew goes only to help, at the fire service\u2019s word and with an escort.'
                : `This page keeps crews ${far(FIRE_FRONT.stop)} from the edge. Closer than that they need the fire service\u2019s word and an escort.`
          }`,
          ...(stop && { by: 'the BC Wildfire Service' }),
        },
        drill,
      )
    }
  }

  for (const item of site.conditions) {
    const metres = Math.min(...outing.points.map((point) => metresBetween(point, item.point)))
    if (item.kind === 'rupture') {
      const broken = valueAt(item.series, outing.start + outing.minutes / 60) > 0
      if (!broken || metres > CORDON.metres || (drone && (outing.height ?? 0) >= CORDON.ceiling)) continue
      const near = metres < 50 ? 'at the break itself' : `${far(metres)} from the break`
      add(
        {
          id: 'gas-cordon',
          stop: true,
          title: drone ? 'No aircraft over the gas cordon' : 'Inside the gas cordon',
          text: drone
            ? `It would fly ${near}. The cordon drafted here keeps every aircraft under 1,000 m out of the 2 km round it. When that was lifted is not in this replay, so it is held throughout.`
            : `The work is ${near}. ${
                own?.kind === 'rupture'
                  ? 'Only the gas company\u2019s emergency crew goes in, once the valves on both sides are shut and the police let it through.'
                  : 'Nobody goes inside 2 km without the police letting them through.'
              } The Transportation Safety Board says about 125 people within it were moved out. When the cordon was lifted is not in this replay, so it is held throughout.`,
          by: 'the incident commander, with the gas company\u2019s word that the gas is shut off',
          source: sources.tsbShelley,
        },
        isDrill(item),
      )
      continue
    }
    const reach = REACH[item.kind]
    if (drone || !reach || metres > reach) continue
    const values = hoursOut(outing.start, outing.minutes).map((time) => valueAt(item.series, time))
    const worst = item.rule.direction === 'below' ? Math.min(...values) : Math.max(...values)
    const level = riskLevel(worst, item.rule)
    // Where the flow model has been far off before, the rain forecast speaks for itself.
    const unsure = item.doubt && item.confidence === 1 && !isDrill(item) && wetHour(site, outing)
    const rain =
      unsure &&
      `${unsure.fallen.toFixed(0)} mm of rain is forecast in the 24 h to ${clock(site, unsure.time)}, and ${item.doubt}`
    if (level === 'low' || (item.kind === 'river' && rain && level === 'medium')) {
      if (rain)
        add(
          {
            id: `rain-${item.id}`,
            stop: false,
            title: 'Heavy rain, and little trust in the river outlook',
            text: `${rain}. The outlook has the ${item.readingOf} at ${formatReading(item, worst)} then. Read the level on site before anyone goes near the bank, and leave if it rises.`,
          },
          false,
        )
      continue
    }
    const water = item.kind === 'river'
    const stop = level === 'high' && !water
    const reading = `${formatReading(item, worst)} ${item.kind === 'erosion' ? 'from the ' : ''}${item.readingOf} while they are there (${item.thresholdLabel[0].toLowerCase()}${item.thresholdLabel.slice(1)}${item.kind === 'slope' ? '; below 1 it slides' : ''})`
    add(
      {
        id: `ground-${item.id}`,
        stop,
        title: water
          ? 'The river is high there'
          : item.kind === 'slope'
            ? stop
              ? 'The slope could move under them'
              : 'The slope is losing strength'
            : stop
              ? 'The bank could go under them'
              : 'The bank is being cut away',
        text: `${reading}. ${
          water
            ? 'Stay back from the edge and out of the water, and read the level from high ground.'
            : stop
              ? 'Good weather does not make it safe. Somebody who can judge the ground has to say where they may stand.'
              : item.kind === 'slope'
                ? 'Keep off the ground below the pipe, and leave at the first new crack.'
                : 'Work from the land side, well back from the edge.'
        }${rain && !stop ? ` ${rain}. Read the level on site before anyone goes near the bank.` : ''}`,
        ...(stop && { by: 'the geohazards engineer' }),
      },
      isDrill(item),
    )
  }
  return out.sort((a, b) => Number(b.stop) - Number(a.stop))
}

/** What stops a mission that its clearance does not cover. One given for another hour is not good for this one. */
export function heldBy(hazards: readonly Hazard[], clearance: Clearance | undefined, start: number): Hazard[] {
  const good = clearance && Math.abs(clearance.start - start) <= 1 ? clearance.hazards : []
  return hazards.filter((item) => item.stop && !good.includes(item.id))
}

/** The clearance a person has filled in for what holds a mission; undefined until it has both a name and a reason. */
export const clearedNow = (
  held: readonly Hazard[],
  { who, why }: Pick<Clearance, 'who' | 'why'>,
  start: number,
): Clearance | undefined =>
  held.length && who.trim() && why.trim()
    ? { who: who.trim(), why: why.trim(), hazards: held.map(({ id }) => id), start }
    : undefined

/** Where a planned trip's people work: the end of its way out. */
export const workPoint = (phases: readonly MissionPhase[]): Point | undefined =>
  phases.find(({ path }) => path?.length)?.path!.at(-1) as Point | undefined

/** What the check reads of a mission, planned for `start` unless another is given. */
export function outingOf(
  mission: {
    kind: Outing['kind']
    phases: MissionPhase[]
    condition: string | null
    start: number
    survey?: { draft: SurveyDraft }
  },
  start = mission.start,
): Outing {
  const { kind, phases, condition, survey } = mission
  const stand = workPoint(phases)
  return {
    kind,
    start,
    minutes: missionMinutes(phases),
    points: survey ? [...survey.draft.area, survey.draft.launch] : stand ? [stand] : [],
    height: survey?.draft.height,
    condition,
  }
}

/**
 * The kind of mission to suggest: the first that suits the condition and that nothing stops. A picture from space is
 * never stopped, so it is what is left where neither people nor drones may go.
 */
export function suggestKind(
  condition: Pick<TwinCondition, 'kind'>,
  /** Whether a satellite passes in time to show a fire before it is at the line. */
  passInTime: boolean,
  stopped: (kind: 'drone' | 'crew') => boolean,
): Outing['kind'] {
  if (condition.kind === 'fire' && passInTime) return 'satellite'
  const order = ['digging', 'rupture', 'clearance'].includes(condition.kind)
    ? (['crew', 'drone'] as const)
    : (['drone', 'crew'] as const)
  return order.find((kind) => !stopped(kind)) ?? 'satellite'
}
