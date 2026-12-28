import { describe, expect, it } from 'vitest'
import type { LidarBcDemTile } from './lidarBcDem'
import type { LidarBcDemEvidence } from './lidarBcDemEvidence'
import { lidarBcFetchPlan } from './lidarBcFetchPlan'

const tile = (n: number, over: Partial<LidarBcDemTile> = {}): LidarBcDemTile => ({
  productId: 'dem2500',
  grid: '1:2,500',
  maptile: `093g${n}`,
  year: 2024,
  project: 'LidarBC Program',
  spacing: '1 metre',
  filename: `bc_${n}.tif`,
  url: `https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/dem/bc_${n}.tif`,
  estimatedBytes: 6.5e6,
  ...over,
})
const sheet = (n: number, year: number) =>
  tile(n, { productId: 'dem20000', grid: '1:20,000', year, project: 'NDMP Floodplains', estimatedBytes: 574e6 })

describe('lidarBcFetchPlan', () => {
  it('takes the newest 1:2,500 survey over 1:20,000 sheets, one acquisition only', () => {
    const plan = lidarBcFetchPlan([tile(1), tile(2), tile(3, { year: 2018 }), sheet(4, 2025)], null)
    expect(plan?.tiles.map((t) => t.maptile)).toEqual(['093g1', '093g2'])
    expect(plan?.label).toBe('1:2,500 · 2024 · LidarBC Program')
    expect(plan?.estimatedBytes).toBe(13e6)
    expect(plan?.leftOut).toBe(2)
  })

  it('leaves out tiles likely empty here, falling back to sheets', () => {
    const empty = new Map<string, LidarBcDemEvidence>([[tile(1).url, { verdict: 'likely-empty', withPointClouds: 0 }]])
    const plan = lidarBcFetchPlan([tile(1), sheet(4, 2019)], empty)
    expect(plan?.tiles.map((t) => t.maptile)).toEqual(['093g4'])
    expect(plan?.estimatedBytes).toBe(574e6)
  })

  it('has no plan when nothing usable is listed, and caps the tiles', () => {
    expect(lidarBcFetchPlan([], null)).toBeNull()
    const many = Array.from({ length: 15 }, (_, i) => tile(i))
    expect(lidarBcFetchPlan(many, null)?.tiles).toHaveLength(12)
  })
})
