import { hashKey } from '../hashKey'
import { RESTAURANT_SOURCE_PATHS } from '../../maps/foodmap/restaurantSources'

// Only source files shipped by this website. The phone hashes the exact text
// it parses, so opening a saved copy never needs to fetch those files again.
export const revisionPath = '/data/offline-revisions.json'
export const revisionSources = Object.values(RESTAURANT_SOURCE_PATHS) as string[]
export function contentRevision(text: string) {
  return text.length.toString(16) + '-' + hashKey(text)
}
