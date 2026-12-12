import { readdirSync, readFileSync } from 'node:fs'
import { parsePack, releaseKey } from '../../packages/legal-rules/src/contract'

/** Read the shipped library offline, with no Vite or browser database. */
export function readPacks() {
  const dir = new URL('../../packages/legal-rules/packs/', import.meta.url)
  const packs = readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .map((n) => parsePack(JSON.parse(readFileSync(new URL(n, dir), 'utf8'))))
  if (new Set(packs.map(releaseKey)).size !== packs.length) throw Error('Duplicate pack release.')
  return packs
}
