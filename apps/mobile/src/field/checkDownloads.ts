import { verifiedFootprint, type Destination } from '@/lib/fieldNotes/departure'
import { packUpdates } from '@/lib/offlinePacks/jobs'
import { offlineBasemap, type Area } from '../offline/area'
import { folder, readArea } from '../offline/files'
import { inspectPack, readManifest, readSnapshots } from '../offline/packFiles'
import { fromArea, fromPage } from './projectMapFiles'
import { sheetLabel, type FieldSheet } from './sheets'

/** Validate selected downloads in place. Only one street archive needs to be in memory at a time. */
export async function checkDownloads(required: Area[], areas: Area[], activeSheet?: FieldSheet) {
  const problems: string[] = []
  const routes: Destination[] = []
  const coverage: ReturnType<typeof verifiedFootprint>[] = []
  const checked = new Set<string>()
  const summary: string[] = []
  if (activeSheet) {
    const label = sheetLabel(activeSheet)
    try {
      const map = await fromPage(activeSheet)
      if (map.image.length !== activeSheet.bytes) throw Error('The saved image is incomplete.')
      coverage.push(verifiedFootprint(map))
      summary.push(label + ' · on this device only')
    } catch {
      problems.push(label + ' · Import the missing or damaged map again.')
    }
  }
  for (const area of required) {
    const warn = (message: string) => problems.push(area.name + ' · ' + message)
    const sources = area.pack?.sources ?? []
    const background = offlineBasemap(area, areas)
    summary.push(
      [area.name, area.records + ' records', ...sources, ...(background ? ['streets · ' + background.name] : [])].join(
        ' · ',
      ),
    )
    try {
      await readArea(area)
    } catch (error) {
      warn('Check saved data. ' + (error as Error).message)
    }
    if (area.basemapId && area.basemapId !== 'none' && background?.id !== area.basemapId)
      warn('The linked street map is missing.')
    if (background && !checked.has(background.id)) {
      checked.add(background.id)
      try {
        coverage.push(verifiedFootprint(await fromArea(background)))
      } catch (error) {
        problems.push(background.name + ' · ' + (error as Error).message)
      }
    }
    if (!area.pack) continue
    try {
      const dir = folder(area.id)
      const pack = readManifest(dir)
      if (!pack || pack.id !== area.id) throw Error('Missing or mismatched layer manifest.')
      if (pack.selector.kind === 'route' || pack.selector.kind === 'corridor')
        routes.push({ label: area.name, points: pack.selector.line })
      const missing = new Set(inspectPack(dir, pack).broken)
      for (const source of sources) if (!pack.resources.some((r) => r.source === source)) missing.add(source)
      const snapshots = await readSnapshots(dir, pack)
      for (const source of ['weather', 'avalanche'] as const)
        if (sources.includes(source) && !snapshots[source]) missing.add(source)
      if (missing.size) warn('Repair missing or damaged layers · ' + [...missing].join(', '))
      for (const update of packUpdates(pack, new Date()))
        if (update.status === 'changed') warn('Refresh the ' + update.source + ' snapshot.')
    } catch (error) {
      warn('Check saved layers. ' + (error as Error).message)
    }
  }
  return { problems, coverage, summary, routes }
}
