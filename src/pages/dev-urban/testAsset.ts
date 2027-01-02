import { readFile } from 'node:fs/promises'

const SCRAPERS = 'vendor/bcdatamapper/datascrapers'
/** Where the pinned scrapers keep what the site serves below `/data`. */
const SNAPSHOTS: [served: string, pinned: string][] = [
  ['citypg/', 'citypg/output/'],
  ['corridor/', 'corridor/output/'],
  ['transit/', 'transit/output/'],
  ['healthyplan-pg/', 'healthyplan-pg/output/'],
  ['boundaries/', 'bc/boundaries/output/'],
  ['heat-shade/', 'citypg/source/heat-shade/'],
]

/**
 * The pinned snapshot behind a `/data` address, on this site or on a data host, or null when no scraper owns it.
 * Unit and browser tests read these, so neither needs the data sync or the network.
 */
export function snapshotPath(url: string) {
  const path = new URL(url, 'https://localhost/').pathname.split('/data/')[1]
  const match = path && SNAPSHOTS.find(([served]) => path.startsWith(served))
  return match ? `${SCRAPERS}/${match[1]}${path.slice(match[0].length)}` : null
}

export function readStudioAsset(url: string) {
  const { pathname } = new URL(url, 'https://localhost/')
  if (pathname.endsWith('/buildings.generated.city.jsonl'))
    return readFile('src/pages/dev-lidar/buildings.generated.city.jsonl')
  return readFile(snapshotPath(url) ?? `public${pathname}`)
}

export async function fetchStudioAsset(url: string) {
  return new Response(await readStudioAsset(url))
}
