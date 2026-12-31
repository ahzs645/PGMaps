import { overlapsWith } from '@/lib/geo/albersOverlay'
import type { OfficeLayer } from '@/lib/forestry/officeLayers/model'
import type { OfficeRead } from '@/lib/forestry/officeLayers/web'
import type { Shape } from '../block-planning/plan'
import { measure } from './wording'

const isShape = (g: { type: string } | null | undefined): g is Shape => /^(Multi)?Polygon$/.test(g?.type ?? '')
/**
 * What one office layer puts on the block. A layer that failed, or was cut short with nothing found, never reads
 * as clear. Lines and points have no area, so they are only counted as close by.
 */
export function officeOverlap(
  layer: Pick<OfficeLayer, 'use'>,
  read: OfficeRead | undefined,
  geometry: Shape,
): { state: 'reading' | 'on' | 'clear' | 'unknown'; words: string } {
  if (!read) return { state: 'reading', words: 'reading…' }
  if (read.status === 'failed') return { state: 'unknown', words: `not read. ${read.failed ?? ''}`.trim() }
  const { coveredHa, footprintHa } = overlapsWith(
    geometry,
    read.features.flatMap(({ geometry: g }) => (isShape(g) ? [g] : [])),
  )
  const others = read.features.filter(({ geometry: g }) => g && !isShape(g)).length
  const beside = others
    ? ` ${others} ${others === 1 ? 'line or point is' : 'lines or points are'} on or close to it.`
    : ''
  const part = read.status === 'part' ? ' The server did not send every record, so there may be more.' : ''
  if (coveredHa > 0)
    return {
      state: 'on',
      words:
        `${measure(coveredHa, footprintHa)} of the block is in it.` +
        (layer.use === 'out' ? ' You keep blocks out of it.' : '') +
        beside +
        part,
    }
  if (others || part) return { state: 'unknown', words: ('no area of it is on the block.' + beside + part).trim() }
  return { state: 'clear', words: 'none of it is on the block.' }
}
