// NIST h5wasm and HDF5, accompanying notices in h5wasm-LICENSE.txt.
// Used by the satellite view and requested Level II comparisons. Its in-memory
// filesystem is private. Each scan is closed and unlinked before the next.
import { Dataset, File, ready } from 'h5wasm'
import { cropGrid, type SatelliteRequest, type SatelliteReply } from './satelliteGrid'
import { readClouds } from './readClouds'

self.onmessage = async ({ data }: MessageEvent<SatelliteRequest>) => {
  const { id } = data
  try {
    const { FS } = await ready
    const path = 'goes-' + id + '.nc'
    FS.writeFile(path, new Uint8Array(data.buffer))
    try {
      const file = new File(path, 'r')
      try {
        if (
          data.target &&
          (file.attrs.platform_ID?.value !== data.site.replace('GOES-', 'G') ||
            file.attrs.dataset_name?.value !== data.sourceUrl.split('/').pop())
        )
          throw new Error('NOAA returned a different GOES scan.')
        const grid = cropGrid(data, readClouds(file, Dataset))
        self.postMessage({ id, grid } satisfies SatelliteReply, { transfer: [grid.heights.buffer] })
      } finally {
        file.close()
      }
    } finally {
      FS.unlink(path)
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unable to decode NOAA cloud top heights.'
    self.postMessage({ id, error } satisfies SatelliteReply)
  }
}
