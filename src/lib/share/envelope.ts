/**
 * One versioned envelope, `{ v, kind, data }`, for everything PGMaps shares from now on, carried
 * either in a link's fragment or in a `.pgmaps.json` file (docs/library-and-sharing.md).
 *
 * A share is a copy. The envelope never holds a local record id, a revision, a tombstone or a
 * device's path: only the content and, for a list, one random share id that says "the same list".
 * The token sits in the fragment (`#share=v1.`), which browsers never send to a server.
 *
 * The three older formats keep their own readers and keep decoding as before: the outdoors plan's
 * `?s=` json-url token (src/maps/outdoors/plan.ts), the score builder's `?s=` token
 * (src/maps/scorebuilder/lib/shareState.ts) and Field's `#field=v1.` (src/lib/fieldNotes/links.ts).
 * `shareLinkFormat` tells them apart.
 */
import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate'
import { SITE_CONFIG } from '../siteConfig'

export const SHARE_ENVELOPE_VERSION = 1
export const SHARE_KINDS = ['library-list', 'trip-plan', 'ski-route'] as const
export type ShareKind = (typeof SHARE_KINDS)[number]

export interface ShareEnvelope<K extends ShareKind = ShareKind, D = unknown> {
  v: typeof SHARE_ENVELOPE_VERSION
  kind: K
  data: D
}

export const SHARE_FRAGMENT = '#share=v1.'
/** A whole link: under Field's inbox cap (8,192) and Field links' 7,500. */
export const LINK_MAX_CHARS = 7500
/** The JSON a link may unpack to, as Field links allow. */
export const LINK_MAX_BYTES = 64_000
/** A shared file; a bigger one is refused (a list holds at most MAX_LIST_ITEMS items). */
export const FILE_MAX_BYTES = 8 * 1024 * 1024
export const SHARE_FILE_EXTENSION = '.pgmaps.json'
/** The phone's schemes, one a build variant (apps/mobile/app.config.ts). */
export const FIELD_SCHEMES = ['pgmaps-field', 'pgmaps-field-dev', 'pgmaps-field-preview'] as const

export class ShareTooLargeError extends Error {
  constructor() {
    super('Too much for a link. Send it as a file.')
    this.name = 'ShareTooLargeError'
  }
}

const BAD = 'This share link or file is incomplete or invalid.'

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
}

/** Checks the shape only; each kind's reader checks its `data`. */
export function readEnvelope(value: unknown): ShareEnvelope {
  const record =
    typeof value === 'object' && value != null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  if (!record || record.v !== SHARE_ENVELOPE_VERSION) {
    if (record && typeof record.v === 'number' && record.v > SHARE_ENVELOPE_VERSION)
      throw Error('This share was made by a newer PGMaps. Update to open it.')
    throw Error(BAD)
  }
  if (!SHARE_KINDS.includes(record.kind as ShareKind) || !('data' in record)) throw Error(BAD)
  return { v: SHARE_ENVELOPE_VERSION, kind: record.kind as ShareKind, data: record.data }
}

/** The fragment token, or `ShareTooLargeError` when the link would pass `LINK_MAX_CHARS` with `prefix`. */
export function envelopeToken(envelope: ShareEnvelope, prefixLength = 0): string {
  const raw = strToU8(JSON.stringify(envelope))
  if (raw.length > LINK_MAX_BYTES) throw new ShareTooLargeError()
  const token = base64url(zlibSync(raw, { level: 9 }))
  if (prefixLength + SHARE_FRAGMENT.length + token.length > LINK_MAX_CHARS) throw new ShareTooLargeError()
  return token
}

export function tokenEnvelope(token: string): ShareEnvelope {
  if (!/^[A-Za-z0-9_-]+$/.test(token) || token.length > LINK_MAX_CHARS) throw Error(BAD)
  let bytes: Uint8Array
  let packed: Uint8Array
  try {
    packed = fromBase64url(token)
    bytes = unzlibSync(packed, { out: new Uint8Array(LINK_MAX_BYTES + 1) })
  } catch {
    throw Error(BAD)
  }
  if (bytes.length > LINK_MAX_BYTES || packed.length < 6) throw Error(BAD)
  // fflate's synchronous reader does not check the Adler-32 footer.
  let a = 1
  let b = 0
  for (const v of bytes) {
    a = (a + v) % 65521
    b = (b + a) % 65521
  }
  const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
  if (view.getUint32(packed.length - 4) !== ((b << 16) | a) >>> 0) throw Error(BAD)
  let parsed: unknown
  try {
    parsed = JSON.parse(strFromU8(bytes))
  } catch {
    throw Error(BAD)
  }
  return readEnvelope(parsed)
}

/** `<origin><sharePath>#share=v1.<token>`; throws `ShareTooLargeError` past `LINK_MAX_CHARS`. */
export function shareLink(envelope: ShareEnvelope, origin = SITE_CONFIG.origin): string {
  const prefix = origin.replace(/\/+$/, '') + SITE_CONFIG.sharePath
  return prefix + SHARE_FRAGMENT + envelopeToken(envelope, prefix.length)
}

/** The same envelope opened on the phone: `pgmaps-field://s#share=v1.<token>`. */
export function phoneShareLink(link: string, scheme: (typeof FIELD_SCHEMES)[number] = 'pgmaps-field'): string {
  const at = link.indexOf(SHARE_FRAGMENT)
  if (at < 0) throw Error(BAD)
  return scheme + ':/' + SITE_CONFIG.sharePath + link.slice(at)
}

/**
 * The envelope in a pasted or opened link: the site's (`origins`, the configured one by default)
 * share path, a Field scheme's, or a bare `#share=v1.…` fragment. Anything else is refused, so a
 * link can never name a file or another host's page.
 */
export function readShareLink(link: string, origins: readonly string[] = [SITE_CONFIG.origin]): ShareEnvelope {
  const text = link.trim()
  const at = text.indexOf(SHARE_FRAGMENT)
  if (at < 0 || text.length > LINK_MAX_CHARS + 200) throw Error(BAD)
  const before = text.slice(0, at)
  const allowed = new Set([
    '',
    ...origins.flatMap((origin) => {
      const base = origin.replace(/\/+$/, '') + SITE_CONFIG.sharePath
      return [base, base + '/']
    }),
    ...FIELD_SCHEMES.map((scheme) => scheme + ':/' + SITE_CONFIG.sharePath),
  ])
  if (!allowed.has(before)) throw Error(BAD)
  return tokenEnvelope(text.slice(at + SHARE_FRAGMENT.length))
}

/** The `.pgmaps.json` text of an envelope. */
export function shareFileText(envelope: ShareEnvelope): string {
  const text = JSON.stringify(envelope, null, 1) + '\n'
  if (strToU8(text).length > FILE_MAX_BYTES) throw Error('Too much for one file. Share a smaller list.')
  return text
}

/** The envelope in a shared file's text; throws when the file is something else. */
export function readShareFile(text: string): ShareEnvelope {
  if (text.length > FILE_MAX_BYTES) throw Error('Too much for one file. Share a smaller list.')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw Error(BAD)
  }
  return readEnvelope(parsed)
}

/** True when the text is a shared file's JSON (so a file picker can route it). */
export function looksLikeShareFile(text: string): boolean {
  return /^\s*\{\s*"v"\s*:\s*\d+\s*,\s*"kind"\s*:/.test(text.slice(0, 200))
}

export type ShareLinkFormat = 'envelope' | 'field-notes' | 'outdoors-plan' | 'score-builder'

/**
 * Which format a link uses, from its shape alone (nothing is decoded). The older three keep their
 * own readers: Field's `#field=v1.` on `/explorer` or a Field scheme, and the `?s=` json-url token
 * on the outdoors planner (`/dev/outdoors`) or a score builder lab.
 */
export function shareLinkFormat(link: string): ShareLinkFormat | null {
  const text = link.trim()
  if (text.includes(SHARE_FRAGMENT)) return 'envelope'
  if (/#field=v1\./.test(text)) return 'field-notes'
  const match = /^(?:https?:\/\/[^/?#]+)?(\/[^?#]*)\?(?:[^#]*&)?s=[^&#]+/.exec(text)
  if (!match) return null
  if (match[1].replace(/\/+$/, '') === '/dev/outdoors') return 'outdoors-plan'
  if (/^\/(?:score-builder|density-lab|correlation-lab)\/?$/.test(match[1])) return 'score-builder'
  return null
}
