/** Local batch entry point for the exact same import, analysis, layout and QGIS writers as the dialog. */
import { loadPlateMedia } from '../src/features/publication/media'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parseArgs } from 'node:util'
import { readPublicationLayers, readPublicationSettings, writePublication } from './publication-input'
import type { PublicationSource } from '../src/features/publication/model'
import { designsFor } from '../src/features/publication/designs'
import { buildFigure, report } from '../src/features/publication/figure'
import { measures, methodsFor, readOptions, readTemplate } from '../src/features/publication/model'
const usage = `npm run publication:map -- <input.csv|input.geojson|input.kml|workspace.json> --inspect
npm run publication:map -- <input> --out <new directory> [--layer <id>] [--template publication.json|figure.qpt] [--context <input>] [--context-layer <id>] [--relief hillshade.tif] [--detail image.png] [--photo field.jpg] [--image-credit source] [--image-caption caption] [--print] [--settings '{"method":"kde","page":"comparison"}']`

function select(sources: PublicationSource[], id?: string) {
  const layer = id ? sources.find((s) => s.id === id) : sources.length === 1 ? sources[0] : undefined
  if (!layer) throw Error('Select a layer ID from --inspect with --layer or --context-layer.')
  return layer
}

async function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      context: { type: 'string' },
      relief: { type: 'string' },
      detail: { type: 'string', multiple: true },
      photo: { type: 'string', multiple: true },
      'image-credit': { type: 'string' },
      'image-caption': { type: 'string', multiple: true },
      'context-layer': { type: 'string' },
      layer: { type: 'string' },
      template: { type: 'string' },
      settings: { type: 'string' },
      help: { type: 'boolean' },
      print: { type: 'boolean' },
      inspect: { type: 'boolean' },
    },
  })
  if (values.help) return console.log(usage)
  if (positionals.length !== 1 || (!values.inspect && !values.out)) throw Error(usage)
  const sources = await readPublicationLayers(positionals[0], 'source')
  if (values.inspect) {
    return console.log(
      JSON.stringify(
        sources.map((source) => ({
          id: source.id,
          name: source.name,
          geometry: source.geometry,
          count: source.features.length,
          hidden: source.hidden,
          skipped: source.skipped,
          fields: source.attributes.map(({ key, type }) => ({ key, type })),
          measures: measures(source).map((a) => a.key),
          methods: methodsFor(source),
          designs: designsFor(
            source,
            measures(source).map((a) => a.key),
          ),
        })),
        null,
        2,
      ),
    )
  }
  const source = select(sources, values.layer)
  const contextId = values['context-layer']
  const context = values.context
    ? { ...select(await readPublicationLayers(values.context, 'context'), contextId), id: source.id + '-context' }
    : contextId
      ? select(sources, contextId)
      : undefined
  const patch = values.settings ? JSON.parse(values.settings) : {}
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('Supply --settings as a JSON object.')
  const options = values.template
    ? readTemplate(await readPublicationSettings(values.template), source, patch)
    : readOptions(patch, source)
  const relief = values.relief
    ? await (
        await import('../src/features/publication/research/relief')
      ).readRelief(new Uint8Array(await readFile(values.relief)).buffer, basename(values.relief))
    : undefined
  const { detail = [], photo = [] } = values
  if (detail.length > 4 || photo.length > 2) throw Error('Use at most four detail images and two field photos.')
  const filenames = [...detail, ...photo]
  const files = Array<File | null>(6).fill(null)
  const captions = Array<string>(6).fill('')
  for (const [i, path] of filenames.entries()) {
    const k = i < detail.length ? i : 4 + i - detail.length
    files[k] = new File([new Uint8Array(await readFile(path))], basename(path))
    captions[k] = values['image-caption']?.[i] ?? ''
  }
  const media = await loadPlateMedia({ files, captions, credit: values['image-credit'] ?? '' })
  const figure = buildFigure({ source, context, options, relief, media })
  const out = values.out!
  await writePublication(figure, out)
  if (values.print) {
    const { startPrinter } = await import('./publication/print')
    const printer = await startPrinter()
    try {
      await printer.print(figure.svg, out, options.dpi)
    } finally {
      await printer.close()
    }
  }
  console.log(JSON.stringify({ out, ...report(figure) }, null, 2))
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
