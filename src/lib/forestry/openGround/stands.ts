/**
 * What grows on a piece of open ground: its volume, leading species and site index, from the forest
 * inventory's stands counted by grid cell. The volume is the shared inventory estimate
 * (`vriEstimate`), given each stand's open hectares. DOM- and network-free.
 */
import { formatNumber } from '@/lib/format'
import { VRI_AREA_FIELDS, vriEstimate } from '../timberVolume/vriArea'
import { parseVriVolumeProperties, VRI_AVAST_RULES, type VriVolumeAttributes } from '../vriVolume'
import { speciesName } from '../vriSpecies'
import { timberClass } from './classes'
import { cellHa, type Grid } from './grid'

export const STAND_FIELDS: readonly string[] = [...VRI_AREA_FIELDS, 'SITE_INDEX']

export interface Stand {
  timber: number
  attributes: VriVolumeAttributes
  siteIndex: number | null
}
/** Place 0 is ground with no stand mapped, so the first stand is 1. */
export const NO_STAND = 0
/** `timberClass` where the inventory does not say what covers the ground. */
const UNKNOWN = 0

export function standOf(p: Record<string, unknown>): Stand {
  const siteIndex = p.SITE_INDEX
  return {
    timber: timberClass(p),
    attributes: parseVriVolumeProperties(p),
    siteIndex: typeof siteIndex === 'number' && siteIndex > 0 ? siteIndex : null,
  }
}

/** Hectares of each stand in some cells, by its place in the list. */
export function standHa(grid: Grid, cells: Uint8Array, of: Uint32Array): Map<number, number> {
  const count = new Map<number, number>()
  for (let i = 0; i < cells.length; i++) if (cells[i]) count.set(of[i], (count.get(of[i]) ?? 0) + 1)
  return new Map([...count].map(([stand, n]) => [stand, n * cellHa(grid)]))
}

/** Spruce is one name here: the inventory splits its hybrids by code. */
const leading = (code: string) => (/^S(?![SB])/.test(code) ? 'spruce' : (speciesName(code) ?? code))

export interface Growing {
  /** m³, or null where no stand has a value. */
  volume: number | null
  /** Hectares the volume is counted on. */
  volumeHa: number
  /** Hectares the inventory gives no volume for, or does not cover: unknown, never zero. */
  missingHa: number
  /** Hectares of trees younger than the volume counts. */
  youngHa: number
  /** Hectares the inventory does not call treed. */
  bareHa: number
  /** Leading species by hectares, most first. */
  species: { name: string; hectares: number }[]
  /** Metres at 50 years, weighted by hectares, over the stands that have one. */
  siteIndex: number | null
  definition: string
  /** What makes the volume a partial one. */
  partial: string[]
}
export const COUNTED_FROM_YEARS = VRI_AVAST_RULES.minAge
export function growing(stands: readonly Stand[], hectares: ReadonlyMap<number, number>, truncated = false): Growing {
  let areaHa = 0
  let [siteSum, siteHa] = [0, 0]
  const species = new Map<string, number>()
  const parts: { areaHa: number; attributes: VriVolumeAttributes }[] = []
  for (const [place, ha] of hectares) {
    areaHa += ha
    if (place === NO_STAND) continue
    const { attributes, siteIndex, timber } = stands[place - 1]
    // Unreported cover is ground without a figure, the same as ground with no stand.
    if (timber === UNKNOWN) continue
    parts.push({ areaHa: ha, attributes })
    if (siteIndex !== null) {
      siteSum += siteIndex * ha
      siteHa += ha
    }
    if (attributes.treed && attributes.speciesCode) {
      const name = leading(attributes.speciesCode)
      species.set(name, (species.get(name) ?? 0) + ha)
    }
  }
  const { estimate } = vriEstimate(parts, areaHa, VRI_AVAST_RULES, { truncated })
  const left = (starts: string) =>
    estimate.excluded.filter((e) => e.label.startsWith(starts)).reduce((sum, e) => sum + e.ha, 0)
  return {
    volume: estimate.totalM3,
    volumeHa: estimate.supportedHa,
    missingHa: estimate.missingHa,
    youngHa: left('Younger'),
    bareHa: left('Non-treed'),
    species: [...species].map(([name, ha]) => ({ name, hectares: ha })).sort((a, b) => b.hectares - a.hectares),
    siteIndex: siteHa ? siteSum / siteHa : null,
    definition: estimate.definition,
    // Cells count to the nearest one, so the hundredths of a hectare are not meant.
    partial: estimate.partial.map((text) => text.replace(/\d+\.\d+/g, (n) => formatNumber(Math.round(Number(n))))),
  }
}
