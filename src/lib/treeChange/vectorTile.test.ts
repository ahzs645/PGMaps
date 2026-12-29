import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { describe, expect, it } from 'vitest'
import { pointTile, type TilePoint } from './vectorTile'

describe('pointTile', () => {
  it('is read back by the map’s own reader', () => {
    const points: TilePoint[] = [
      { x: 0, y: 8191, properties: { id: 14185, fate: 'gone', was: 253 } },
      { x: 4096, y: 12, properties: { id: 200001, fate: 'new', width: 41 } },
    ]
    const { trees } = new VectorTile(new Pbf(pointTile('trees', points, 8192))).layers
    expect([trees.length, trees.extent, trees.version]).toEqual([2, 8192, 2])
    points.forEach(({ x, y, properties }, i) => {
      const feature = trees.feature(i)
      expect(feature.type).toBe(1)
      expect(feature.properties).toEqual(properties)
      expect(feature.loadGeometry()[0][0]).toMatchObject({ x, y })
    })
  })
})
