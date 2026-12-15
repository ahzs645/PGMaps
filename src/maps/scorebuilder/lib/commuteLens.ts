/**
 * The compare lens's commuting modes: with a region hovered, every region is coloured by the share
 * of the hovered place's commuters who work there ("where residents work") or who live there
 * ("where workers live"). Flows are Statistics Canada's 2021 census subdivision to census
 * subdivision counts (bcdatamapper `datascrapers/census/commuting-flows`), so a dissemination area
 * stands for its CSD: every DA of a CSD shares its colour. The classes are fixed shares, the same
 * wherever the pointer is.
 */
import type { RelativeLensClasses } from './relativeLens'

export const COMMUTING_DATA_PATH = '/data/commuting/bc-csd-commuting-flows-2021.json'

export type CommuteDirection = 'commuteOut' | 'commuteIn'

export interface CommutingData {
  /** CSD UID -> name and type (CY, DM, RDA...). */
  csds: ReadonlyMap<string, { name: string; type: string | null }>
  /** Residence CSD -> work CSD -> workers. */
  out: ReadonlyMap<string, ReadonlyMap<string, number>>
  /** Work CSD -> residence CSD -> workers (BC residents only). */
  in: ReadonlyMap<string, ReadonlyMap<string, number>>
  outTotal: ReadonlyMap<string, number>
  inTotal: ReadonlyMap<string, number>
  /** DAUID -> CSD UID. */
  daCsd: ReadonlyMap<string, string>
}

/** The boundary levels whose regions have a CSD: CSDs themselves, and DAs and blocks through their DA. */
export const COMMUTE_LEVELS = new Set(['csd', 'northSouthCsd', 'da', 'bcDaSimplified', 'db'])

const add = (map: Map<string, Map<string, number>>, from: string, to: string, count: number) => {
  let inner = map.get(from)
  if (!inner) map.set(from, (inner = new Map()))
  inner.set(to, (inner.get(to) ?? 0) + count)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads the synced document; null when it is missing or not the expected shape. */
export function parseCommutingDocument(document: unknown): CommutingData | null {
  if (!isRecord(document) || !Array.isArray(document.flows) || !isRecord(document.csds)) return null
  const csds = new Map<string, { name: string; type: string | null }>()
  for (const [code, value] of Object.entries(document.csds)) {
    if (Array.isArray(value))
      csds.set(code, { name: String(value[0] ?? code), type: value[1] ? String(value[1]) : null })
  }
  const out = new Map<string, Map<string, number>>()
  const into = new Map<string, Map<string, number>>()
  const outTotal = new Map<string, number>()
  const inTotal = new Map<string, number>()
  for (const flow of document.flows) {
    if (!Array.isArray(flow) || flow.length < 3) continue
    const home = String(flow[0])
    const work = String(flow[1])
    const count = Number(flow[2])
    if (!Number.isFinite(count) || count <= 0) continue
    add(out, home, work, count)
    add(into, work, home, count)
    outTotal.set(home, (outTotal.get(home) ?? 0) + count)
    inTotal.set(work, (inTotal.get(work) ?? 0) + count)
  }
  const daCsd = new Map<string, string>()
  if (isRecord(document.daCsd)) for (const [da, csd] of Object.entries(document.daCsd)) daCsd.set(da, String(csd))
  return { csds, out, in: into, outTotal, inTotal, daCsd }
}

/** A region's CSD: its own code at CSD level, its DA's CSD at DA and block level, else null. */
export function regionCsd(region: { level: string; code: string }, data: CommutingData): string | null {
  if (region.level === 'csd' || region.level === 'northSouthCsd') return region.code
  if (region.level === 'da' || region.level === 'bcDaSimplified') return data.daCsd.get(region.code) ?? null
  if (region.level === 'db') return data.daCsd.get(region.code.slice(0, 8)) ?? null
  return null
}

/** Upper bounds of the share classes: none, then under 0.5%, 2%, 10%, 30%, and 30% or more. */
const COMMUTE_BREAKS = [0, 0.005, 0.02, 0.1, 0.3]
const COMMUTE_COLORS = ['#f7f7f7', '#dadaeb', '#bcbddc', '#9e9ac8', '#6a51a3', '#3f007d']

export function commuteLensClasses(direction: CommuteDirection): RelativeLensClasses {
  const of = direction === 'commuteOut' ? 'of its commuters' : 'of its workers'
  return {
    breaks: COMMUTE_BREAKS,
    colors: COMMUTE_COLORS,
    labels: ['None (under 5 people)', `Under 0.5% ${of}`, '0.5-2%', '2-10%', '10-30%', '30% or more'],
  }
}

/** The hovered place's CSD and its commuters in the chosen direction, for the caption. */
export interface CommuteFocus {
  csd: string
  name: string
  workers: number
  /** Share of those commuters who stay in their own CSD. */
  ownShare: number
}

export function commuteFocus(
  direction: CommuteDirection,
  csd: string | null,
  data: CommutingData,
): CommuteFocus | null {
  if (!csd) return null
  const flows = (direction === 'commuteOut' ? data.out : data.in).get(csd)
  const workers = (direction === 'commuteOut' ? data.outTotal : data.inTotal).get(csd) ?? 0
  return {
    csd,
    name: data.csds.get(csd)?.name ?? csd,
    workers,
    ownShare: workers > 0 ? (flows?.get(csd) ?? 0) / workers : 0,
  }
}

/**
 * Every region's class for the commuting share between the active region's CSD and its own, keyed
 * by region id for MapLibre feature state (`relClass`); the active region is -2. Regions without a
 * CSD are left out (they keep the score colour). Empty when the active region has no CSD or no flows.
 */
export function commuteFeatureState(
  direction: CommuteDirection,
  regions: ReadonlyArray<{ id: string; level: string; code: string }>,
  activeId: string | null,
  data: CommutingData,
): Record<string, { relClass: number }> {
  const active = activeId ? regions.find((region) => region.id === activeId) : undefined
  const home = active ? regionCsd(active, data) : null
  if (!active || !home) return {}
  const flows = (direction === 'commuteOut' ? data.out : data.in).get(home)
  const total = (direction === 'commuteOut' ? data.outTotal : data.inTotal).get(home) ?? 0
  if (!flows || total <= 0) return {}
  const state: Record<string, { relClass: number }> = {}
  for (const region of regions) {
    if (region.id === activeId) {
      state[region.id] = { relClass: -2 }
      continue
    }
    const csd = regionCsd(region, data)
    if (!csd) continue
    const share = (flows.get(csd) ?? 0) / total
    let relClass = COMMUTE_BREAKS.length
    for (let index = 0; index < COMMUTE_BREAKS.length; index += 1) {
      if (share <= COMMUTE_BREAKS[index]) {
        relClass = index
        break
      }
    }
    state[region.id] = { relClass }
  }
  return state
}
