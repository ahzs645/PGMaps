import { LIMITS } from './types'
import { DEFAULT_LOCALE } from '@/lib/format'
// The header reader is shared (`src/lib/lidar/lasInspect.ts`); kept here for this page's imports.
export { inspectLas, type LasHeader } from '@/lib/lidar/lasInspect'
import type { LasHeader } from '@/lib/lidar/lasInspect'
/** Too large to load whole: read it chunk by chunk instead (largeLaz.ts). COPC streams and never needs this. */
export const needsChunkedRead = (header: LasHeader, size: number) =>
  !header.copc && (size > LIMITS.plainBytes || header.points > LIMITS.plainPoints)
export function checkLasBudget(header: LasHeader, size: number) {
  if (needsChunkedRead(header, size))
    throw Error(
      header.points.toLocaleString(DEFAULT_LOCALE) +
        ' points: this ordinary LAS/LAZ needs COPC/EPT conversion for browser streaming. Plain files are limited to 2 million points and 64 MiB. The BC sample EPT button streams the original sample safely.',
    )
  if (!header.hasCRS)
    throw Error(
      'LAS/COPC needs an embedded CRS. Assign the correct CRS with PDAL before importing; the GeoJSON/GeoTIFF CRS selector does not alter point clouds.',
    )
}
export function streamingUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw Error('Enter an absolute HTTPS COPC or EPT URL')
  }
  if (url.protocol !== 'https:' || url.username || url.password)
    throw Error('Use an HTTPS URL without embedded credentials')
  const ept = /\/ept\.json$/i.test(url.pathname)
  if (!ept && !/\.copc\.laz$/i.test(url.pathname))
    throw Error('URL streaming accepts ept.json or a .copc.laz file; ordinary remote LAZ needs conversion first')
  return { url: url.href, kind: ept ? ('ept' as const) : ('copc' as const) }
}
/**
 * Keep the GeoLibre styling/profile controls; all loading goes through the guarded workspace.
 * LidarControl appends its panel to the map container (not control.getContainer()), so pass
 * map.getContainer(). Its file section holds the file input, sample list and URL loader.
 */
export function hideNativeLoadSection(root?: ParentNode | null) {
  let hidden = 0
  root?.querySelectorAll<HTMLElement>('.lidar-control-panel .lidar-file-input-wrapper').forEach((wrapper) => {
    const section = wrapper.closest<HTMLElement>('.lidar-control-section') ?? wrapper
    section.hidden = true
    section.style.display = 'none'
    section.querySelectorAll<HTMLInputElement>('input, select, button').forEach((control) => (control.disabled = true))
    hidden++
  })
  return hidden
}
