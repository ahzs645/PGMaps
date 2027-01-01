import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import type { Figure } from '../src/features/publication/figure'
import { publicationBundle } from '../src/features/publication/archive'
import { readMissionJson } from '../src/pages/dev-mmgis/missionCodec'
import { prepareMissionLayer } from '../src/pages/dev-mmgis/featureIdentity'
import { filterMissionLayer } from '../src/pages/dev-mmgis/model'
import { importWorkspace } from '../src/maps/nechako/data/workspace'
import { portalPublicationSources } from '../src/maps/nechako/data/publication'
import { workspaceSources } from '../src/features/publication/workspace'
import { parseCsvText, parseGeoJsonText, parseKmlText } from '../src/lib/geoFileImport'
import { prepareLayer } from '../src/pages/dev-data/layerData'
import { layerFromUpload } from '../src/pages/dev-data/layerFactory'

/** Read PGMaps settings only. QGIS, via publication-qgis.py, interprets native layout items. */
export async function readPublicationSettings(path: string) {
  const text = await readFile(path, 'utf8')
  if (text.length > 1_000_000) throw Error('Choose a settings file under 1 MB.')
  if (extname(path).toLowerCase() !== '.qpt') return text
  return qptSettings(text)
}

export function qptSettings(text: string) {
  // QGIS rewrites line breaks as numeric XML entities on save.
  if (!/<!DOCTYPE|<!ENTITY/i.test(text) && XMLValidator.validate(text) === true) {
    const doc = new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: false,
      htmlEntities: true,
    }).parse(text)
    const map = doc?.Layout?.customproperties?.Option?.Option
    const entry = [map].flat().find((item) => item?.['@_name'] === 'pgmaps/publication')
    if (entry?.['@_value']) return String(entry['@_value'])
  }
  throw Error('This QPT has no PGMaps settings. Use scripts/publication-qgis.py to apply a native layout.')
}

export async function readPublicationLayers(path: string, id: string) {
  const ext = extname(path)
  const text = await readFile(path, 'utf8')
  if (ext.toLowerCase() === '.json') {
    const json = JSON.parse(text)
    if (json?.schema === 'pgmaps-mission-v1') {
      const mission = readMissionJson(text)
      const filtered = new Map(
        mission.layers.map((l) => [l.id, filterMissionLayer(l, mission.time, prepareMissionLayer(l))]),
      )
      return workspaceSources(mission.layers, (id) => filtered.get(id)!)
    }
    if (json?.schema === 'nechako-workspace-v1') return portalPublicationSources(importWorkspace(json).vectors)
  }
  const parser = new Map([
    ['.csv', parseCsvText],
    ['.geojson', parseGeoJsonText],
    ['.json', parseGeoJsonText],
    ['.kml', parseKmlText],
  ]).get(ext.toLowerCase())
  if (!parser) throw Error('Choose a CSV, GeoJSON or KML file.')
  const imported = { ...parser(text), name: basename(path, ext).replace(/[-_]+/g, ' ') }
  const layer = layerFromUpload(id, basename(path), imported)
  return workspaceSources([layer], () => prepareLayer(layer, imported.collection))
}

export async function writePublication(figure: Figure, out: string) {
  const bundle = await publicationBundle(figure)
  // Exclusive directory creation avoids overwriting an earlier figure or its data.
  await mkdir(out)
  for (const file of Object.values(bundle.files)) {
    await writeFile(join(out, file.name), await file.async('uint8array'), { flag: 'wx' })
  }
  await writeFile(
    join(out, 'publication.zip'),
    await bundle.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    { flag: 'wx' },
  )
}
