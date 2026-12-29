import { weightedMeans, type AreaMeasureFile, type AreaMeasureLevel } from '@/lib/areaMeasures/areaMeasures'
import { CITY_ACCESS_MEASURES, JOB_LIMITS, LONGEST, VARIANTS } from './areaMeasureSet'
import { jobsReached } from './jobs'
import { EVERYDAY, needOf } from './need'
import type { CityAccess } from './types'

/** A block's code starts with its dissemination area's. */
const areaOfBlock = (block: string) => block.slice(0, 8)

const rounded = (value: number | null, digits: number) => (value === null ? null : Number(value.toFixed(digits)))

/** The city's figures by block and by dissemination area, for the labs. */
export function cityAreaMeasures(city: CityAccess): AreaMeasureFile {
  const { blocks, services, jobs } = city
  const parents = blocks.id.map(areaOfBlock)
  const areas = [...new Set(parents)].sort()
  const db: AreaMeasureLevel = { codes: blocks.id, values: {} }
  const da: AreaMeasureLevel = { codes: areas, values: {} }
  const add = (key: string, values: number[], people: number[], digits: number) => {
    db.values[key] = values.map((value) => rounded(value, digits))
    const counted = weightedMeans(parents, areas, values, people)
    // An area with none of the people a service is for still has a time to it.
    const everyone = weightedMeans(parents, areas, values, blocks.people)
    da.values[key] = counted.map((value, i) => rounded(value ?? everyone[i], digits))
  }
  for (const { end, season, modes } of VARIANTS) {
    for (const id of [EVERYDAY, ...services.map((service) => service.id)]) {
      const { minutes, people } = needOf(city, id, modes, season)
      add(
        `${id}${end}`,
        minutes.map((value) => Math.min(value, LONGEST)),
        people,
        1,
      )
    }
    for (const limit of JOB_LIMITS) {
      const reached = jobsReached(jobs, season, limit, modes)
      add(
        `jobs${limit}${end}`,
        reached.map((count) => count / jobs.total),
        blocks.people,
        4,
      )
    }
  }
  add('busesAnHour', blocks.busesAnHour, blocks.people, 1)
  return {
    schema: 'area-measures-v1',
    set: CITY_ACCESS_MEASURES.id,
    place: city.name,
    release: city.built.release,
    levels: { da, db },
  }
}
