import { readIndoorLink, readPhoneLink, readStoryLocation, type Destination } from '@/lib/mapApps/links'
import { validMiniMapId } from '@/lib/mapApps/miniApp'
import { readOffer, type Offer } from '@/lib/transfer'
import { fieldMiniMapLink } from '../miniapps/url'
import { isShareLink } from '../library/links'

export type Incoming =
  | { kind: 'mini-app'; url: string; packageId?: string }
  | { kind: 'map'; url: string; destination: Destination }
  | { kind: 'indoor'; url: string; query: string }
  | { kind: 'field'; url: string; pasted?: boolean }
  | { kind: 'notes'; url: string; name: string }
  | { kind: 'form'; url: string; name: string }
  | { kind: 'library'; url: string }
  | { kind: 'gpx'; url: string; name: string }
  | { kind: 'receive'; url: string; offer: Offer }

/** Files sends a copy to the app's own iOS Inbox. Accept one filename there only.
 * A web link, a picker URL, or a path elsewhere in the sandbox cannot open a document. */
export function incomingGpx(url: string, documents: string): Incoming | undefined {
  if (!url.startsWith('file:///') || url.length > 8192 || /[?#]/.test(url)) return
  const root = documents.replace(/\/Documents\/?$/, '/')
  if (root === documents || !url.startsWith(root)) return
  const match = /^(?:Documents\/Inbox|tmp\/[\w.-]+-Inbox)\/([^/]+)$/i.exec(url.slice(root.length))
  if (!match) return
  try {
    const name = decodeURIComponent(match[1])
    if (name && /\.gpx$/i.test(name) && !/[\\/\u0000-\u001f]/.test(name)) return { kind: 'gpx', url, name }
  } catch {
    // Ignore malformed percent escapes just like other unrecognised incoming URLs.
  }
}

export function incomingLink(url: string): Incoming | undefined {
  if (url.length > 8192) return
  const destination = readPhoneLink(url)
  if (destination) return { kind: 'map', url, destination }
  const indoor = readIndoorLink(url)
  if (indoor !== undefined) return { kind: 'indoor', url, query: indoor }
  // Show the import prompt before any network access. Files still require the system picker.
  const mini = /^pgmaps-field(?:-preview|-dev)?:\/\/mini-(?:map|app)\?url=([^&#]+)(?:&id=([^&#]+))?$/.exec(url)
  if (mini) {
    if (mini[2] !== undefined && !validMiniMapId(mini[2])) return
    try {
      return {
        kind: 'mini-app',
        url: fieldMiniMapLink(decodeURIComponent(mini[1])).url,
        ...(mini[2] ? { packageId: mini[2] } : {}),
      }
    } catch {
      return
    }
  }
  if (/^pgmaps-field(?:-preview|-dev)?:\/\/field#field=/.test(url)) return { kind: 'field', url }
  // A shared library list: the site's share link (a universal link) or a Field scheme's.
  if (isShareLink(url)) return { kind: 'library', url }
  // A file waiting on a computer on this network. Nothing is fetched until the person agrees.
  const offer = readOffer(url)
  if (offer) return { kind: 'receive', url, offer }
}

// Keep the queue in memory since links may carry private locations. Only requests
// from the open sheet may interrupt it. An external file waits like a shared link.
export function fromLibrary(item: Incoming) {
  return item.kind === 'form' || item.kind === 'notes' || (item.kind === 'field' && item.pasted)
}

export type InboxReady = boolean | 'mini-map' | { story: string }

export function nextIncoming(queue: Incoming[], ready: InboxReady, libraryOpen: boolean) {
  if (!ready) return
  // The empty Mini maps form can accept another map. Other links stay queued.
  if (ready === 'mini-map') return queue.find((item) => item.kind === 'mini-app')
  // A chapter link for the article in front can navigate within that
  // reader. Do not replace a sheet with an unrelated link or a file.
  if (typeof ready === 'object') {
    if (libraryOpen) return
    return queue.find((item) => {
      if (item.kind !== 'map' || item.destination.id !== 'projects' || item.destination.project !== ready.story)
        return false
      const { scene, section, lang } = readStoryLocation(item.destination.selection)
      return !!(scene || section || lang)
    })
  }
  return libraryOpen ? queue.find(fromLibrary) : queue[0]
}

export function enqueue(queue: Incoming[], request: Incoming) {
  if (
    queue.some((q) => q.url === request.url && q.kind === request.kind && !!fromLibrary(q) === !!fromLibrary(request))
  )
    return queue
  return [...queue, request]
}
