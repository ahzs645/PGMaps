import { highSeasAxes } from './highSeas'
import { HOUR, utc, type HazardFeed, type HazardRecord } from './records'
import { bulletinUrl, nwsPacificBulletin, readBulletin } from './nhcText'

function signed(n: string, direction: string) {
  return Number(n) * (/[SW]/i.test(direction) ? -1 : 1)
}

/** Read explicit paired coordinates in the relevant NHC sections. Do not
 * extend open-ended waves across the basin or infer future positions. */
export function discussionAxes(bulletin: string, product: string, issued: number): HazardRecord[] {
  const records: HazardRecord[] = []
  const basin = product.split('-').includes('TWDAT') ? 'Atlantic' : 'Eastern Pacific'
  const sections = bulletin.split(/^\.{3}([^\n.]+)\.{3}/gm)
  for (let i = 1; i < sections.length - 1; i += 2) {
    const header = sections[i]
    const waves = /TROPICAL WAVES/i.test(header)
    if (!waves && !/MONSOON TROUGH|ITCZ|INTERTROPICAL CONVERGENCE/i.test(header)) continue
    const sentences = sections[i + 1]
      .trim()
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
    for (const sentence of sentences) {
      const axis = sentence.match(
        /^(?:The |A |An )?(?:axis of (?:the )?)?(monsoon trough|ITCZ|intertropical convergence zone)\b/i,
      )
      if (waves ? !/\btropical wave\b/i.test(sentence) : !axis) continue
      const segment = sentence.split(/\b(?:convection|thunderstorms|showers|transitions?)\b/i)[0]
      if (/\b(?:will|forecast|expected)\b/i.test(segment)) continue
      // A second "from" can start a disconnected ITCZ segment. Do not
      // manufacture a connection between them from free-form text.
      if (!waves && (segment.match(/\bfrom\b/gi)?.length ?? 0) > 1) continue
      const points = Array.from(
        segment.matchAll(/\b(\d{1,2}(?:\.\d+)?)(N|S)\s*(\d{1,3}(?:\.\d+)?)(E|W)\b/gi),
        ([, lat, ns, lon, ew]) => [signed(lon, ew), signed(lat, ns)],
      )
      if (waves && !points.length) {
        const zonal = segment.match(
          /\b(\d{1,3}(?:\.\d+)?)(W|E),?\s+from\s+(\d{1,2}(?:\.\d+)?)(N|S)\s+(?:(?:to|through)\s+(\d{1,2}(?:\.\d+)?)(N|S)|(?:south|north)ward)/i,
        )
        if (!zonal) continue
        const lon = signed(zonal[1], zonal[2])
        points.push([lon, signed(zonal[3], zonal[4])])
        if (zonal[5]) points.push([lon, signed(zonal[5], zonal[6])])
      }
      if (points.length < (waves ? 1 : 2) || points.some(([lon, lat]) => Math.abs(lon) > 180 || Math.abs(lat) > 90))
        continue
      const trough = /monsoon/i.test(axis?.[1] ?? '')
      const title = waves
        ? points.length === 1
          ? 'Wave endpoint'
          : 'Tropical wave'
        : trough
          ? 'Monsoon trough'
          : 'ITCZ'
      records.push({
        geometry:
          points.length === 1 ? { type: 'Point', coordinates: points[0] } : { type: 'LineString', coordinates: points },
        title,
        label: title,
        subtitle: `${basin} · NHC analysis`,
        color: waves ? '#f3aa64' : trough ? '#34d399' : '#51d9f8',
        line: waves ? 'dashed' : undefined,
        from: issued,
        until: issued + 8 * HOUR,
        rows: [['Discussion', utc(issued)]],
        note: sentence,
        url: bulletinUrl(product),
      })
    }
  }
  return records
}

async function discussion(pil: 'TWDAT' | 'TWDEP', now: number, signal: AbortSignal) {
  const product = await readBulletin(pil, now, signal)
  if (!product || !/Tropical Weather Discussion/i.test(product.body)) return
  const { body, issued, id } = product
  return { issued, records: discussionAxes(body, id, issued) }
}

async function highSeas(now: number, signal: AbortSignal) {
  const direct = await nwsPacificBulletin(now, signal).catch(() => undefined)
  if (direct) {
    const records = highSeasAxes(direct.body, direct.issued, direct.url)
    if (records.length) return { records, issued: direct.issued, relay: false }
  }
  signal.throwIfAborted()
  const product = await readBulletin('HSFEP2', now, signal)
  if (!product) return
  const records = highSeasAxes(product.body, product.issued, bulletinUrl(product.id))
  if (records.length) return { records, issued: product.issued, relay: true }
}

export async function tropicalAxes(signal: AbortSignal): Promise<HazardFeed> {
  const now = Date.now()
  // NWS PNS 26-78 paused TWDAT and TWDEP. HSFEP2 continues year-round.
  const paused = now >= Date.UTC(2026, 11, 1) && now < Date.UTC(2027, 4, 3)
  const [atlantic, pacific] = paused
    ? []
    : await Promise.all([
        discussion('TWDAT', now, signal).catch(() => undefined),
        discussion('TWDEP', now, signal).catch(() => undefined),
      ])
  signal.throwIfAborted()
  const supplement = pacific ? undefined : await highSeas(now, signal).catch(() => undefined)
  signal.throwIfAborted()
  const east = pacific ?? supplement
  if (!atlantic && !east && !paused) throw new Error('NHC analyses unavailable')
  const feeds = [atlantic, east]
  const source = supplement
    ? (atlantic ? 'NHC TWDAT via Iowa State · ' : '') +
      'NHC HSFEP2' +
      (supplement.relay ? ' via Iowa State' : ' via NWS')
    : 'NHC via Iowa State'
  const note = supplement
    ? atlantic
      ? 'Atlantic discussion and eastern Pacific high seas analysis'
      : paused
        ? 'Eastern Pacific high seas analysis · tropical discussions paused until May 2027'
        : 'Eastern Pacific high seas analysis only'
    : atlantic || pacific
      ? 'Coordinates from NHC text'
      : 'NHC discussions paused until May 2027 · Pacific high seas analysis unavailable'
  return {
    records: feeds.flatMap((feed) => feed?.records ?? []),
    asOf: Math.max(atlantic?.issued ?? 0, east?.issued ?? 0) || now,
    source,
    note,
    partial: !!atlantic !== !!east,
  }
}
