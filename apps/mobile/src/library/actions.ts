// Sharing a library list from the phone, and reading what comes in: a link or a picked file.
import * as Sharing from 'expo-sharing'
import { Alert, Share } from 'react-native'
import { itemsFromFile, type ReadItems } from '@/lib/library/files'
import { listShareFile, shareList, type SharedList } from '@/lib/library/share'
import { readSkiRoute, type SharedSkiRoute } from '@/lib/share/skiRoute'
import { readShareAsList } from '@/lib/trips/share'
import { SiteTripError, fetchSiteTrip, tripSite } from '@/lib/trips/site'
import type { LibraryList } from '@/lib/library/model'
import type { LibraryStore } from '@/lib/library/store'
import { SHARE_FRAGMENT, looksLikeShareFile, readShareFile, readShareLink } from '@/lib/share/envelope'
import { readDocument } from '../native/documents'
import { parseKml } from '../shared/roadDesigner'
import { writeExport } from '../storage/expoStorage'
import { shareOrigins } from './links'

/** What came in, before anything is saved. */
export type PendingImport =
  | { kind: 'share'; read: { list: SharedList; skipped: number }; ski?: SharedSkiRoute }
  | { kind: 'file'; name: string; read: ReadItems }

/** A share link holds its list or trip. A site's plain address is asked for the trip it publishes. */
export async function readLibraryAddress(text: string, fetcher: typeof fetch = fetch): Promise<PendingImport> {
  const at = text.indexOf(SHARE_FRAGMENT)
  if (at >= 0) {
    const envelope = readShareLink(text.slice(at).trim(), shareOrigins())
    if (envelope.kind === 'ski-route') {
      const ski = readSkiRoute(envelope)
      return { kind: 'share', read: { list: ski.list, skipped: 0 }, ski }
    }
    return { kind: 'share', read: readShareAsList(envelope) }
  }
  const site = tripSite(text)
  if (!site) throw Error('Paste a trip or list link, or the address of a site that shares its trip.')
  try {
    return { kind: 'share', read: readShareAsList(await fetchSiteTrip(site, fetcher)) }
  } catch (e) {
    if (e instanceof SiteTripError)
      throw Error(e.message + ' Open the site in your browser and choose Open in PGMaps there, if it has it.')
    throw e
  }
}

/** A shared `.pgmaps.json` list, or GeoJSON, GPX or KML read as new items. */
export async function pickLibraryFile(): Promise<PendingImport | undefined> {
  return readDocument('notes', async (file, name) => {
    if (file.size > 8 * 1024 * 1024) throw Error('Choose a file up to 8 MB.')
    const text = await file.text()
    if (looksLikeShareFile(text)) return { kind: 'share', read: readShareAsList(readShareFile(text)) }
    const read = itemsFromFile(name, text, { at: new Date().toISOString(), kml: parseKml })
    if (!read.items.length) throw Error('No points, lines or areas in ' + name + '.')
    return { kind: 'file', name, read }
  })
}

/**
 * Shares a list as a copy: the link when it fits (lines simplified if need be), otherwise a
 * `.pgmaps.json` file through the system share sheet. Returns what was sent, for a notice.
 */
export async function shareLibraryList(store: LibraryStore, list: LibraryList): Promise<string> {
  const shareId = await store.shareId(list.id)
  const records = await store.records()
  const share = shareList(list, records, shareId)
  if (share.kind === 'link') {
    await Share.share({ message: share.link })
    return share.toleranceM
      ? `Shared a link. Lines were simplified to within ${share.toleranceM} m to fit; share the file for full detail.`
      : 'Shared a link to a copy of the list.'
  }
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const file = listShareFile(list, records, shareId)
  const uri = await writeExport(file.name, file.text)
  void Sharing.shareAsync(uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Share list' }).catch(
    (error: Error) => Alert.alert('Could not share the list', error.message),
  )
  return 'This list is too large for a link, so it was shared as a file.'
}

/** The file form of a list even when a link would fit (full detail). */
export async function shareLibraryFile(store: LibraryStore, list: LibraryList) {
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const shareId = await store.shareId(list.id)
  const file = listShareFile(list, await store.records(), shareId)
  const uri = await writeExport(file.name, file.text)
  await Sharing.shareAsync(uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Share list' })
}
