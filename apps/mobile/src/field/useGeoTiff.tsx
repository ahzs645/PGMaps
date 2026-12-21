import { useEffect, useRef, useState } from 'react'
import { FileMode, type File } from 'expo-file-system'
import { fromByteArray, toByteArray } from 'base64-js'
import { View } from 'react-native'
import { checkProjectMap, type PaperMap } from '@/lib/fieldNotes/projectMaps'
import { TIFF_LIMITS } from '@/lib/fieldNotes/elevationGrid'
import { SHEET_LIMITS } from './sheets'
import { TIFF_CHUNK } from './tiffSource'
import GeoTiffDOM from './GeoTiffDOM'

type Job = Omit<React.ComponentProps<typeof GeoTiffDOM>, 'dom'>
export function useGeoTiff() {
  const [job, show] = useState<Job>()
  const [percent, report] = useState(0)
  const pending = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => pending.current?.(), [])
  async function render(file: File, name: string): Promise<PaperMap | undefined> {
    if (pending.current) throw Error('Wait for the first map to finish.')
    const size = file.size
    if (!/\.tiff?$/i.test(name) || !size || size > TIFF_LIMITS.bytes)
      throw Error('Choose a .tif or .tiff file up to 512 MiB.')
    const handle = file.open(FileMode.ReadOnly)
    const parts = { image: new Uint8Array(0), grid: new Uint8Array(0) }
    const lengths = { image: 0, grid: 0 }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise<PaperMap | undefined>((resolve, reject) => {
        const cancel = () => resolve(undefined)
        pending.current = cancel
        function active() {
          if (pending.current !== cancel) throw Error('Import cancelled.')
          clearTimeout(timer)
          timer = setTimeout(() => reject(Error('Reading this map stalled. Try a smaller area.')), 90000)
        }
        active()
        report(0)
        show({
          size,
          async progress(n) {
            active()
            report(n)
          },
          async read(offset) {
            active()
            if (!Number.isSafeInteger(offset) || offset < 0 || offset >= size) throw Error('Invalid GeoTIFF range.')
            handle.offset = offset
            return fromByteArray(await handle.readBytes(Math.min(size - offset, TIFF_CHUNK)))
          },
          async write(kind, offset, total, bytes) {
            active()
            const limit = kind === 'grid' ? TIFF_LIMITS.samples * 4 : SHEET_LIMITS.bytes
            if (
              (kind !== 'image' && kind !== 'grid') ||
              offset !== lengths[kind] ||
              !Number.isSafeInteger(total) ||
              total <= 0 ||
              total > limit
            )
              throw Error('Invalid GeoTIFF output.')
            if (!offset) parts[kind] = new Uint8Array(total)
            const chunk = toByteArray(bytes)
            parts[kind].set(chunk, offset)
            lengths[kind] += chunk.length
          },
          async finish(registration, error, grid) {
            if (!registration) return reject(Error(error))
            if (parts.image.length !== lengths.image || parts.grid.length !== lengths.grid)
              return reject(Error('Incomplete GeoTIFF.'))
            const map: PaperMap = {
              kind: 'geotiff',
              name: name.slice(0, 180),
              registration,
              image: parts.image,
              ...(grid ? { elevation: { grid, bytes: parts.grid } } : {}),
            }
            try {
              checkProjectMap(map)
              resolve(map)
            } catch (e) {
              reject(e)
            }
          },
        })
      })
    } finally {
      clearTimeout(timer)
      pending.current = undefined
      show(undefined)
      handle.close()
    }
  }
  const reader = job ? (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
    >
      <GeoTiffDOM
        {...job}
        dom={{ style: { width: 1, height: 1 }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
      />
    </View>
  ) : null
  return { render, reader, task: job ? { percent, cancel: () => pending.current?.() } : undefined }
}
