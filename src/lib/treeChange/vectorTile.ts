import Pbf from 'pbf'

export type TilePoint = { x: number; y: number; properties: Record<string, number | string> }

/** One layer of points as a Mapbox vector tile (specification 2.1), `extent` units to a side. */
export function pointTile(name: string, points: TilePoint[], extent: number): Uint8Array {
  const keys = new Map<string, number>()
  const values = new Map<number | string, number>()
  const place = <T>(held: Map<T, number>, value: T) => {
    if (!held.has(value)) held.set(value, held.size)
    return held.get(value)!
  }
  const zigzag = (value: number) => (value << 1) ^ (value >> 31)
  const features = points.map(({ x, y, properties }) => ({
    tags: Object.entries(properties).flatMap(([key, value]) => [place(keys, key), place(values, value)]),
    // One "move to", then the point.
    geometry: [9, zigzag(x), zigzag(y)],
  }))
  const pbf = new Pbf()
  pbf.writeMessage(
    3,
    (_: null, layer: Pbf) => {
      layer.writeVarintField(15, 2)
      layer.writeStringField(1, name)
      for (const feature of features)
        layer.writeMessage(
          2,
          ({ tags, geometry }: typeof feature, out: Pbf) => {
            out.writePackedVarint(2, tags)
            out.writeVarintField(3, 1)
            out.writePackedVarint(4, geometry)
          },
          feature,
        )
      for (const key of keys.keys()) layer.writeStringField(3, key)
      for (const value of values.keys())
        layer.writeMessage(
          4,
          (one: number | string, out: Pbf) =>
            typeof one === 'string' ? out.writeStringField(1, one) : out.writeSVarintField(6, one),
          value,
        )
      layer.writeVarintField(5, extent)
    },
    null,
  )
  return pbf.finish()
}
