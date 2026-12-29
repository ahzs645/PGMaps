import { Scene } from 'three'
import { zipBlob } from '@/lib/download'
import { models, scaleText } from './catalogue'
import type { Plate } from './model'

export const formats = {
  glb: { description: 'Binary glTF', extension: 'glb', mime: 'model/gltf-binary' },
  usdz: { description: 'USDZ for Quick Look', extension: 'usdz', mime: 'model/vnd.usdz+zip' },
}
export type Format = keyof typeof formats
export const filename = (plate: Plate, format: Format) =>
  'pgmaps-' + plate.subject.id + (plate.vertical > 1 ? '-raised' : '') + '.' + format

const lidar = 'https://lidar.gov.bc.ca/pages/download-discovery'
const bc = 'https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc'
const federal = 'https://open.canada.ca/en/open-government-licence-canada'
const city = 'https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data'

/** Describe only the data in the physical model. Viewer overlays, selections and the
 * current page address stay out of both the GLB extras and the portable credit file. */
export function modelCredits({ subject, root }: Plate) {
  const sources: string[] = []
  const licences: string[] = []
  const details: string[] = []
  if (subject.kind === 'mine') {
    const { grid } = subject
    if (grid.survey === null) {
      sources.push('https://datacube.services.geo.ca/stac/api/collections/mrdem-30')
      licences.push(federal)
      details.push('Federal terrain mosaic with mixed survey dates. Small benches may be lost.')
    } else {
      sources.push(lidar)
      licences.push(bc)
      details.push(
        grid.site === 'fording'
          ? 'Southern section only. The 2016 sheet belongs to a 2015–2017 project. The flight date is unconfirmed.'
          : 'LidarBC terrain from ' + grid.survey + '.',
      )
    }
    details.push(
      grid.step + ' m grid · EPSG:' + grid.epsg + ' · ' + grid.missing + ' nodes without elevation.',
      'Source files · ' + grid.tiles.join(', '),
      'Only the base elevation model is included. This crop cannot establish property boundaries, excavation or current activity.',
    )
  } else if (subject.kind === 'city') {
    const services = 'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/'
    sources.push(
      'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_Cadastre/FeatureServer/7',
      services + 'Transportation_Infrastructure/FeatureServer',
      services + 'Parks/FeatureServer/23',
      services + 'Parks/FeatureServer/13',
    )
    licences.push(city)
    details.push(
      'Municipal GIS snapshot assembled ' + subject.data.asOf + '. Individual survey dates vary.',
      'Buildings crossing the crop edge or lacking a recorded height are omitted.',
    )
  } else {
    sources.push(subject.source, lidar)
    licences.push('https://opendatacommons.org/licenses/odbl/1-0/', bc)
    details.push(
      'LidarBC scan · ' + subject.scan,
      'Support labels are local to PGMaps. Voltage, clearance and operating conditions are unverified.',
    )
    if (subject.id === 'span') details.push('The ground section has an illustrative 52 m width and level end pads.')
  }
  return {
    credit:
      subject.kind === 'city'
        ? 'Contains information licensed under the Open Government License – City of Prince George.'
        : String(root.userData.credit),
    sources,
    licences,
    notes: [String(root.userData.scope), ...details, 'For visual review only. Device placement and scale may vary.'],
  }
}

export function creditsText(plate: Plate, format: Format) {
  const { credit, sources, licences, notes } = modelCredits(plate)
  return [
    'PGMaps · ' + models[plate.subject.id].name,
    filename(plate, format),
    'Model units in metres · Horizontal scale ' + scaleText(plate.subject.id) + ' · Height ×' + plate.vertical,
    '',
    credit,
    '',
    'Data sources',
    ...sources,
    '',
    'Licences',
    ...licences,
    '',
    'Model limits',
    ...notes,
    '',
  ].join('\n')
}

/** A clone preserves the viewer's parent, position and the metre transforms of the root. */
export async function exportPlate(plate: Plate, format: Format) {
  const scene = new Scene()
  const root = plate.root.clone()
  scene.add(root)
  scene.updateMatrixWorld(true)
  if (format === 'usdz') {
    const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js')
    const bytes = await new USDZExporter().parseAsync(scene, {
      quickLookCompatible: true,
      includeAnchoringProperties: true,
    })
    return new Blob([bytes], { type: formats.usdz.mime })
  }
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const credits = modelCredits(plate)
  Object.assign(root.userData, credits)
  const result = await new GLTFExporter().parseAsync(scene, { binary: true, copyright: credits.credit })
  if (!(result instanceof ArrayBuffer)) throw new Error('A binary model could not be made.')
  return new Blob([result], { type: formats.glb.mime })
}

/** Three's Quick Look exporter does not serialize application metadata. Keep both
 * model formats intact and put the credit sheet beside the selected file. */
export async function modelPackage(plate: Plate, format: Format) {
  const name = filename(plate, format)
  return zipBlob([
    { name, data: await exportPlate(plate, format) },
    { name: name + '.credits.txt', data: creditsText(plate, format) },
  ])
}
