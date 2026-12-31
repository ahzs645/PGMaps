/** The photo of a place from Wikimedia Commons, by its entry in Wikidata, with who took it. Pure and DOM-free. */
import { asRecord } from '../library/model'

export interface EntryPhoto {
  src: string
  /** Its page on Commons, with the whole licence. */
  page: string
  by: string
  licence: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const first = (value: unknown) => asRecord(Array.isArray(value) ? (value as unknown[])[0] : undefined)

export const photoNameUrl = (entry: string) =>
  `https://www.wikidata.org/w/api.php?${String(
    new URLSearchParams({
      action: 'wbgetclaims',
      entity: entry,
      property: 'P18',
      format: 'json',
      origin: '*',
    }),
  )}`
/** The name of the file, or undefined when the entry has no photo. */
export function readPhotoName(answer: unknown): string | undefined {
  const claims = asRecord(asRecord(answer)?.claims)?.P18
  const best = Array.isArray(claims) ? claims.find((claim) => asRecord(claim)?.rank === 'preferred') : undefined
  const { mainsnak } = asRecord(best) ?? first(claims) ?? {}
  return text(asRecord(asRecord(mainsnak)?.datavalue)?.value) || undefined
}

export const photoUrl = (name: string) =>
  `https://commons.wikimedia.org/w/api.php?${String(
    new URLSearchParams({
      action: 'query',
      titles: `File:${name}`,
      prop: 'imageinfo',
      iiprop: 'url|extmetadata',
      iiurlwidth: '500',
      iiextmetadatafilter: 'Artist|LicenseShortName',
      format: 'json',
      formatversion: '2',
      origin: '*',
    }),
  )}`

/** What Commons says of an author is a piece of a page: only its words are wanted. */
const words = (value: unknown) =>
  text(asRecord(value)?.value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&quot;|&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)

export function readPhoto(answer: unknown): EntryPhoto | undefined {
  const page = first(asRecord(asRecord(answer)?.query)?.pages)
  const { thumburl, descriptionurl, extmetadata } = first(page?.imageinfo) ?? {}
  const { Artist, LicenseShortName } = asRecord(extmetadata) ?? {}
  const [src, about] = [text(thumburl), text(descriptionurl)]
  if (![src, about].every((url) => /^https:\/\/[\w.-]+\.wikimedia\.org\//.test(url))) return undefined
  return { src, page: about, by: words(Artist), licence: words(LicenseShortName) }
}
