/**
 * Exported contours as files ArcGIS Pro and QGIS open: a GeoPackage, or a zipped shapefile. Lines are
 * in WGS84 longitude and latitude, which both programs draw on a map in any projection.
 */
import { strToU8, zipSync } from 'fflate'
import type { SqlJsStatic } from 'sql.js'
import { TERRAIN_ATTRIBUTION } from '@/lib/forestry/terrain/terrain'
import { writeGeoPackage } from '@/lib/gis/geoPackage'
import { shapeLayerFromGisLayer, type GisLayer, type GisLineFeature } from '@/lib/gis/layers'
import { writeShapefile } from '@/lib/gis/shapefile'
import type { ExportLines, ExportSource } from './groundExport'

/** Every fifth line, as the map draws them heavier. */
const MAJOR = 5

export const SOURCE_NAMES: Record<ExportSource, string> = {
  best: 'LiDAR, with general elevation around it',
  lidar: 'LiDAR',
  general: 'General elevation, about 20 m',
}

export function contourLayer(found: readonly ExportLines[], source: ExportSource): GisLayer {
  const features = found.flatMap(({ elevation, spacing, lidar, lines }) =>
    lines.map(
      (line): GisLineFeature => ({
        attributes: {
          elev_m: elevation,
          major: elevation % (spacing * MAJOR) === 0 ? 1 : 0,
          interval_m: spacing,
          source: lidar ? 'LiDAR' : 'General',
        },
        lines: [Array.from({ length: line.length / 2 }, (_, i) => [line[i * 2], line[i * 2 + 1], elevation])],
      }),
    ),
  )
  return {
    name: 'contours',
    title: 'Contours',
    description: notesOf(source),
    geometry: 'line',
    fields: [
      { name: 'elev_m', type: 'integer', title: 'Elevation (m)' },
      { name: 'major', type: 'integer', title: 'Heavier line (1) or not (0)' },
      { name: 'interval_m', type: 'integer', title: 'Metres between lines' },
      { name: 'source', type: 'text', title: 'Ground it was drawn from' },
    ],
    features,
  }
}

const notesOf = (source: ExportSource) =>
  [
    `Contours from ${SOURCE_NAMES[source]}.`,
    ...(source === 'general'
      ? []
      : ['LiDAR: NRCan HRDEM 1 m (Open Government Licence - Canada), or a file the person added.']),
    ...(source === 'lidar'
      ? []
      : [`General elevation: ${TERRAIN_ATTRIBUTION}. Near Prince George it is out by about 5 m against LiDAR.`]),
    'Not a survey.',
  ].join(' ')

export function contourGeoPackage(layer: GisLayer, SQL: SqlJsStatic): Uint8Array {
  return writeGeoPackage(SQL, [layer]).bytes
}

export function contourShapefile(layer: GisLayer): Uint8Array {
  const files = writeShapefile(shapeLayerFromGisLayer(layer).layer)
  return zipSync({
    ...files,
    'README.txt': strToU8(
      `${layer.description}\r\n\r\nELEV_M: elevation in metres. MAJOR: 1 for every fifth line. INTERVAL_M: metres between lines. SOURCE: the ground each line was drawn from.\r\nCoordinates: WGS84 longitude and latitude.\r\n`,
    ),
  })
}
