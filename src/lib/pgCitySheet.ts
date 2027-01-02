import { withBase } from './dataUrl'
import { fetchJson } from './fetchJson'
import type { CitySheet } from './pgCity'

/**
 * The City's building and zoning sheet for the 8 km square round downtown. Live city, Site diagram
 * and Urban studio read this one file, so a building has one outline and one height in all three.
 */
export const CITY_SHEET = withBase('/data/corridor/city-8km/downtown.json')

let sheet: Promise<CitySheet> | undefined

/** One download for a visit. A failed one is forgotten, so the next call tries again. */
export function citySheet() {
  sheet ??= fetchJson<CitySheet>(CITY_SHEET).catch((reason) => {
    sheet = undefined
    throw reason
  })
  return sheet
}
