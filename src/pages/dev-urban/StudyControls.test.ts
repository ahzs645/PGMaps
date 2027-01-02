import { expect, it } from 'vitest'
import { readPoint } from '../dev-corridor/shell/handoff'
import { CIVIC_BOUNDS } from './data'
import { boundsPolygon, createStudy } from './study'
import { siteDiagramLink } from './StudyControls'

it('opens Site diagram on a circle that holds the study boundary', () => {
  const site = boundsPolygon(CIVIC_BOUNDS)
  const study = createStudy({ site, baseline: [], proposed: [], corridor: null, floorHeightM: 3 })
  const url = new URL(siteDiagramLink(study), 'https://localhost')
  expect(url.searchParams.get('view')).toBe('diagram')
  expect(readPoint(url.searchParams)).toEqual([-122.74675, 53.913])
  const radius = Number(url.searchParams.get('radius'))
  // 624 by 556 m, so the corners are 418 m out.
  expect(radius).toBeGreaterThan(410)
  expect(radius).toBeLessThan(425)
})
