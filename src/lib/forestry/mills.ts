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

/**
 * Mills the province's list still gives as operating, read 2026-12-23, that their owners have said are closed for
 * good. By the list's own mill number, with the owner's announcement. Take one out if it opens again.
 */
export const CLOSED_MILLS: Record<string, string> = {
  // Canfor, Bear Lake (Polar)
  160: 'https://www.newswire.ca/news-releases/canfor-announces-permanent-closure-of-polar-sawmill-and-suspension-of-planned-reinvestment-in-houston-b-c--898331991.html',
  // Canfor, Houston: closed in 2023 to be rebuilt, and the rebuilding was dropped in the same announcement.
  193: 'https://www.newswire.ca/news-releases/canfor-announces-permanent-closure-of-polar-sawmill-and-suspension-of-planned-reinvestment-in-houston-b-c--898331991.html',
  // Canfor, Vanderhoof (Plateau), and Fort St. John
  140: 'https://newswire.ca/news-releases/canfor-announces-closure-of-plateau-and-fort-st-john-sawmills-in-northern-bc-838337985.html',
  122: 'https://newswire.ca/news-releases/canfor-announces-closure-of-plateau-and-fort-st-john-sawmills-in-northern-bc-838337985.html',
  // Canfor, Chetwynd
  127: 'https://newswire.ca/news-releases/canfor-restructuring-b-c-operations-to-create-a-more-sustainable-footprint-883385216.html',
  // West Fraser, Fraser Lake
  532: 'https://www.westfraser.com/investors/news/news-releases/west-fraser-announces-closure-fraser-lake-sawmill',
  // West Fraser, 100 Mile House
  95: 'https://westfraser.mediaroom.com/2025-11-06-West-Fraser-Reduces-Lumber-Capacity?asPDF=1',
}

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
  return [...mills.values()].filter(
    (m) => !CLOSED_MILLS[m.id] && (m.makes.some((x) => x !== 'lumber') || (m.capacity ?? 0) >= SMALLEST_MILL),
  )
}
