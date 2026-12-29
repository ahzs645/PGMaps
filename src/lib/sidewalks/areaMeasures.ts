import { blockMeasures } from '@/lib/areaMeasures/areaMeasures'
import { nearHome, type HomePoint } from '@/lib/areaMeasures/nearHome'
import { along } from '@/lib/cityAccess/geo'
import type { CityAccess, LonLat } from '@/lib/cityAccess/types'
import { SIDEWALK_MEASURES } from './areaMeasureSet'
import { TRAVELLERS, verdictOf } from './travellers'
import type { SidewalkCity } from './types'

/** Metres between the points a path is counted at. */
const STEP = 10
/** Metres of path or street nearby under which a share says nothing. */
const LEAST = 100
/** Metres walked by the survey nearby under which its finds a kilometre swing on one of them. */
const LEAST_SURVEYED = 500

/** Points along the main streets where people live, every 10 m, and whether a sidewalk runs beside each. */
export type MainStreets = { point: LonLat; sidewalk: boolean }[]

/** Paths, main streets and the 2017 survey near home, by block and dissemination area, for the labs. */
export function sidewalkMeasures(
  city: SidewalkCity,
  /** The line of each piece, in the order of `city.pieces`. */
  lines: LonLat[][],
  streets: MainStreets,
  homes: HomePoint[],
  blocks: CityAccess['blocks'],
) {
  const near = <K extends string>(points: LonLat[], figure: (near: number[]) => Record<K, number | null>) =>
    nearHome(homes, blocks.id.length, points, figure)
  const share = (part: number, all: number) => (all * STEP >= LEAST ? part / all : null)

  const spots = lines.flatMap((line, piece) => along(line, STEP).map((point) => ({ point, piece })))
  const verdicts = TRAVELLERS.map((traveller) =>
    city.pieces.map((piece) => verdictOf(piece, city.walks[piece.walk], traveller).verdict),
  )
  const paths = near(
    spots.map(({ point }) => point),
    (found) =>
      Object.fromEntries([
        ['pathKm', (found.length * STEP) / 1000],
        [
          'surveyedKm',
          (found.filter((i) => city.walks[city.pieces[spots[i].piece].walk].surveyed).length * STEP) / 1000,
        ],
        ...TRAVELLERS.flatMap(({ id }, t) => {
          const seen = found.map((i) => verdicts[t][spots[i].piece]).filter((verdict) => verdict !== 'unknown')
          const barrier = seen.filter((verdict) => verdict === 'barrier').length
          const harder = seen.filter((verdict) => verdict === 'harder').length
          return [
            [`${id}.barrier`, share(barrier, seen.length)],
            [`${id}.hard`, share(barrier + harder, seen.length)],
          ]
        }),
      ]) as Record<string, number | null>,
  )
  const main = near(
    streets.map(({ point }) => point),
    (found) => ({ noSidewalk: share(found.filter((i) => !streets[i].sidewalk).length, found.length) }),
  )
  const noted = city.survey?.found ?? []
  const survey = near(
    noted.map(({ point }) => point),
    (found) => {
      const count = (...kinds: string[]) => found.filter((i) => kinds.includes(noted[i].kind)).length
      return { ramps2017: count('noRamp', 'poorRamp'), blocked2017: count('blocked') }
    },
  )
  const perKm = (counts: (number | null)[]) =>
    counts.map((count, i) => {
      const km = paths.surveyedKm[i]
      return count !== null && km !== null && km * 1000 >= LEAST_SURVEYED ? count / km : null
    })
  return blockMeasures(SIDEWALK_MEASURES, { place: city.name, release: city.release }, blocks, {
    ...Object.fromEntries(
      TRAVELLERS.flatMap(({ id }) => [`${id}.barrier`, `${id}.hard`]).map((key) => [
        key,
        { values: paths[key], digits: 4 },
      ]),
    ),
    noSidewalk: { values: main.noSidewalk, digits: 4 },
    pathKm: { values: paths.pathKm, digits: 2 },
    ramps2017: { values: perKm(survey.ramps2017), digits: 2 },
    blocked2017: { values: perKm(survey.blocked2017), digits: 2 },
  })
}
