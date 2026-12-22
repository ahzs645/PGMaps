/**
 * The road view's light: View options' choice (`EngineEnvironmentChoice`) as the shared `Conditions`, resolved by the
 * one resolver every page uses (`resolveLight`, `src/lib/engines/conditions.ts`). Another renderer is sent the site's
 * sun at the date and time chosen (`engineEnvironment`). PGMaps' own trees take the same sun under *Tree light: Site
 * date and time*, or the page's own fixed light, which stays the default so that saved views keep their picture.
 *
 * Display only: nothing here reaches a run or a figure. DOM-free and network-free.
 */

import {
  compassWord,
  lightAt,
  resolveLight,
  sunInWords,
  type Conditions,
  type PageLight,
  type ResolvedLight,
} from '@/lib/engines/conditions'
import type { EngineEnvironmentChoice } from './externalRenderers'
import { LOWEST_TREE_SUN_DEGREES } from './forest'

/** View options' choice as the shared `Conditions`: a date and time on the site's clock, its weather and its ground. */
export function roadConditions(choice: EngineEnvironmentChoice): Conditions {
  return {
    sun: { kind: 'clock', time: choice.time, date: choice.date, timeZone: choice.timeZone },
    weather: choice.weather,
    cloudCover: choice.cloudCover,
    visibilityKm: choice.visibilityKm,
    ground: choice.ground,
  }
}

/**
 * The fixed direction PGMaps' own drawing has always lit its trees from (`FIXED_TREE_SUN`, `treeLayer.ts`, which draws
 * it and which this must match), as the page's own light. A drawing convention, not a time of day: a sun this far
 * north is never this high in B.C.
 */
export const ROAD_PAGE_LIGHT: PageLight = {
  azimuthDegrees: 53.13,
  elevationDegrees: 53.41,
  sunColour: [1, 1, 1],
  skyColour: [1, 1, 1],
}

type Place = { lng: number; lat: number }

/** The road view's light at a place: the site's sun (`site`), or PGMaps' own fixed light (`fixed`). */
export function roadLight(
  choice: EngineEnvironmentChoice,
  place: Place,
  today: Date,
  light: 'site' | 'fixed' = 'site',
): ResolvedLight {
  const conditions = roadConditions(choice)
  return resolveLight(light === 'fixed' ? { ...conditions, sun: { kind: 'page' } } : conditions, {
    place,
    today,
    page: ROAD_PAGE_LIGHT,
  })
}

/**
 * What View options says of the light, so that a sun which moves with the renderer is no surprise: `engine` under
 * another renderer's date and time, `trees` under *Tree light*.
 */
export function roadLightNotes(
  treeSun: 'fixed' | 'site',
  choice: EngineEnvironmentChoice,
  place: Place,
  today: Date,
): { engine: string; trees: string } {
  const site = roadLight(choice, place, today)
  const said = lightAt(site)
  if (treeSun === 'site')
    return {
      engine: said,
      trees:
        site.elevationDegrees < LOWEST_TREE_SUN_DEGREES
          ? `${said} The trees are lit from ${LOWEST_TREE_SUN_DEGREES}° up.`
          : said,
    }
  const own = `${Math.round(ROAD_PAGE_LIGHT.elevationDegrees)}° up in the ${compassWord(ROAD_PAGE_LIGHT.azimuthDegrees)}`
  return {
    engine: `${said} PGMaps’ own trees keep their fixed light (Trees, Tree light).`,
    trees: `Fixed: ${own}. Other renderers are lit for ${said.slice(0, 5)} at the site: ${sunInWords(site)}.`,
  }
}
