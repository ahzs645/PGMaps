/**
 * Sending one file from a computer to PGMaps Field over the local network (`docs/library-and-sharing.md`,
 * **From a computer**). `scripts/send-to-phone.ts` seals the file (`@/lib/backup/format`) and serves it;
 * the QR code it draws holds where to ask and the code that opens it. The code never crosses the network, so
 * plain HTTP shows a listener nothing, and a changed file does not open.
 *
 * Pure: no DOM, React Native or Node access.
 */
import { readBackupCode } from '../backup/format'
import { FIELD_SCHEMES } from '../share/envelope'

/** What Field can open from a computer: a mini map, or anything its library reads. */
export const SENDABLE = /\.(zip|json|geojson|gpx|kml|fit|tcx)$/i
export const MAX_SENT_BYTES = 200 * 1024 * 1024
/** The library reads a file whole, so it takes no more than this (as when it is picked on the phone). */
export const MAX_SENT_LIBRARY_BYTES = 8 * 1024 * 1024
/** A file goes as entries of this size, one after another, so the phone never holds it whole. */
export const SENT_PART = 4 * 1024 * 1024

export const isMiniMapFile = (name: string) => /\.zip$/i.test(name)

/** Why a file cannot be sent, said before a code is drawn rather than after a phone has fetched it. */
export function sendProblem(name: string, bytes: number): string | undefined {
  if (!SENDABLE.test(name))
    return 'PGMaps Field opens mini map ZIPs, .pgmaps.json, GeoJSON, GPX, KML, FIT and TCX files.'
  if (!bytes) return 'This file is empty.'
  const most = isMiniMapFile(name) ? MAX_SENT_BYTES : MAX_SENT_LIBRARY_BYTES
  if (bytes > most) return 'This file is too large. The limit is ' + most / 1024 / 1024 + ' MB.'
}

export interface Offer {
  /** `192.168.1.20` */
  host: string
  port: number
  /** An unguessable path, so other devices on the network cannot fetch even the sealed file. */
  token: string
  code: string
}

const byte = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)'
const PRIVATE = new RegExp(`^(?:10\\.${byte}|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))\\.${byte}\\.${byte}$`)
/** An address only this network can reach: a scanned code can never send the phone to the internet. */
export const isPrivateHost = (host: string) => PRIVATE.test(host)

export function offerLink(
  { host, port, token, code }: Offer,
  scheme: (typeof FIELD_SCHEMES)[number] = FIELD_SCHEMES[0],
) {
  return `${scheme}://receive?from=${host}:${port}&key=${token}&code=${readBackupCode(code)}`
}

export function readOffer(url: string): Offer | undefined {
  const match = /^([a-z-]+):\/\/receive\?from=([\d.]+):(\d{2,5})&key=([0-9a-f]{32})&code=([0-9A-Z]+)$/.exec(url)
  if (!match || !(FIELD_SCHEMES as readonly string[]).includes(match[1])) return
  const [, , host, digits, token, typed] = match
  const port = Number(digits)
  const code = readBackupCode(typed)
  if (!code || port < 1024 || port > 65535 || !isPrivateHost(host)) return
  return { host, port, token, code }
}

export const offerAddress = ({ host, port, token }: Offer) => `http://${host}:${port}/${token}`
