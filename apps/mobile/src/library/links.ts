// Which incoming links are shared library lists (src/lib/share/envelope.ts). Pure: no decoding here.
import { SITE } from '@/lib/mapApps/links'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { FIELD_SCHEMES, SHARE_FRAGMENT } from '@/lib/share/envelope'
import { isTripSiteAddress } from '@/lib/trips/site'
import { trailAddress } from '@/lib/library/links/trailDownload'

/** The site a share link may come from: the configured one, and the phone's `EXPO_PUBLIC_PGMAPS_SITE`. */
export function shareOrigins(): string[] {
  const override = process.env.EXPO_PUBLIC_PGMAPS_SITE?.replace(/\/+$/, '')
  return [...new Set([SITE, ...(override ? [override] : [])])]
}

/** `<site>/s#share=v1.…` (a universal link) or `pgmaps-field(-dev|-preview)://s#share=v1.…`. */
export function isShareLink(url: string): boolean {
  const at = url.indexOf(SHARE_FRAGMENT)
  if (at < 0 || !/^[A-Za-z0-9_-]+$/.test(url.slice(at + SHARE_FRAGMENT.length))) return false
  const before = url.slice(0, at)
  const path = SITE_CONFIG.sharePath
  return (
    shareOrigins().some((origin) => before === origin + path || before === origin + path + '/') ||
    FIELD_SCHEMES.some((scheme) => before === scheme + ':/' + path)
  )
}

/** Typed or pasted text the library opens: a share link from any site that writes one, or a site's plain address. */
export const isLibraryAddress = (text: string) =>
  text.includes(SHARE_FRAGMENT) || isTripSiteAddress(text) || !!trailAddress(text)
