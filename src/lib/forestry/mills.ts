/**
 * The province's mills: its yearly survey of major timber processing facilities, as DataBC maps it.
 * A mill that did not answer the last survey is one the province assumes is open. DOM- and
 * network-free: `fetch` is passed in.
 */
import { wfsPages, type Fetch } from './wfsReads'

export interface Mill {
  id: string
  company: string
  town: string
  lng: number
  lat: number
  /** What it makes, the largest first as listed: "lumber", "plywood". */
  makes: string[]
  /** It answered the last survey as operating. Otherwise the province assumes it is open. */
  confirmed: boolean
  /** Lumber it can make in a year, in millions of board feet. */
  capacity?: number
}

/** The products made from the logs a timber sale is mostly sold for. */
const LOG_PRODUCTS: Record<string, string> = { LBR: 'lumber', PLY: 'plywood', VNR: 'veneer', OSB: 'strand board' }

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** Lumber mills under this many million board feet a year are left out: most are portable or custom mills. */
export const SMALLEST_MILL = 15

/** Mills that saw or peel logs, one for each site however many products it is listed under. */
export async function readLogMills(fetch: Fetch, signal?: AbortSignal): Promise<Mill[]> {
  const rows = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_IMAGERY_AND_BASE_MAPS.GSR_TMBR_PRCSSING_FAC_SV',
    filter: `PRODUCT_CODE IN (${Object.keys(LOG_PRODUCTS)
      .map((code) => `'${code}'`)
      .join(',')})`,
    propertyName: 'COMPANY_NAME,LOCALITY,LATITUDE,LONGITUDE,MILL_ID,STATUS,PRODUCT_CODE,EST_AN_CAP_MLN_BOARD_FT',
    sortBy: 'OBJECTID',
    cap: 5000,
  })
  const mills = new Map<string, Mill>()
  for (const { properties: p } of rows) {
    const lng = Number(p.LONGITUDE)
    const lat = Number(p.LATITUDE)
    const company = text(p.COMPANY_NAME)
    if (!company || !lng || !lat) continue
    const id = text(p.MILL_ID) || `${company}@${lng},${lat}`
    const mill = mills.get(id) ?? { id, company, town: text(p.LOCALITY), lng, lat, makes: [], confirmed: false }
    const product = LOG_PRODUCTS[text(p.PRODUCT_CODE)]
    if (product && !mill.makes.includes(product)) mill.makes.push(product)
    mill.confirmed ||= text(p.STATUS) === 'Op'
    const capacity = Number(p.EST_AN_CAP_MLN_BOARD_FT)
    if (capacity > 0) mill.capacity = (mill.capacity ?? 0) + capacity
    mills.set(id, mill)
  }
  return [...mills.values()].filter((m) => m.makes.some((x) => x !== 'lumber') || (m.capacity ?? 0) >= SMALLEST_MILL)
}
