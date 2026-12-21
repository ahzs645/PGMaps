import { readBaseline } from '../block-planning/baselineImport'
import { cohorts, ha, type Basin } from './model'

self.onmessage = async ({ data }: { data: { request: Pick<Basin, 'geometry' | 'name' | 'ref'>; readOn: string } }) => {
  const { request, readOn } = data
  try {
    const size = ha(request.geometry)
    if (!(size > 0) || size > 110000)
      throw Error('Choose a basin larger than zero and up to 110,000 ha for this browser analysis.')
    const { disturbances, counts } = await readBaseline({
      unit: request.geometry,
      fetch,
      earliestYear: 1946,
      sources: ['cutblocks', 'fires'],
      readOn,
    })
    const basin: Basin = {
      ...request,
      ha: size,
      rows: cohorts(disturbances),
      source: `DataBC read ${readOn} · ${counts.cutblocks.kept} cutblocks · ${counts.fires.kept} fire perimeters · ${counts.cutblocks.noYear + counts.fires.noYear} undated records excluded`,
    }
    self.postMessage({ basin })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'History unavailable' })
  }
}
