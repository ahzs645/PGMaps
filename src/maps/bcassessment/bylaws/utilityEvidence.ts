import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import { reader } from '@/lib/geo/albersOverlay'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { queryCityLines, type Extent } from './cityLayers'

const openData = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services'
export const UTILITY_SOURCES = {
  water: {
    label: 'City water service laterals',
    url: `${openData}/OpenData_WaterInfrastructure/FeatureServer/20`,
    where: "lifecyclestatus = 8 AND subtypetext IN ('Residential Service', 'Commercial Service', 'Industrial Service')",
  },
  sanitary: {
    label: 'City sanitary service laterals',
    url: `${openData}/OpenData_SanitaryInfrastructure/FeatureServer/18`,
    where: "LifeCycleStatus = 'ACT' AND SubType IN (1, 3, 5)",
  },
}

export interface UtilityEvidence {
  footprint: 'city' | 'assessment'
  water: number | null
  sanitary: number | null
}

type Lateral = GeoJSON.LineString | GeoJSON.MultiLineString

export function countLateralCandidates(footprint: Geometry, laterals: Lateral[]): number {
  // An endpoint must reach the interior past a one-metre inset. Through-lines, private lines
  // entirely inside the lot and lines ending at the lot edge do not establish this evidence.
  const interior = BufferOp.bufferOp(footprint, -1)
  if (interior.isEmpty()) return 0
  const point = ([x, y]: GeoJSON.Position) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) {
      throw new Error('The City service returned a lateral endpoint outside WGS 84.')
    }
    return reader.read({ type: 'Point', coordinates: lngLatToAlbers(x, y) })
  }
  return laterals.filter((geometry) => {
    const paths = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
    return paths.some((path) => {
      if (path.length < 2) throw new Error('The City service returned an incomplete lateral.')
      const start = point(path[0])
      const end = point(path[path.length - 1])
      return (
        (RelateOp.contains(interior, start) && !RelateOp.intersects(footprint, end)) ||
        (RelateOp.contains(interior, end) && !RelateOp.intersects(footprint, start))
      )
    })
  }).length
}

export async function checkUtilityEvidence(
  footprint: Geometry,
  extent: Extent,
  basis: UtilityEvidence['footprint'],
  signal: AbortSignal,
): Promise<UtilityEvidence> {
  const inspect = async ({ url, where }: { url: string; where: string }) => {
    const features = await queryCityLines(url, where, signal, extent)
    return countLateralCandidates(
      footprint,
      features.map(({ geometry }) => geometry),
    )
  }
  const [water, sanitary] = await Promise.all([
    inspect(UTILITY_SOURCES.water).catch(() => null),
    inspect(UTILITY_SOURCES.sanitary).catch(() => null),
  ])
  return { footprint: basis, water, sanitary }
}
