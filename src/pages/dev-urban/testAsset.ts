import { readFile } from 'node:fs/promises'
import { corridorFile } from '../dev-corridor/testing/corridorFile'

/** Use the pinned snapshots in tests even when the deployed app fetches them from a separate host. */
export function readStudioAsset(url: string) {
  const { pathname } = new URL(url, 'https://localhost/')
  if (pathname.endsWith('/buildings.generated.city.jsonl')) {
    return readFile('src/pages/dev-lidar/buildings.generated.city.jsonl')
  }
  const snapshot = pathname.match(/\/data\/(citypg|transit)\/(.+)$/)
  if (snapshot) return readFile(`vendor/bcdatamapper/datascrapers/${snapshot[1]}/output/${snapshot[2]}`)
  const corridor = pathname.match(/\/data\/corridor\/(.+)$/)
  if (corridor) return readFile(corridorFile(corridor[1]))
  return readFile(`public${pathname}`)
}

export async function fetchStudioAsset(url: string) {
  return new Response(await readStudioAsset(url))
}
