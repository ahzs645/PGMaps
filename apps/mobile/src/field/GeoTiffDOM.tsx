'use dom'

import { useEffect, useState } from 'react'
import type { DOMProps } from 'expo/dom'
import { fromByteArray, toByteArray } from 'base64-js'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { renderProjectTiff } from '@/components/field-notes/renderProjectTiff'
import type { PaperMap } from '@/lib/fieldNotes/projectMaps'
import type { ElevationGrid } from '@/lib/fieldNotes/elevationGrid'
import { TIFF_CHUNK, tiffSource } from './tiffSource'

// Only bounded byte ranges cross the bridge. Never pass a device path or URL.
type Props = {
  dom?: DOMProps
  size: number
  read(offset: number): Promise<string>
  progress(percent: number): Promise<void>
  write(kind: 'image' | 'grid', offset: number, total: number, bytes: string): Promise<void>
  finish(registration: PaperMap['registration'] | null, error: string, grid?: ElevationGrid): Promise<void>
}

export default function GeoTiffDOM(props: Props) {
  // Expo recreates callback proxies when props are replayed during GPS updates.
  const [{ size, read, write, finish, progress }] = useState(props)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function send(kind: 'image' | 'grid', bytes: Uint8Array) {
      for (let i = 0; i < bytes.length; i += TIFF_CHUNK) {
        signal.throwIfAborted()
        await write(kind, i, bytes.length, fromByteArray(bytes.subarray(i, i + TIFF_CHUNK)))
      }
    }
    async function prepare() {
      const tiff = await openGeoTiffModule()
      const source = tiffSource(size, async (offset) => toByteArray(await read(offset)), signal)
      const file = await tiff.GeoTIFF.fromSource(source, { cache: false }, signal).catch(() => {
        throw Error('Cannot read this GeoTIFF. Check that the file is complete and contains a registered map.')
      })
      try {
        const map = await renderProjectTiff(file, 'GeoTIFF', signal, (pct) => {
          if (!signal.aborted) void progress(Math.floor(pct * 0.9))
        })
        await progress(92)
        await send('image', map.image)
        await progress(96)
        if (map.elevation) await send('grid', map.elevation.bytes)
        if (!signal.aborted) await finish(map.registration, '', map.elevation?.grid)
      } finally {
        await file.close()
      }
    }
    void prepare().catch((error) => {
      if (!signal.aborted) void finish(null, error instanceof Error ? error.message : 'Could not read this GeoTIFF.')
    })
    return () => controller.abort()
  }, [size, read, write, finish, progress])
  return null
}
