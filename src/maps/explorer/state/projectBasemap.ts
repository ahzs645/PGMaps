import { Atom } from 'effect/reactivity'
import { Effect, Stream } from 'effect'
import { Fetch, LocalFiles, type LocalFile } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { readWithProgress, readFailure } from '@/lib/state/reads'
import type { MapBounds } from '@/lib/mapApps/places'
import { inspectSheets, checkSize } from '@/lib/fieldNotes/fieldSheets'
import { TIFF_LIMITS } from '@/lib/fieldNotes/elevationGrid'
import { checkProjectMap, type ProjectMap } from '@/lib/fieldNotes/projectMaps'
import { downloadStreets } from '@/lib/fieldNotes/streetDownload'
import type { Detail } from '@/lib/fieldNotes/streetTiles'

export const visibleAreaAtom = Atom.make<MapBounds | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('field:map-bounds'),
)
type Job = { file: LocalFile; page: number; name: string; tiled: boolean } | { bounds: MapBounds; detail: Detail }
export const projectMapAtom = toolRuntime
  .fn((job: Job) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const local = yield* LocalFiles
        if ('file' in job && /\.tiff?$/i.test(job.name)) {
          if (!job.file.size || job.file.size > TIFF_LIMITS.bytes)
            return yield* Effect.fail(Error('Choose a GeoTIFF up to 512 MiB.'))
          const tiff = yield* local.geoTiff(job.file)
          return readWithProgress<string, ProjectMap, Error>(async (signal, progress) => {
            progress('Preparing a registered image…')
            const { renderProjectTiff } = await import('@/components/field-notes/renderProjectTiff')
            return renderProjectTiff(tiff, job.name, signal, (pct) => progress('Preparing GeoTIFF · ' + pct + '%'))
          }, readFailure)
        }
        if ('file' in job) {
          yield* Effect.try({ try: () => checkSize(job.file.size), catch: readFailure })
          const bytes = yield* local.bytes(job.file)
          return readWithProgress<string, ProjectMap, Error>(async (signal, progress) => {
            progress('Checking map registration…')
            const source = new Uint8Array(bytes)
            const { pages } = await inspectSheets(source)
            const sheet = pages.find((p) => p.registration.page === job.page)
            if (!sheet)
              throw Error(
                'Choose a registered page. Available pages · ' + pages.map((p) => p.registration.page).join(', '),
              )
            progress('Rendering the registered map frame…')
            const { renderProjectSheet } = await import('../components/renderProjectSheet')
            const renders = await renderProjectSheet(source, sheet, signal, job.tiled, progress)
            const map: ProjectMap = {
              kind: 'pdf',
              registration: sheet.registration,
              ...renders,
              source,
              name: job.name.slice(0, 180),
            }
            checkProjectMap(map)
            return map
          }, readFailure)
        }
        return readWithProgress<string, ProjectMap, Error>(async (signal, progress) => {
          const { bounds, detail } = job
          const map = await downloadStreets({ bounds, detail, name: 'Streets · zoom ' + detail }, fetch, signal, (p) =>
            progress('Street tiles · ' + p.done + ' of ' + p.total),
          )
          return map
        }, readFailure)
      }),
    ),
  )
  .pipe(Atom.withLabel('field:prepare-map'))
