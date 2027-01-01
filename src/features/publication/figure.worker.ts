import { loadPlateMedia, type PlateUploads } from './media'
import { buildFigure, type FigureRequest } from './figure'

self.onmessage = async ({ data }: MessageEvent<FigureRequest & { reliefFile?: File; uploads?: PlateUploads }>) => {
  try {
    if (data.uploads) data.media = await loadPlateMedia(data.uploads)
    if (data.reliefFile) {
      if (data.reliefFile.size > 64 * 1024 * 1024) throw Error('Use a hillshade up to 64 MB.')
      const { readRelief } = await import('./research/relief')
      data.relief = await readRelief(await data.reliefFile.arrayBuffer(), data.reliefFile.name)
    }
    self.postMessage({ figure: buildFigure(data) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Unable to prepare the map.' })
  }
}
