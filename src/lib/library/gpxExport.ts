import { describeLeftOut, type SharePrivacy } from '../share/privacy'
import { itemsToGpx } from './files'
import type { LibraryItem } from './model'
import { privateItems } from './privacy'
import { shareFileName } from './share'

/** The same GPX leaves both clients. Apply privacy to the whole selection first
 * so a hidden campsite can also trim the ends of nearby lines. */
export function libraryGpx(selection: readonly LibraryItem[], name: string, privacy: SharePrivacy) {
  const { items, left } = privateItems(selection, privacy)
  const mapped = items.filter((item) => item.geometry)
  const leftOut = [describeLeftOut(left), mapped.length < items.length && 'GPX leaves out entries without a location.']
    .filter(Boolean)
    .join(' ')
  if (!mapped.length) return { message: ('Nothing to export. ' + leftOut).trim() }
  return {
    message: leftOut,
    file: {
      name: shareFileName(name).replace(/\.pgmaps\.json$/, '.gpx'),
      mimeType: 'application/gpx+xml',
      text: itemsToGpx(mapped, name),
    },
  }
}
