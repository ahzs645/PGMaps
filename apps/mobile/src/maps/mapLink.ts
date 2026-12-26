import { useState } from 'react'
import type { MapAppId } from '@/lib/mapApps/catalogue'

/** The settings an opened link asks for. A new object for every link, even the same address twice. */
export type MapLink = { id: MapAppId; params: URLSearchParams }

/** Apply a link's settings once, to the state of the hook that calls this. The reader's later
 * choices stay, and a link without a setting returns it to the map's opening value. */
export function useMapLink(link: MapLink | undefined, id: MapAppId, apply: (params: URLSearchParams) => void) {
  const [seen, see] = useState<MapLink>()
  if (!link || link === seen) return
  see(link)
  if (link.id === id) apply(link.params)
}

export function withParams(url: string, write: (params: URLSearchParams) => void) {
  const params = new URLSearchParams()
  write(params)
  const query = params.toString()
  return query ? url + (url.includes('?') ? '&' : '?') + query : url
}
