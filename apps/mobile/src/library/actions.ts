// Sharing a library list from the phone, and reading what comes in: a link or a picked file.
import type { File } from 'expo-file-system'
import { fetch as expoFetch } from 'expo/fetch'
import * as Sharing from 'expo-sharing'
import { Alert, Share } from 'react-native'
import { isFitFile } from '@/lib/fieldNotes/watch'
import { itemsToGeoJson, itemsFromFile, itemsFromFit, type ReadItems } from '@/lib/library/files'
import { shareFileName, listShareFile, shareList, type SharedList } from '@/lib/library/share'
import { readSkiRoute, type SharedSkiRoute } from '@/lib/share/skiRoute'
import { readShareAsList } from '@/lib/trips/share'
import { SiteTripError, fetchSiteTrip, tripSite } from '@/lib/trips/site'
import type { LibraryItem, LibraryList } from '@/lib/library/model'
import { libraryGpx } from '@/lib/library/gpxExport'
import { privateItems, listToShare } from '@/lib/library/privacy'
import { SHARE_ALL, describeLeftOut, type SharePrivacy } from '@/lib/share/privacy'
import type { LibraryStore } from '@/lib/library/store'
import { SHARE_FRAGMENT, looksLikeShareFile, readShareFile, readShareLink } from '@/lib/share/envelope'
import { readDocument } from '../native/documents'
import { parseKml } from '../shared/roadDesigner'
import { writeExport } from '../storage/expoStorage'
import { shareOrigins } from './links'
import { downloadTrail, trailAddress } from '@/lib/library/links/trailDownload'

/** What came in, before anything is saved. */
export type PendingImport =
  | { kind: 'share'; read: { list: SharedList; skipped: number }; ski?: SharedSkiRoute }
  | { kind: 'file'; name: string; read: ReadItems }

/** A share link holds its list or trip. A site's plain address is asked for the trip it publishes. */
export async function readLibraryAddress(text: string, fetcher?: typeof fetch): Promise<PendingImport> {
  const at = text.indexOf(SHARE_FRAGMENT)
  if (at >= 0) {
    const envelope = readShareLink(text.slice(at).trim(), shareOrigins())
    if (envelope.kind === 'ski-route') {
      const ski = readSkiRoute(envelope)
      return { kind: 'share', read: { list: ski.list, skipped: 0 }, ski }
    }
    return { kind: 'share', read: readShareAsList(envelope) }
  }
  const trail = trailAddress(text)
  if (trail) return { kind: 'file', name: trail.name, read: await downloadTrail(trail, fetcher ?? expoFetch) }
  const site = tripSite(text)
  if (!site) throw Error('Paste an HTTPS GPX link, a Hiking Prince George trail page, or a shared trip or list.')
  try {
    return { kind: 'share', read: readShareAsList(await fetchSiteTrip(site, fetcher ?? fetch)) }
  } catch (e) {
    if (e instanceof SiteTripError)
      throw Error(e.message + ' Open the site in your browser and choose Open in PGMaps there, if it has it.')
    throw e
  }
}

/** A shared `.pgmaps.json` list, or GeoJSON, GPX, KML or a watch's FIT or TCX read as new items. */
export async function pickLibraryFile(): Promise<PendingImport | undefined> {
  return readDocument('notes', readLibraryFile)
}

export async function readLibraryFile(file: File, name: string): Promise<PendingImport> {
  if (file.size > 8 * 1024 * 1024) throw Error('Choose a file up to 8 MB.')
  const data = await file.bytes()
  if (isFitFile(name, data)) return { kind: 'file', name, read: itemsFromFit(name, data) }
  const text = await file.text()
  if (looksLikeShareFile(text)) return { kind: 'share', read: readShareAsList(readShareFile(text)) }
  const read = itemsFromFile(name, text, { at: new Date().toISOString(), kml: parseKml })
  if (!read.items.length) throw Error('No points, lines or areas in ' + name + '.')
  return { kind: 'file', name, read }
}

/**
 * Shares a list as a copy: the link when it fits (lines simplified if need be), otherwise a
 * `.pgmaps.json` file through the system share sheet. Returns what was sent, for a notice.
 */
export async function shareLibraryList(
  store: LibraryStore,
  full: LibraryList,
  privacy: SharePrivacy = SHARE_ALL,
): Promise<string> {
  const { list, items, shareId, left } = await outgoing(store, full, privacy)
  const leftOut = describeLeftOut(left)
  const share = shareList(list, { items }, shareId)
  if (share.kind === 'link') {
    await Share.share({ message: share.link })
    return [
      share.toleranceM
        ? `Shared a link. Lines were simplified to within ${share.toleranceM} m to fit; share the file for full detail.`
        : 'Shared a link to a copy of the list.',
      leftOut,
    ]
      .filter(Boolean)
      .join(' ')
  }
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const file = listShareFile(list, { items }, shareId)
  const uri = await writeExport(file.name, file.text)
  void Sharing.shareAsync(uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Share list' }).catch(
    (error: Error) => Alert.alert('Could not share the list', error.message),
  )
  return ['This list is too large for a link, so it was shared as a file.', leftOut].filter(Boolean).join(' ')
}

/** The file form of a list even when a link would fit (full detail). */
export async function shareLibraryFile(store: LibraryStore, full: LibraryList, privacy: SharePrivacy = SHARE_ALL) {
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const { list, items, shareId, left } = await outgoing(store, full, privacy)
  const file = listShareFile(list, { items }, shareId)
  const uri = await writeExport(file.name, file.text)
  await Sharing.shareAsync(uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Share list' })
  return describeLeftOut(left) || undefined
}

export async function exportLibraryGeoJson(items: readonly LibraryItem[], name: string, privacy: SharePrivacy) {
  const { items: copy, left } = privateItems(items, privacy)
  if (!copy.some((i) => i.geometry)) throw Error('No mapped items to export.')
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const uri = await writeExport(
    shareFileName(name).replace(/\.pgmaps\.json$/, '.geojson'),
    JSON.stringify(itemsToGeoJson(copy)),
  )
  await Sharing.shareAsync(uri, { mimeType: 'application/geo+json', dialogTitle: 'Export GeoJSON' })
  return describeLeftOut(left) || undefined
}

export async function exportLibraryGpx(items: readonly LibraryItem[], name: string, privacy: SharePrivacy) {
  const { file, message } = libraryGpx(items, name, privacy)
  if (!file) throw Error(message)
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const uri = await writeExport(file.name, file.text)
  await Sharing.shareAsync(uri, { mimeType: file.mimeType, UTI: 'com.topografix.gpx', dialogTitle: 'Export GPX' })
  return message || undefined
}

/** The list as it leaves the phone: a copy without what the person's privacy choice leaves out. */
async function outgoing(store: LibraryStore, list: LibraryList, privacy: SharePrivacy) {
  const shareId = await store.shareId(list.id)
  const shared = listToShare(list, await store.records(), shareId, privacy)
  if (list.itemIds.length && !shared.items.length)
    throw Error('A private copy of this list has nothing in it to share. Change what Privacy leaves out.')
  return shared
}
