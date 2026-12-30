/**
 * Where share links open (`SITE_CONFIG.sharePath`, `/s`): hands the envelope to the page for its
 * kind (docs/library-and-sharing.md). A new kind with a page of its own gets a line in `PAGE_FOR`;
 * any other, and a link that cannot be read, goes to the library, which previews it or says why.
 */
import { Navigate, useLocation } from 'react-router-dom'
import { shareOrigins } from '@/lib/library/web/useLibrary'
import { SHARE_FRAGMENT, readShareLink, type ShareKind } from '@/lib/share/envelope'
import Library from './Library'

const PAGE_FOR: Partial<Record<ShareKind, string>> = {
  'trip-plan': '/trips',
  'ski-route': '/dev/ski-hills',
  'map-design': '/dev/design',
}

function pageFor(hash: string): string | undefined {
  if (!hash.startsWith(SHARE_FRAGMENT)) return undefined
  try {
    return PAGE_FOR[readShareLink(hash, shareOrigins()).kind]
  } catch {
    return undefined
  }
}

export default function SharedLink() {
  const { hash } = useLocation()
  const page = pageFor(hash)
  return page ? <Navigate to={{ pathname: page, hash }} replace /> : <Library />
}
