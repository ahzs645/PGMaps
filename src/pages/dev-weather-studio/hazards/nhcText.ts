import { DAY, HOUR, text, timestamp, type Props } from './records'
import { readJson, request } from './transport'

const WMO = { TWDAT: 'AXNT20', TWDEP: 'AXPZ20', HSFEP2: 'FZPN03' } as const
type Product = keyof typeof WMO
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const NWS = 'https://api.weather.gov/products/'
const IEM = 'https://mesonet.agron.iastate.edu'
export const bulletinUrl = (id: string) => IEM + '/p.php?pid=' + encodeURIComponent(id)

export function bulletinUTC(hour: number, minute: number, monthName: string, day: number, year: number) {
  const month = MONTHS.indexOf(monthName.toUpperCase())
  const time = Date.UTC(year, month, day, hour, minute)
  if (month < 0 || hour >= 24 || minute >= 60 || new Date(time).getUTCDate() !== day) return NaN
  return time
}

/** The relay can receive the next nominal slot early. Use the printed date
 * and check the WMO transmission day independently, including at midnight. */
export function currentBulletin(raw: string, pil: Product, now: number) {
  const age = (pil === 'HSFEP2' ? 6 : 8) * HOUR
  const blocks = raw.split(/(?=^(?:AXNT20|AXPZ20|FZPN03) KNHC \d{6})/m)
  return blocks
    .flatMap((body) => {
      const header = body.match(/^(\w{6}) KNHC (\d{2})(\d{2})(\d{2})(?: (CC[A-Z]))?\s+(TWDAT|TWDEP|HSFEP2)\b/)
      if (!header || header[1] !== WMO[pil] || header[6] !== pil) return []
      const stamp = body.slice(0, 450).match(/^(\d{2})(\d{2}) UTC [a-z]{3} ([a-z]{3})\s+(\d{1,2}) (\d{4})\b/im)
      if (!stamp) return []
      const issued = bulletinUTC(+stamp[1], +stamp[2], stamp[3], +stamp[4], +stamp[5])
      if (!Number.isFinite(issued) || issued > now || now - issued >= age) return []
      const hour = Number(header[3]),
        minute = Number(header[4])
      if (hour > 23 || minute > 59) return []
      const wire = Math.floor(issued / DAY) * DAY + hour * HOUR + minute * 60000
      if (
        ![wire - DAY, wire, wire + DAY].some(
          (time) =>
            time <= now && Math.abs(time - issued) < 6 * HOUR && new Date(time).getUTCDate() === Number(header[2]),
        )
      )
        return []
      const slot = new Date(issued).toISOString().slice(0, 16).replace(/\D/g, '')
      const id = [slot, 'KNHC', WMO[pil], pil, header[5]].filter(Boolean).join('-')
      return [{ body, issued, id }]
    })
    .sort((a, b) => b.issued - a.issued)[0]
}

export async function readBulletin(pil: Product, now: number, signal: AbortSignal) {
  const address = IEM + '/cgi-bin/afos/retrieve.py?pil=' + pil + '&fmt=text&limit=2'
  const { body } = await request(address, signal, 9000)
  return currentBulletin(body, pil, now)
}

// The NWS product listing uses the transmission time. Verify the printed
// nominal time inside each recent bulletin before selecting a slot.
export async function nwsPacificBulletin(now: number, signal: AbortSignal) {
  const { json } = await readJson(NWS + 'types/HSF/locations/EP2', signal, 8000)
  if (!Array.isArray(json['@graph'])) return
  const candidates = (json['@graph'] as Props[]).filter((item) => {
    const time = timestamp(item.issuanceTime)
    return (
      item.issuingOffice === 'KNHC' &&
      item.wmoCollectiveId === 'FZPN03' &&
      /^[a-f0-9-]{36}$/i.test(text(item.id)) &&
      time !== undefined &&
      time <= now &&
      now - time < 12 * HOUR
    )
  })
  candidates.sort((a, b) => timestamp(b.issuanceTime)! - timestamp(a.issuanceTime)!)
  for (const item of candidates.slice(0, 2)) {
    const url = NWS + item.id
    const { json } = await readJson(url, signal, 8000)
    if (json.id !== item.id) continue
    const bulletin = currentBulletin(text(json.productText), 'HSFEP2', now)
    if (bulletin) return { ...bulletin, url }
  }
}
