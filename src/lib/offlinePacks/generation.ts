/**
 * Swapping a pack's files without ever leaving half a map. Every pack file carries its generation
 * in its name (`elevation.g2.pmtiles`); a refresh writes the new generation's files beside the old
 * ones, writes the new manifest to `pack.json.next` and renames it over `pack.json` (the one step
 * that changes what the phone reads), then deletes the files the new manifest no longer names. A
 * crash before the rename leaves the old manifest and its files intact, and `orphanFiles` lists the
 * half-written new ones for removal on the next start.
 *
 * The forecasts a refresh replaced stay beside the new ones, named by `pack.json.previous`, until the
 * next refresh: a new file that turns out damaged is put back from them (`restoreGeneration`).
 *
 * Pure: no DOM, React Native or network access. The caller does the file operations.
 */
import { PACK_MANIFEST, type Pack, type PackResource, type PackSourceId } from './model'

export const NEXT_MANIFEST = PACK_MANIFEST + '.next'
export const PREVIOUS_MANIFEST = PACK_MANIFEST + '.previous'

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

/**
 * What stays readable after replacing `replaced`: the current manifest without its broken files, and
 * without the tile archives being replaced (tens of megabytes; a forecast is a few kilobytes).
 */
export function previousGeneration(
  current: Pack,
  replaced: readonly PackSourceId[],
  broken: readonly PackSourceId[],
): Pack | undefined {
  const resources = current.resources.filter(
    (r) => !broken.includes(r.source) && (r.kind === 'snapshot' || !replaced.includes(r.source)),
  )
  return resources.length ? { ...current, resources } : undefined
}

/**
 * The manifest that puts `sources` back to the files `previous` names, or undefined when it has none
 * of them. `usable` says whether a previous file is still whole.
 */
export function restoreGeneration(
  current: Pack,
  previous: Pack | undefined,
  sources: readonly PackSourceId[],
  usable: (resource: PackResource) => boolean,
): { pack: Pack; restored: PackSourceId[] } | undefined {
  const back = (previous?.resources ?? []).filter(
    (r) =>
      sources.includes(r.source) &&
      !current.resources.some((c) => c.source === r.source && c.file === r.file) &&
      usable(r),
  )
  if (!back.length) return
  return { pack: nextGeneration(current, back).pack, restored: back.map((r) => r.source) }
}

/**
 * Pack files in a folder listing that neither the committed manifest nor the previous one names, and
 * a stray `pack.json.next`.
 */
export function orphanFiles(pack: Pack | undefined, listing: readonly string[], previous?: Pack): string[] {
  const named = new Set([...(pack?.resources ?? []), ...(previous?.resources ?? [])].map((r) => r.file))
  return listing.filter((name) => name === NEXT_MANIFEST || (parseGenerationFile(name) && !named.has(name)))
}
