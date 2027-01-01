import { buildingHeightM, sightlineSection, type SightlineSpan } from '@pgmaps/geo-toolkit/planning'
import type { Corridor, Study, StudyBuilding } from '../types'
import { MAX_SIZE_M } from '../validation'

type Interval = Pick<SightlineSpan, 'fromM' | 'toM'>
type Status = 'outside' | 'blocked' | 'empty' | 'unknown' | 'none'
type Crossing = Interval & {
  id: string
  name: string
  heightM: number | null
  estimated: boolean
  unknown: 'wall' | 'missing-height' | 'roof-contact' | null
  blocked: Interval | null
}
const EPS = 1e-7

/** Distances along the straight, level-ground section. The eye and target
 * heights can differ, so an obstruction can start or end inside a building. */
export function sightlineProfile(study: Study, points: Corridor, eyeM: number, targetM: number) {
  if (!Number.isFinite(eyeM) || !Number.isFinite(targetM) || eyeM <= 0 || targetM < 0)
    throw RangeError('Choose a positive eye height and a non-negative target height.')
  const line = sightlineSection(...points)
  const { lengthM, headingDeg } = line
  if (lengthM < 1 - EPS || lengthM > MAX_SIZE_M + EPS)
    throw RangeError('Choose sightline endpoints between 1 m and 20 km apart.')
  const site = line.spans(study.site).filter((part) => !part.boundary)
  const inSiteM = site.reduce((sum, { fromM, toM }) => sum + toM - fromM, 0)
  const partial = lengthM - inSiteM > EPS
  const slope = (targetM - eyeM) / lengthM

  function crossing(building: StudyBuilding, span: SightlineSpan, fromM: number, toM: number): Crossing {
    const { id, name } = building
    const heightM = buildingHeightM(building, study.floorHeightM)
    const estimated = heightM !== null && building.heightM === null
    const hit: Crossing = { id, name, heightM, estimated, fromM, toM, blocked: null, unknown: null }
    if (heightM === null) return { ...hit, unknown: 'missing-height' }
    const low = eyeM + slope * (slope < 0 ? toM : fromM)
    if (heightM < low - EPS) return hit
    if (span.boundary) return { ...hit, unknown: 'wall' }
    if (Math.abs(heightM - low) <= EPS) return { ...hit, unknown: 'roof-contact' }
    const atRoof = slope === 0 ? 0 : (heightM - eyeM) / slope
    return {
      ...hit,
      blocked: {
        fromM: slope < 0 ? Math.max(atRoof, fromM) : fromM,
        toM: slope > 0 ? Math.min(atRoof, toM) : toM,
      },
    }
  }

  function evaluate(inventory: StudyBuilding[]) {
    const hits: Crossing[] = []
    if (site.length) {
      for (const building of inventory) {
        let first = 0
        for (const span of line.spans(building.geometry)) {
          while (first < site.length && site[first].toM <= span.fromM) first++
          for (let i = first; i < site.length && site[i].fromM < span.toM; i++) {
            const fromM = Math.max(span.fromM, site[i].fromM)
            const toM = Math.min(span.toM, site[i].toM)
            if (toM - fromM <= EPS) continue
            // Even a small polygon can split many overlapping records at all its holes.
            if (hits.length >= 4_000) throw RangeError('Choose a shorter line across fewer footprints.')
            hits.push(crossing(building, span, fromM, toM))
          }
        }
      }
    }
    hits.sort((a, b) => a.fromM - b.fromM)
    let firstBlocker: Crossing | undefined
    for (const hit of hits) {
      if (hit.blocked && (!firstBlocker?.blocked || hit.blocked.fromM < firstBlocker.blocked.fromM)) firstBlocker = hit
    }
    const count = (items: Crossing[]) => new Set(items.map((item) => item.id)).size
    const unresolved = count(hits.filter((hit) => hit.unknown))
    const estimated = count(hits.filter((hit) => hit.estimated))
    let status: Status = 'none'
    if (!site.length) status = 'outside'
    else if (firstBlocker) status = 'blocked'
    else if (!inventory.length) status = 'empty'
    else if (partial || unresolved) status = 'unknown'
    return { status, hits, firstBlocker, crossed: count(hits), estimated, unresolved } as const
  }

  const existing = evaluate(study.baseline)
  return {
    points,
    lengthM,
    headingDeg,
    pointAt: line.pointAt,
    site,
    inSiteM,
    partial,
    eyeM,
    targetM,
    floorHeightM: study.floorHeightM,
    existing,
    proposed: study.baseline === study.proposed ? existing : evaluate(study.proposed),
  }
}

export type Profile = ReturnType<typeof sightlineProfile>
export type Exposure = Profile['existing']

export function exposureLabel(result: Exposure) {
  switch (result.status) {
    case 'outside':
      return 'No interior site crossing'
    case 'empty':
      return 'No footprint data'
    case 'unknown':
      return 'Unresolved'
    case 'none':
      return 'No mapped blocker'
    case 'blocked':
      return result.firstBlocker?.estimated ? 'Estimated blockage' : 'Mapped blockage'
  }
}
