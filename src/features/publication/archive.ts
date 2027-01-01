import JSZip from 'jszip'
import { report, type Figure } from './figure'
import { figureTemplate } from './model'
import { dataFile, qgisFiles, qgisProject } from './qgis'

/** The QGZ is standalone. Sidecars are for reuse in a different project or publication. */
export async function publicationBundle(figure: Figure) {
  const { analysis: a, page, svg } = figure
  const files = qgisFiles(a, page, figure)
  const zip = new JSZip()
  zip.file('figure.svg', svg)
  if (figure.study) zip.file('caption.txt', figure.study.attribution + '\n')
  if (figure.relief) zip.file('hillshade.tif', figure.relief.tif)
  zip.file('figure.qgz', await qgisProject(a, page, figure))
  zip.file('figure.qpt', files.qpt)
  zip.file('publication.json', figureTemplate(a.options))
  zip.file('methods.json', JSON.stringify(report(figure), null, 2))
  for (const [layer, { filename, qml }] of files.layers) {
    zip.file(filename, dataFile(a, layer))
    zip.file(filename.replace(/\.[^.]+$/, '.qml'), qml)
  }
  return zip
}

export async function publicationArchive(figure: Figure) {
  const zip = await publicationBundle(figure)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
