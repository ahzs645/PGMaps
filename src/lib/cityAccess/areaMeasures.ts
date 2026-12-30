import { blockMeasures, type BlockColumn } from '@/lib/areaMeasures/areaMeasures'
import { CITY_ACCESS_MEASURES, JOB_LIMITS, LONGEST, VARIANTS } from './areaMeasureSet'
import { jobsReached } from './jobs'
import { EVERYDAY, needOf } from './need'
import type { CityAccess } from './types'

/** The city's figures by block and by dissemination area, for the labs. */
export function cityAreaMeasures(city: CityAccess) {
  const { blocks, services, jobs } = city
  const columns: Record<string, BlockColumn> = {}
  for (const { end, season, modes } of VARIANTS) {
    for (const id of [EVERYDAY, ...services.map((service) => service.id)]) {
      const { minutes, people } = needOf(city, id, modes, season)
      columns[`${id}${end}`] = { values: minutes.map((value) => Math.min(value, LONGEST)), people, digits: 1 }
    }
    for (const limit of JOB_LIMITS)
      columns[`jobs${limit}${end}`] = {
        values: jobsReached(jobs, season, limit, modes).map((count) => count / jobs.total),
        digits: 4,
      }
  }
  columns.busesAnHour = { values: blocks.busesAnHour, digits: 1 }
  return blockMeasures(CITY_ACCESS_MEASURES, { place: city.name, release: city.built.release }, blocks, columns)
}
