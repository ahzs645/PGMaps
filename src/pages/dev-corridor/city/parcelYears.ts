import { int, list, strictObject } from '@/lib/jsonGuards'
import type { CityData } from './sceneData'

/** BC Assessment is a separate source from the City outlines. Never
 * attach a year across mismatched editions or by position in a list. */
export function withParcelYears(data: CityData, raw: unknown): CityData {
  const sheet = strictObject(raw, 'Parcel years', ['asOf', 'outlines', 'pairs'])
  const edition = Number(data.asOf.slice(0, 4))
  if (sheet.asOf !== data.asOf || sheet.outlines !== data.buildings.length || !Number.isInteger(edition))
    throw new Error('The parcel years and building outlines are from different editions.')
  const rows = list(sheet.pairs, 'Year matches', data.buildings.length)
  if (!rows.length) return data
  const years = new Map<number, number>()
  for (const row of rows) {
    const [key, value] = list(row, 'Year and outline', 2, 2)
    const id = int(key, 'Outline', 1, Number.MAX_SAFE_INTEGER)
    if (years.has(id)) throw new Error('Duplicate building year.')
    years.set(id, int(value, 'Year', 1800, edition))
  }
  const buildings = data.buildings.map((building) => {
    const year = years.get(building.id)
    if (year === undefined) return building
    if (building.area < 50) throw new Error('Ineligible parcel match.')
    years.delete(building.id)
    return { ...building, year }
  })
  if (years.size) throw new Error('Missing building for parcel year.')
  return { ...data, buildings }
}

export function optionalParcelYears(data: CityData, file: unknown): CityData {
  if (!file) return data
  try {
    return withParcelYears(data, file)
  } catch {
    return data
  }
}
