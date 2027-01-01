import { HOUR, utc, type HazardRecord } from './records'
import { bulletinUTC } from './nhcText'

/** HSFEP2 contains both forecasts and a separate convection section.
 * Read only the dated analysis paragraph after the latter's heading. */
export function highSeasAxes(body: string, issued: number, url: string): HazardRecord[] {
  const text = body.toUpperCase().replace(/\s+/g, ' ')
  const header = text.match(
    /FZPN03 KNHC \d{6} HSFEP2 HIGH SEAS FORECAST .*? (\d{2})(\d{2}) UTC [A-Z]{3} ([A-Z]{3}) (\d{1,2}) (\d{4})\b/,
  )
  const section = text.match(
    /CONVECTION VALID AT (\d{2})(\d{2}) UTC [A-Z]{3} ([A-Z]{3}) (\d{1,2})\.{3}.*?\.INTERTROPICAL CONVERGENCE ZONE\/MONSOON TROUGH\.{3} (.*?)(?:\$\$|$)/,
  )
  if (!header || !section) return []
  const year = Number(header[5])
  const readTime = (parts: RegExpMatchArray) => bulletinUTC(+parts[1], +parts[2], parts[3], +parts[4], year)
  const valid = readTime(section)
  if (readTime(header) !== issued || !Number.isFinite(valid) || valid > issued || issued - valid > 6 * HOUR) return []
  const statements = section[5].replace(/\.{3}THEN FROM /g, '. IT RESUMES FROM ').split(/\.+(?: |$)/)
  const records: HazardRecord[] = []
  let previous: { trough: boolean; end: number[] } | undefined
  for (const statement of statements) {
    const named = statement.match(/^(?:THE )?(MONSOON TROUGH|ITCZ)\b/)
    if (!named && !(previous && /^IT RESUMES (?:FROM|AT) /.test(statement))) break
    if (/\b(?:FORECAST|WILL|CONVECTION|SCATTERED|TRANSITIONS?)\b/.test(statement)) break
    const trough: boolean = named ? named[1] === 'MONSOON TROUGH' : previous!.trough
    const points = Array.from(
      statement.matchAll(/\b(\d{1,2}(?:\.\d+)?)(N|S)\s*(\d{1,3}(?:\.\d+)?)W\b/g),
      ([, lat, ns, west]) => [-Number(west), Number(lat) * (ns === 'S' ? -1 : 1)],
    )
    if (previous && /FROM THAT POINT/.test(statement)) points.unshift(previous.end)
    if (points.length < 2 || points.some(([x, y]) => x < -150 || x > -65 || y < -20 || y > 32)) break
    previous = { trough, end: points[points.length - 1] }
    const title = trough ? 'Monsoon trough' : 'ITCZ'
    records.push({
      title,
      label: title,
      subtitle: 'Eastern Pacific · NHC high seas analysis',
      geometry: { type: 'LineString', coordinates: points },
      color: trough ? '#34d399' : '#51d9f8',
      from: issued,
      until: issued + 6 * HOUR,
      rows: [
        ['HSFEP2 bulletin', utc(issued)],
        ['Convection section', utc(valid)],
      ],
      url,
      note: statement + '.',
    })
  }
  return records
}
