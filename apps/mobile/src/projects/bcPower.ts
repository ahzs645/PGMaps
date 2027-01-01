import { parseGalleryLayer } from '@/lib/layerGallery/parse'
import { snapshotColor, snapshotLegend } from '@/lib/layerGallery/snapshot'
import { readIdentify } from '@/lib/layerGallery/wms'
import { powerPlaces } from '@/lib/mapApps/bcPower'
import type { LayerDefinition, SceneLayer } from '@/lib/mapApps/projectScene'
import type { Book, Package } from './book'
import type { PaintedLayer } from './sources'
import powerAbbotsford from '@/lib/layerGallery/sources/power-abbotsford.json'
import powerApplications from '@/lib/layerGallery/sources/power-applications.json'
import powerCables from '@/lib/layerGallery/sources/power-cables.json'
import powerCanvecLines from '@/lib/layerGallery/sources/power-canvec-lines.json'
import powerCanvecSites from '@/lib/layerGallery/sources/power-canvec-sites.json'
import powerCanvecStations from '@/lib/layerGallery/sources/power-canvec-stations.json'
import powerDnvLights from '@/lib/layerGallery/sources/power-dnv-lights.json'
import powerDnvTowers from '@/lib/layerGallery/sources/power-dnv-towers.json'
import powerLines from '@/lib/layerGallery/sources/power-lines.json'
import powerMinor from '@/lib/layerGallery/sources/power-minor.json'
import powerPgLights from '@/lib/layerGallery/sources/power-pg-lights.json'
import powerPgPoles from '@/lib/layerGallery/sources/power-pg-poles.json'
import powerPoles from '@/lib/layerGallery/sources/power-poles.json'
import powerRightsOfWay from '@/lib/layerGallery/sources/power-rights-of-way.json'
import powerTenures from '@/lib/layerGallery/sources/power-tenures.json'
import powerTowers from '@/lib/layerGallery/sources/power-towers.json'
import powerTransmission from '@/lib/layerGallery/sources/power-transmission.json'
import powerWhiteRock from '@/lib/layerGallery/sources/power-white-rock.json'

// Metro needs static imports. Use the same definitions, palette and identify fields as the gallery.
const entries = [
  powerAbbotsford,
  powerApplications,
  powerCables,
  powerCanvecLines,
  powerCanvecSites,
  powerCanvecStations,
  powerDnvLights,
  powerDnvTowers,
  powerLines,
  powerMinor,
  powerPgLights,
  powerPgPoles,
  powerPoles,
  powerRightsOfWay,
  powerTenures,
  powerTowers,
  powerTransmission,
  powerWhiteRock,
].map((raw) => {
  const { layer, problems } = parseGalleryLayer(raw)
  if (!layer || layer.access.kind !== 'snapshot') throw Error(problems.join(' ') || raw.id)
  return { ...layer, access: layer.access }
})

export function powerBook(project: Package, scenes: Book['scenes']): Book {
  const defaults = project.layers.filter((l) => l.checked).map((l) => l.id)
  const layers: LayerDefinition[] = entries.map(({ id, access, opacity }) => ({
    id,
    data: access.path,
    geometry: access.geometry,
    idProperty: access.identify[0].field,
    labelProperty: access.identify[0].field,
    circleRadius: 4,
    fillColor: access.color,
    fillOpacity: opacity,
    lineColor: access.geometry === 'point' ? '#ffffff' : access.color,
    lineWidth: access.geometry === 'line' ? 2.5 : 1,
    lineOpacity: opacity,
  }))
  const { center, zoom } = powerPlaces[0]
  return {
    project,
    scenes,
    layers: entries.map(({ id, label }) => ({ id, label })),
    workspace: { map: { center: [...center], zoom }, options: { cameraFit: 'off' }, layers },
    views: [
      { label: project.title, ids: defaults },
      ...entries.map(({ id, label, preview }) => ({
        label,
        ids: [id],
        camera: preview && { center: preview.at, zoom: preview.zoom },
      })),
    ],
    notice:
      'Compare saved BCDataMapper layers. Tap a feature for source fields. Coverage overlaps and is incomplete. Always request a utility locate before digging.',
  }
}

export function powerPaint(style: SceneLayer, source: GeoJSON.FeatureCollection): PaintedLayer {
  const entry = entries.find((item) => item.access.path === style.layer.data)
  if (!entry) throw Error('Unknown power layer.')
  const { access, credit, label } = entry
  return {
    source,
    credit,
    minZoom: access.minZoom,
    style: access.palette ? { ...style, lineColor: snapshotColor(access) } : style,
    legend: snapshotLegend(access, label).map(({ label, swatch }) => ({
      label,
      color: swatch.kind === 'line' ? swatch.stroke : access.color,
      symbol: access.geometry === 'polygon' ? 'area' : access.geometry,
    })),
  }
}

export function powerDetails(path: string, properties: Record<string, unknown>) {
  const entry = entries.find((item) => item.access.path === path)
  if (!entry) return
  const [{ rows }] = readIdentify({ features: [{ properties }] }, entry.access.identify)
  return {
    title: entry.label,
    detail: rows.map((row) => row.label + ' · ' + row.value).join('\n') || 'No source fields supplied.',
  }
}
