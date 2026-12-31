import type { XY } from '../city/sceneData'
import { clamp, VIEW_LIMITS } from '../city/cityModel'
import { corridorLink } from '../shell/views'

const pack = (at: XY) => at.map((n) => Number(n.toFixed(2))).join(',')
export const cityToDiagram = (at: XY, radius: number, day: string, minute: number) =>
  `${corridorLink('diagram')}&centre=${pack(at)}&radius=${radius}&day=${day}&minute=${minute}`

/** A direct handoff, deliberately excluding permits, scenario state and live readings. */
export function readCentre(params: URLSearchParams): XY | null {
  const parts = params.get('centre')?.split(',')
  if (parts?.length !== 2 || !parts.every((v) => /^-?\d+(\.\d+)?$/.test(v) && Math.abs(Number(v)) <= 4000)) return null
  return [Number(parts[0]), Number(parts[1])]
}

export function diagramToCity(at: XY, radius: number, minute: number) {
  const span = Math.round(clamp(radius, VIEW_LIMITS.minRadius, VIEW_LIMITS.maxRadius))
  return `${corridorLink('city')}&mode=surface&camera=${pack(at)},0,48,${span * 2}&r=${span}&light=${minute}`
}
