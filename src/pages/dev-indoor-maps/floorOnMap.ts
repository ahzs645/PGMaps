/**
 * A floor as coloured areas for a map from above: its rooms, halls, walls and doors by longitude and latitude, from the
 * same plan that is printed. The lines and corners to draw against are in `floorShapes.ts`. No DOM.
 */
import { nestRings } from '@/lib/geo/nestRings'
import type { PlanFloor } from './floorPlan'

type Ring = readonly (readonly [number, number])[]
type Position = [lng: number, lat: number]

export type FloorPart = 'room' | 'hall' | 'stairs' | 'wall' | 'door'
export interface FloorOnMap {
  /** Drawn in their order. */
  areas: GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { part: FloorPart }>
  names: GeoJSON.FeatureCollection<GeoJSON.Point, { name: string }>
}

/** `at` gives the longitude and latitude of a place of the floor's own drawing. */
export function floorOnMap(
  { rooms, walkways, stairs, walls, doors, labels }: PlanFloor,
  at: (x: number, z: number) => Position,
): FloorOnMap {
  const part = (name: FloorPart, areas: readonly (readonly Ring[])[]) => {
    const coordinates = areas.flatMap((rings) =>
      nestRings(rings).map((polygon) =>
        polygon.map((ring) => [...ring, ring[0]].map(([x, z]): GeoJSON.Position => at(x, z))),
      ),
    )
    return coordinates.length
      ? [
          {
            type: 'Feature' as const,
            properties: { part: name },
            geometry: { type: 'MultiPolygon' as const, coordinates },
          },
        ]
      : []
  }
  return {
    areas: {
      type: 'FeatureCollection',
      features: [
        ...part(
          'room',
          rooms.map(({ rings }) => rings),
        ),
        ...part('hall', walkways),
        ...part('stairs', stairs),
        ...part('wall', walls),
        ...part('door', doors),
      ],
    },
    names: {
      type: 'FeatureCollection',
      features: labels.flatMap(({ lines, at: [x, z] }) =>
        lines.length
          ? [
              {
                type: 'Feature' as const,
                properties: { name: lines.join('\n') },
                geometry: { type: 'Point' as const, coordinates: at(x, z) },
              },
            ]
          : [],
      ),
    },
  }
}
