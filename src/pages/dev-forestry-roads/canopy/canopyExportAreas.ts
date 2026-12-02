/**
 * The areas the canopy height layer can be saved over, from the project: its blocks (harvest areas),
 * the polygons of its map layers (a sheet's image frame is not an area), and each design road's
 * corridor. A drawn area and the plan's view are added by the card. DOM and network free.
 */
import { CHM_EXPORT_ROAD_BUFFER_M, type ChmExportArea } from '@/lib/forestry/canopy/chmExport'
import { isImageFrame } from '../referenceFeatures'
import type { Coordinate, RoadProject } from '../types'

export interface CanopyExportGroup {
  label: string
  areas: ChmExportArea[]
}

export function canopyExportAreas(
  project: Pick<RoadProject, 'context' | 'reference' | 'alignments' | 'designPlaceholderId'>,
  centrelines: (alignmentId: string) => readonly Coordinate[] | undefined = () => undefined,
): CanopyExportGroup[] {
  const blocks: ChmExportArea[] = project.context
    .filter((f) => f.kind === 'harvest' && f.geometry.type === 'Polygon')
    .map((f) => ({
      id: `context:${f.id}`,
      name: f.name || 'Block',
      shape: { type: 'Polygon', coordinates: (f.geometry as GeoJSON.Polygon).coordinates },
    }))
  const polygons: ChmExportArea[] = (project.reference ?? [])
    .filter((f) => f.geometry.type === 'Polygon' && !isImageFrame(f))
    .map((f) => ({
      id: `reference:${f.id}`,
      name: f.name || 'Polygon',
      shape: { type: 'Polygon', coordinates: (f.geometry as GeoJSON.Polygon).coordinates },
    }))
  const roads: ChmExportArea[] = project.alignments
    .filter((a) => a.id !== project.designPlaceholderId)
    .map((a) => {
      const line = centrelines(a.id)
      return {
        id: `road:${a.id}`,
        name: `${a.name || 'Road'} corridor`,
        shape: {
          type: 'Corridor' as const,
          line: line?.length ? line : a.points.map((p) => p.coordinate),
          bufferM: CHM_EXPORT_ROAD_BUFFER_M,
        },
      }
    })
    .filter((area) => area.shape.line.length > 0)
  return [
    { label: 'Blocks', areas: blocks },
    { label: 'Map layer polygons', areas: polygons },
    { label: `Road corridors (${CHM_EXPORT_ROAD_BUFFER_M} m each side)`, areas: roads },
  ].filter((group) => group.areas.length > 0)
}

/** A box as an area: the plan's view or a drawn rectangle, west, south, east, north. */
export function boxArea(id: string, name: string, [w, s, e, n]: readonly number[]): ChmExportArea {
  return {
    id,
    name,
    shape: {
      type: 'Polygon',
      coordinates: [
        [
          [w, s],
          [e, s],
          [e, n],
          [w, n],
          [w, s],
        ],
      ],
    },
  }
}
