/** Photos of a trip from the zip kept with it, unpacked when a list asks for them. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { readPackageFiles } from '../files'
import { readKeptPackage, type KeptPackage } from './tripOptionsStore'

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
}
const typeOf = (path: string) => TYPES[path.split('.').at(-1)?.toLowerCase() ?? '']

export function usePackagePhotos(tripId: string | null) {
  const [urls, setUrls] = useState<{ tripId: string | null; byPath: Record<string, string> }>({ tripId, byPath: {} })
  const held = useRef<{ tripId: string; pack: Promise<KeptPackage | null>; asked: Map<string, string | null> } | null>(
    null,
  )

  useEffect(
    () => () => {
      for (const url of held.current?.asked.values() ?? []) if (url) URL.revokeObjectURL(url)
      held.current = null
    },
    [tripId],
  )

  const load = useCallback(
    async (paths: string[]) => {
      if (!tripId) return
      if (held.current?.tripId !== tripId)
        held.current = { tripId, pack: readKeptPackage(tripId).catch(() => null), asked: new Map() }
      const mine = held.current
      const wanted = paths.filter((path) => typeOf(path) && !mine.asked.has(path))
      if (!wanted.length) return
      for (const path of wanted) mine.asked.set(path, null)
      const pack = await mine.pack
      if (!pack || held.current !== mine) return
      const found: Record<string, string> = {}
      for (const [path, data] of readPackageFiles(pack.bytes, pack.root, wanted)) {
        found[path] = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: typeOf(path) }))
        mine.asked.set(path, found[path])
      }
      setUrls((now) => ({ tripId, byPath: { ...(now.tripId === tripId ? now.byPath : {}), ...found } }))
    },
    [tripId],
  )

  const urlOf = useCallback(
    (src: string) => (src.startsWith('https:') ? src : urls.tripId === tripId ? urls.byPath[src] : undefined),
    [urls, tripId],
  )
  return { load, urlOf }
}
