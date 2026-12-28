import { sectionedLegend, type LegendEntry } from '../../lib/mapApps/legend'
import { CELL_SITE_BAND_COLORS, CELL_SITE_OPERATOR_GROUPS } from './cellSites'
import type { RgbColor } from './carrierTiles'
import { CRTC_COVERAGE_COLORS, CRTC_TECHNOLOGIES } from './wirelessCoverage'

export const networkLabels = {
  title: 'Network coverage',
  coverage: 'CRTC coverage',
  vectors: 'CRTC layers',
  carriers: 'Carrier layers',
  sites: 'Cell sites',
}

// The smaller footprint goes first in the key, opposite to the paint order.
export const coverageSwatches = [...CRTC_TECHNOLOGIES].reverse().map((tech) => ({
  label: tech,
  color: CRTC_COVERAGE_COLORS[tech],
  symbol: 'area' as const,
}))
export const siteSwatches = CELL_SITE_OPERATOR_GROUPS.map(({ id, label }, i) => ({
  id,
  label,
  color: CELL_SITE_BAND_COLORS[i],
  symbol: 'point' as const,
}))

export function rgbaCss([r, g, b, a]: RgbColor) {
  return `rgba(${r}, ${g}, ${b}, ${a / 255})`
}

/** Only include layers actually visible in this client. A CRTC or carrier
 * footprint can be available while the independent ISED site read is empty. */
export function networkLegend({
  technologies = [],
  carriers = [],
  vectors = [],
  sites,
}: {
  technologies?: readonly string[]
  carriers?: readonly { label: string; rgba: RgbColor }[]
  vectors?: readonly LegendEntry[]
  sites: ReadonlyMap<string, number>
}) {
  return sectionedLegend(networkLabels.title, [
    {
      title: networkLabels.coverage,
      columns: 2,
      entries: coverageSwatches.filter((s) => technologies.includes(s.label)),
    },
    { title: networkLabels.vectors, entries: vectors },
    {
      title: networkLabels.carriers,
      entries: carriers.map(({ label, rgba }) => ({ label, color: rgbaCss(rgba), symbol: 'area' })),
    },
    {
      title: networkLabels.sites,
      columns: 2,
      entries: siteSwatches.flatMap((swatch) => {
        const count = sites.get(swatch.id)
        return count ? [{ ...swatch, count }] : []
      }),
    },
  ])
}
