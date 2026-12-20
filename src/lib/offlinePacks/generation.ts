/**
 * Swapping a pack's files without ever leaving half a map. Every pack file carries its generation
 * in its name (`elevation.g2.pmtiles`); a refresh writes the new generation's files beside the old
 * ones, writes the new manifest to `pack.json.next` and renames it over `pack.json` (the one step
 * that changes what the phone reads), then deletes the files the new manifest no longer names. A
 * crash before the rename leaves the old manifest and its files intact, and `orphanFiles` lists the
 * half-written new ones for removal on the next start.
 *
 * Pure: no DOM, React Native or network access. The caller does the file operations.
 */
import { PACK_MANIFEST, type Pack, type PackResource, type PackSourceId } from './model'

export const NEXT_MANIFEST = PACK_MANIFEST + '.next'

const PATTERN = /^([a-z]+)\.g(\d+)\.(pmtiles|json)$/

export function generationFile(source: PackSourceId, generation: number, extension: 'pmtiles' | 'json') {
  if (!Number.isSafeInteger(generation) || generation < 1) throw Error('Invalid pack generation.')
  return `${source}.g${generation}.${extension}`
}

/** A pack file's source and generation, or undefined for any other file in the folder. */
export function parseGenerationFile(name: string): { source: string; generation: number } | undefined {
  const match = PATTERN.exec(name)
  return match ? { source: match[1], generation: Number(match[2]) } : undefined
}

/**
 * The next manifest after replacing some resources: carries the others over unchanged, bumps the
 * generation and returns the files to delete once the manifest has been renamed into place.
 */
export function nextGeneration(current: Pack, replaced: readonly PackResource[]): { pack: Pack; obsolete: string[] } {
  const sources = new Set(replaced.map((r) => r.source))
  const kept = current.resources.filter((r) => !sources.has(r.source))
  const order = (r: PackResource) => current.resources.findIndex((c) => c.source === r.source)
  const resources = [...kept, ...replaced].sort((a, b) => {
    const ia = order(a),
      ib = order(b)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
  const named = new Set(resources.map((r) => r.file))
  return {
    pack: { ...current, generation: current.generation + 1, resources },
    obsolete: current.resources.map((r) => r.file).filter((file) => !named.has(file)),
  }
}

/** Pack files in a folder listing that the committed manifest does not name, and a stray `pack.json.next`. */
export function orphanFiles(pack: Pack | undefined, listing: readonly string[]): string[] {
  const named = new Set(pack?.resources.map((r) => r.file) ?? [])
  return listing.filter((name) => name === NEXT_MANIFEST || (parseGenerationFile(name) && !named.has(name)))
}
