/**
 * New Graph Environment's field-project styles (gq's registry) for the road tool's style library:
 * where the registry is read from, and which of its symbols draw which exported feature, so a
 * crew's QGIS field project, the styled exports and the block sheet show streams and roads alike.
 * The registry is fetched at a pinned commit only when a person asks for it (`fetchGqRegistry`);
 * matching is pure. Provenance and licence: `src/lib/styleExchange/gq/NOTICE-GQ.md`.
 */
import type { ReadResult } from '@/lib/styleExchange/model'
import type { RoadStyleLibrary, SavedStyle, StyleRole } from './styleLibrary'
import { assignRole } from './styleLibrary'

/** gq's commit the reader was checked against; move it only after rerunning `src/lib/styleExchange/gq` tests. */
export const GQ_COMMIT = '2e40b8dc38a30190b5a62db74e35186e5cec0a34'
export const GQ_REGISTRY_URL = `https://raw.githubusercontent.com/NewGraphEnvironment/gq/${GQ_COMMIT}/inst/registry/reg_main.json`
/** The name the library shows as the styles' file. */
export const GQ_REGISTRY_FILE = 'gq reg_main.json'
/** Largest registry read; the pinned one is 55 kB. */
const MAX_REGISTRY_BYTES = 2 * 1024 * 1024

/**
 * Which gq symbol draws each exported feature, by gq layer and legend entry. Only features whose
 * meaning is the same in both: a mapped stream, a forest service road, and a road under a road or
 * special use permit (the plan's existing roads). Constraint areas, blocks, riparian zones, NCD
 * streams, culverts and stations have no gq counterpart and keep PGMaps' symbols.
 */
export const GQ_ROLE_MATCHES: readonly { role: StyleRole; layer: string; rule: string }[] = [
  { role: 'stream', layer: 'streams_all', rule: 'Stream' },
  { role: 'fsr', layer: 'roads_ften', rule: 'Forest Service Road' },
  { role: 'existingRoad', layer: 'roads_ften', rule: 'Road Permit / Special Use Permit' },
]

/** The name an import candidate takes for a rule of a layer, as `importCandidates` names it. */
const candidateName = (layerName: string, ruleLabel: string, ruleCount: number) =>
  ruleCount > 1 ? `${layerName}: ${ruleLabel}` : layerName

/** The candidate names of the symbols `GQ_ROLE_MATCHES` uses, found in a registry read. */
export function gqMatchedNames(read: ReadResult): Map<StyleRole, string> {
  const names = new Map<StyleRole, string>()
  for (const match of GQ_ROLE_MATCHES) {
    const layer = read.layers.find((l) => l.id === match.layer)
    const rule = layer?.rules.find((r) => r.label === match.rule)
    if (layer && rule) names.set(match.role, candidateName(layer.name, rule.label, layer.rules.length))
  }
  return names
}

/**
 * Draws each matched feature with the saved gq style of that name, leaving every other role as it
 * was. `saved` is what was just added, so a style saved earlier under the same name is not taken.
 */
export function assignGqRoles(
  library: RoadStyleLibrary,
  saved: readonly SavedStyle[],
  matched: ReadonlyMap<StyleRole, string>,
): { library: RoadStyleLibrary; roles: StyleRole[] } {
  let next = library
  const roles: StyleRole[] = []
  for (const [role, name] of matched) {
    // `addStyles` numbers a repeated name: "Roads ften: Forest Service Road (2)".
    const style = saved.find((s) => s.name === name || s.name.startsWith(`${name} (`))
    if (!style) continue
    next = assignRole(next, role, style.id)
    roles.push(role)
  }
  return { library: next, roles }
}

/** Fetches the pinned registry's text. Throws with a message a person can act on. */
export async function fetchGqRegistry(fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  let response: Response
  try {
    response = await fetcher(GQ_REGISTRY_URL, { credentials: 'omit' })
  } catch {
    throw Error('GitHub could not be reached for the New Graph styles. Check the connection and try again.')
  }
  if (!response.ok) throw Error(`GitHub answered ${response.status} for the New Graph styles.`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length > MAX_REGISTRY_BYTES) throw Error('The New Graph style registry is larger than expected.')
  return bytes
}
