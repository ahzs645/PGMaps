import { strFromU8 } from 'fflate'
import { readSavedSquares, SAVED_SQUARES_FILE } from '../../osm/saved'
import { keepSquares } from '../../osm/web/keptSquares'
import { readPackageFiles } from '../files'
import type { KeptPackage } from './tripOptionsStore'

/** Puts the map data of a package where every map of the site looks for it. A package without any is fine too. */
export async function keepMapData({ bytes, root }: KeptPackage): Promise<void> {
  const file = readPackageFiles(bytes, root, [SAVED_SQUARES_FILE]).get(SAVED_SQUARES_FILE)
  const saved = file && readSavedSquares(JSON.parse(strFromU8(file)))
  if (saved) await keepSquares(saved.squares)
}
