/** React glue for the library on the web: live records, and reading a share or a file. */
import { useEffect, useState } from 'react'
import { parseKmlText } from '@/lib/geoFileImport'
import { looksLikeShareFile, readShareFile, readShareLink } from '@/lib/share/envelope'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { isFitFile } from '@/lib/fieldNotes/watch'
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

export function pendingFromFile(name: string, data: Uint8Array, records: LibraryRecords, at: string): PendingImport {
  const fit = isFitFile(name, data)
  const text = fit ? '' : new TextDecoder().decode(data)
  if (looksLikeShareFile(text))
    return { kind: 'share', from: 'file', plan: planListImport(records, readShareAsList(readShareFile(text))) }
  const read = fit
    ? itemsFromFit(name, data)
    : itemsFromFile(name, text, { at, kml: (kml) => parseKmlText(kml).collection })
  if (!read.items.length) throw Error(`No points, lines or areas in ${name}.`)
  return { kind: 'file', name: name.replace(/\.[^.]+$/, ''), items: read.items, skipped: read.skipped }
}
