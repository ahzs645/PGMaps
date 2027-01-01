/** React glue for the library on the web: live records, and reading a share or a file. */
import { useEffect, useState } from 'react'
import { parseKmlText } from '@/lib/geoFileImport'
import { looksLikeShareFile, readShareFile, readShareLink } from '@/lib/share/envelope'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { isFitFile } from '@/lib/fieldNotes/watch'
import { articleTracks, downloadTrail, trailAddress } from '../links/trailDownload'
import { itemsFromFile, itemsFromFit } from '../files'
import { readShareAsList } from '@/lib/trips/share'
import { planListImport, type ListImportPlan } from '../share'
import type { LibraryItemInput, LibraryRecords } from '../model'
import type { LibraryStore } from '../store'

/** The store's live records; `null` until the first read. */
export function useLibraryRecords(store: LibraryStore): { records: LibraryRecords | null; error: string | null } {
  const [state, setState] = useState<{ records: LibraryRecords | null; error: string | null }>({
    records: null,
    error: null,
  })
  useEffect(() => {
    let alive = true
    const read = () =>
      store.records().then(
        (records) => alive && setState({ records, error: null }),
        (error: unknown) =>
          alive && setState((s) => ({ ...s, error: error instanceof Error ? error.message : String(error) })),
      )
    void read()
    const unsubscribe = store.subscribe(() => void read())
    return () => {
      alive = false
      unsubscribe()
    }
  }, [store])
  return state
}

/** Something opened from a link or a file, waiting in a preview until the person saves or dismisses it. */
export type PendingImport =
  | { kind: 'share'; plan: ListImportPlan; from: 'link' | 'file' }
  | { kind: 'file'; name: string; items: LibraryItemInput[]; skipped: number }

/** Origins a pasted link may come from: the configured site, and this page's own (a preview, a local build). */
export function shareOrigins(): string[] {
  const here = typeof window === 'undefined' ? null : window.location.origin
  return here && here !== SITE_CONFIG.origin ? [SITE_CONFIG.origin, here] : [SITE_CONFIG.origin]
}

export function pendingFromLink(link: string, records: LibraryRecords): PendingImport {
  return {
    kind: 'share',
    from: 'link',
    plan: planListImport(records, readShareAsList(readShareLink(link, shareOrigins()))),
  }
}

export async function pendingFromAddress(text: string, records: LibraryRecords): Promise<PendingImport> {
  const trail = trailAddress(text)
  if (!trail) return pendingFromLink(text, records)
  const read = await downloadTrail(trail, fetch)
  return { kind: 'file', name: trail.name.replace(/\.gpx$/i, ''), ...read }
}

export function pendingFromFile(name: string, data: Uint8Array, records: LibraryRecords, at: string): PendingImport {
  const fit = isFitFile(name, data)
  const text = fit ? '' : new TextDecoder().decode(data)
  // Only read the saved map data. Never parse a downloaded page as live DOM.
  if (/\.html?$/i.test(name)) {
    const canonical = /<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i.exec(text)
    const page = canonical && trailAddress(canonical[1])
    if (!page?.article) throw Error('Choose a saved Hiking Prince George page with a trail map, or a GPX file.')
    return { kind: 'file', name: page.name.replace(/\.gpx$/i, ''), ...articleTracks(text, page.url) }
  }
  if (looksLikeShareFile(text))
    return { kind: 'share', from: 'file', plan: planListImport(records, readShareAsList(readShareFile(text))) }
  const read = fit
    ? itemsFromFit(name, data)
    : itemsFromFile(name, text, { at, kml: (kml) => parseKmlText(kml).collection })
  if (!read.items.length) throw Error(`No points, lines or areas in ${name}.`)
  return { kind: 'file', name: name.replace(/\.[^.]+$/, ''), items: read.items, skipped: read.skipped }
}
