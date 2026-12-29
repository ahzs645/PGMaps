import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import { placeJobs } from '../../src/lib/cityAccess/jobs'
import type { LonLat } from '../../src/lib/cityAccess/types'
import { findWorkplaces, readFeatures, readJson, type CityConfig } from './inputs'

export type CensusJobs = {
  source: string
  url: string
  commute: { all: number; bus: number; walked: number; cycled: number }
  /** By census tract of work. */
  jobs: Record<string, number>
}
export type Workplaces = { point: LonLat; jobs: number }[]

/** The census tract jobs of the city, shared among its workplaces. `even` ignores how many work at each. */
export function cityJobs(
  config: CityConfig,
  log: (line: string) => void = () => {},
  even = false,
): { census: CensusJobs; places: Workplaces } {
  const census = readJson<CensusJobs>(config.jobs.census)
  const { path, id, outside } = config.jobs.tracts
  const tracts = (readFeatures(path) as Feature<Polygon | MultiPolygon>[]).flatMap((area) => {
    const tract = String(area.properties?.[id])
    return tract in census.jobs && !new RegExp(outside).test(tract) ? [{ area, tract }] : []
  })
  const tractAt = (point: LonLat) => tracts.find(({ area }) => booleanPointInPolygon(point, area))?.tract
  const inCity = <T extends { point: LonLat }>(list: T[]) =>
    list.flatMap((one) => {
      const area = tractAt(one.point)
      return area ? [{ ...one, area }] : []
    })
  const known = inCity(findWorkplaces(config.jobs)).map((one) => (even ? { ...one, workers: 1 } : one))
  const uncounted = inCity(config.jobs.publicEmployers)
  if (uncounted.length < config.jobs.publicEmployers.length) throw new Error('A public employer is outside the city')
  const jobs = Object.fromEntries(tracts.map(({ tract }) => [tract, census.jobs[tract]]))
  const placed = placeJobs(jobs, known, even ? [] : uncounted)
  const places = [
    ...known.map(({ point }, i) => ({ point, jobs: placed.known[i] })),
    ...uncounted.map(({ point }, i) => ({ point, jobs: placed.uncounted[i] ?? 0 })),
  ].filter((place) => place.jobs > 0)
  const total = Object.values(jobs).reduce((sum, count) => sum + count, 0)
  const workers = known.reduce((sum, one) => sum + one.workers, 0)
  log(
    `${total} jobs in ${tracts.length} tracts at ${places.length} workplaces with ${Math.round(workers)} known staff, ` +
      `${Math.round(placed.uncounted.reduce((sum, count) => sum + count, 0))} at public employers, ` +
      `${Math.round(placed.unplaced)} not placed`,
  )
  return { census, places }
}
