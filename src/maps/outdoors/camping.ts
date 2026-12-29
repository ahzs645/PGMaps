/**
 * Overnight camping evidence for the outdoors planner and PGMaps Field (docs/outdoors-planner-layers.md,
 * **Camping**): BC's recreation sites, and what the public records say about one spot.
 *
 * It reports what a record says and never decides that camping is allowed. A closure notice is quoted,
 * because the field also holds partial and seasonal notices; "nothing found" is not permission; and a
 * record that could not be read is said, never taken as nothing found.
 *
 * The idea of separating evidence from a verdict, with "unknown" as an answer, follows Open Outdoor's
 * camping evaluator (Apache-2.0); no code is taken from it. The operator's name and telephone numbers
 * the recreation layer carries are never asked for. Pure: `fetch` is passed in.
 */
import { LAYERS } from '@/lib/forestry/openGround/layers'
import { ringFilter, wfsRead, type Fetch } from '@/lib/forestry/wfsReads'
import { haversineKm } from '@/lib/geo'

export const REC_SITE_LAYER = 'WHSE_FOREST_TENURE.FTEN_REC_SITE_POINTS_SVW'
const STRUCTURES = Array.from({ length: 10 }, (_, i) => `STRUCTURE_DESC${i + 1}`)
const ACTIVITIES = [1, 2, 3].map((i) => `ACTIVITY_DESC${i}`)
const ACCESS = [1, 2, 3].flatMap((i) => [`ACCESS_DESC${i}`, `SUB_ACCESS_DESC${i}`])
export const CAMP_SITE_FIELDS = [
  'FOREST_FILE_ID',
  'PROJECT_NAME',
  'SITE_LOCATION',
  'NUM_CAMP_SITES',
  'MAINTAIN_STD_DESC',
  'CLOSURE_DESCRIPTION',
  'PROJECT_DESCRIPTION',
  'DRIVING_DIRECTIONS',
  ...ACTIVITIES,
  ...ACCESS,
  ...STRUCTURES,
]

export type CampStatus =
  | 'closure'
  | 'no-overnight'
  | 'permission'
  | 'permit'
  | 'campsites'
  | 'unlisted'
  | 'nothing-found'
  | 'unknown'

export const CAMP_STATUS_LABELS: Record<CampStatus, string> = {
  closure: 'Closure notice posted',
  'no-overnight': 'No overnight camping',
  permission: 'Permission needed',
  permit: 'Park rules and permits apply',
  campsites: 'Campsites listed',
  unlisted: 'No campsites listed',
  'nothing-found': 'No restriction found',
  unknown: 'Not known',
}

/** The statuses a recreation site can have, in legend order. */
export const SITE_STATUSES = ['campsites', 'closure', 'no-overnight', 'unlisted'] as const
export type SiteStatus = (typeof SITE_STATUSES)[number]
export const SITE_STATUS_COLORS: Record<SiteStatus, string> = {
  campsites: '#22a06b',
  closure: '#dc2626',
  'no-overnight': '#64748b',
  unlisted: '#d6a94a',
}
export const SITE_COLOR = [
  'match',
  ['get', 'status'],
  ...Object.entries(SITE_STATUS_COLORS).flat(),
  SITE_STATUS_COLORS.unlisted,
]

export interface CampSiteProperties {
  id: string
  name: string
  status: SiteStatus
  sites: number
  near: string | null
  /** The closure notice as written, without its markup. */
  notice: string | null
  maintained: string | null
  access: string | null
  facilities: string | null
  activities: string | null
  /** Sentences of the site's own description about staying: fees, reservations, permits, overnight use. */
  rules: string | null
  directions: string | null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
/** The registry's HTML as one line of text. */
export function plainText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#39|[a-z]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim()
}
const titled = (value: string) =>
  value === value.toUpperCase() ? value.toLowerCase().replace(/(^|[\s(/.-])\p{L}/gu, (c) => c.toUpperCase()) : value
const listed = (row: Record<string, unknown>, columns: readonly string[]) => [
  ...new Set(columns.map((column) => plainText(row[column])).filter(Boolean)),
]
const clip = (value: string, max: number) =>
  value.length > max ? value.slice(0, Math.max(value.lastIndexOf(' ', max), 1)).trimEnd() + '…' : value

const ABOUT_STAYING =
  /\b(fees?|reserv(?:e|ed|ation|ations)|permits?|overnight|no camping|camping is|day[- ]?use|maximum stay|\d+[- ]day)\b/i
const NO_OVERNIGHT =
  /\b(no (?:overnight )?camping|no overnight|not (?:permitted|allowed) (?:to camp|overnight)|day[- ]?use[- ]only|camping is (?:not|prohibited))\b/i

/** One recreation site as the map and its card use it; `null` for a record without a name. */
export function readCampSite(row: Record<string, unknown>, index = 0): CampSiteProperties | null {
  const name = titled(plainText(row.PROJECT_NAME))
  if (!name) return null
  const sites = Math.max(0, Number(row.NUM_CAMP_SITES) || 0)
  const closure = plainText(row.CLOSURE_DESCRIPTION)
  // Some records hold a lone full stop where a notice was cleared.
  const notice = /\p{L}/u.test(closure) ? closure : null
  const about = plainText(row.PROJECT_DESCRIPTION)
  const rules = about
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => ABOUT_STAYING.test(sentence))
    .slice(0, 3)
    .join(' ')
  // A site with campsites can still bar camping in one part of it; its sentence is quoted, not applied to all.
  const status: SiteStatus = notice
    ? 'closure'
    : sites > 0
      ? 'campsites'
      : NO_OVERNIGHT.test(about)
        ? 'no-overnight'
        : 'unlisted'
  const near = titled(plainText(row.SITE_LOCATION))
  const facilities = listed(row, STRUCTURES).filter((s) => !/^(sign|gate|culvert|barrier|fencing|safety)/i.test(s))
  return {
    id: 'site-' + (plainText(row.FOREST_FILE_ID) || index),
    name,
    status,
    sites,
    near: near || null,
    notice: notice && clip(notice, 600),
    maintained: plainText(row.MAINTAIN_STD_DESC) || null,
    access: listed(row, ACCESS).join(' · ') || null,
    facilities: facilities.join(', ') || null,
    activities: listed(row, ACTIVITIES).join(', ') || null,
    rules: rules ? clip(rules, 500) : null,
    directions: clip(plainText(row.DRIVING_DIRECTIONS), 500) || null,
  }
}

const sitesText = (sites: number) => `${sites} campsite${sites === 1 ? '' : 's'}`

/** One line for a list: "22 campsites · near Skookumchuck · closure notice". */
export function campSiteLine(site: Pick<CampSiteProperties, 'sites' | 'near' | 'status'>): string {
  return [
    site.sites ? sitesText(site.sites) : site.status === 'no-overnight' ? 'Day use' : 'No campsites listed',
    site.near && `near ${site.near}`,
    site.status === 'closure' && 'closure notice',
  ]
    .filter(Boolean)
    .join(' · ')
}

export const CAMP_CAUTION =
  'From the province’s recreation site records, which give no date for each site. Check the site’s page and notices posted there.'

/** The card a site opens: its status first, then what the record says, in its own words where they are rules. */
export function describeCampSite(
  site: Partial<CampSiteProperties>,
  { brief = false }: { brief?: boolean } = {},
): { title: string; lines: string[]; caution: string } {
  const lines = [
    [
      CAMP_STATUS_LABELS[site.status ?? 'unknown'],
      site.sites && site.status !== 'campsites' ? sitesText(site.sites) : '',
      site.status === 'campsites' && site.sites ? String(site.sites) : '',
    ]
      .filter(Boolean)
      .join(': '),
    site.notice && `“${brief ? clip(site.notice, 140) : site.notice}”`,
    site.near && `Near ${site.near}`,
  ]
  if (!brief)
    lines.push(
      site.access && `Access: ${site.access}`,
      site.facilities && `Facilities: ${site.facilities}`,
      site.activities && `Activities: ${site.activities}`,
      site.maintained,
      site.rules && `About staying: “${site.rules}”`,
      site.directions && `Directions: “${site.directions}”`,
    )
  return {
    title: site.name ? `${site.name} recreation site` : 'Recreation site',
    lines: lines.filter((line): line is string => !!line),
    caution: CAMP_CAUTION,
  }
}

// ---------------------------------------------------------------------------
// One spot

export type CampFindingId = 'restriction' | 'land' | 'first-nations' | 'park' | 'site' | 'fire'
export interface CampFinding {
  id: CampFindingId
  label: string
  /** `found` bears on camping; `clear` was read and holds nothing here; `failed` was not read. */
  state: 'found' | 'clear' | 'failed'
  detail: string
  /** Who keeps the record. */
  source: string
  url?: string
}
export interface CampCheck {
  status: CampStatus
  headline: string
  findings: CampFinding[]
  /** When the records were read; the layers carry no date of their own for a spot. */
  readAt: string
  point: [number, number]
}

/** Records this close to the spot count: a pin and a parcel line are both good to tens of metres. */
export const CAMP_CHECK_METRES = 50
export const NEAR_SITE_METRES = 300
export const CROWN_CAMPING_URL =
  'https://www2.gov.bc.ca/gov/content/industry/crown-land-water/crown-land/crown-land-uses/recreation-outdoor-use'
export const BC_PARKS_URL = 'https://bcparks.ca/'
export const FIRE_BANS_URL =
  'https://www2.gov.bc.ca/gov/content/safety/wildfire-status/prevention/fire-bans-and-restrictions'

/** A square ring reaching `metres` each way from the point. */
export function squareRound([lng, lat]: readonly [number, number], metres: number): [number, number][] {
  const dLat = metres / 111_195
  const dLng = dLat / Math.cos((lat * Math.PI) / 180)
  return [
    [lng - dLng, lat - dLat],
    [lng + dLng, lat - dLat],
    [lng + dLng, lat + dLat],
    [lng - dLng, lat + dLat],
    [lng - dLng, lat - dLat],
  ]
}

interface SpotSource {
  layer: string
  geometry: string
  fields: string[]
}
const planned = (id: 'private' | 'parks' | 'reserves'): SpotSource[] =>
  LAYERS.find((layer) => layer.id === id)!.sources.map(({ layer, geometry, name }) => ({
    layer,
    geometry,
    fields: name ? [name] : [],
  }))
const PARCELS: SpotSource[] = planned('private').map((s) => ({ ...s, fields: ['OWNER_TYPE'] }))
const PARKS = planned('parks')
const NATIONS: SpotSource[] = [
  ...planned('reserves'),
  { layer: 'WHSE_LEGAL_ADMIN_BOUNDARIES.FNT_TREATY_LAND_SP', geometry: 'GEOMETRY', fields: ['FIRST_NATION_NAME'] },
]
const RESTRICTED: SpotSource = {
  layer: 'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_RESTRICTED_AREAS_SP',
  geometry: 'SHAPE',
  fields: ['NAME', 'ACCESS_STATUS_EFFECTIVE_DATE', 'BULLETIN_URL'],
}
const BANS: SpotSource = {
  layer: 'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_BANS_AND_PROHIBITIONS_SP',
  geometry: 'SHAPE',
  fields: ['TYPE', 'ACCESS_PROHIBITION_DESCRIPTION', 'ACCESS_STATUS_EFFECTIVE_DATE', 'BULLETIN_URL'],
}

const day = (value: unknown) => /^\d{4}-\d\d-\d\d/.exec(plainText(value))?.[0]
const govUrl = (value: unknown) => {
  const url = plainText(value)
  return /^https:\/\/([a-z0-9-]+\.)*gov\.bc\.ca\//i.test(url) ? url : undefined
}

/**
 * Asks the public records about one spot. Every record is asked on its own, so one that fails leaves
 * the others standing. This sends the spot to DataBC: a page asks only when the person does.
 */
export async function checkCampSpot(
  point: readonly [number, number],
  { fetch, signal, now = () => new Date() }: { fetch: Fetch; signal?: AbortSignal; now?: () => Date },
): Promise<CampCheck> {
  const ask = async (source: SpotSource, metres = CAMP_CHECK_METRES) => {
    const { features } = await wfsRead({
      fetch,
      signal,
      layer: 'pub:' + source.layer,
      filter: ringFilter(source.geometry, squareRound(point, metres)),
      propertyName: source.fields.join(','),
      sortBy: '',
      cap: 50,
      pageSize: 50,
    })
    return features
  }
  const all = async (sources: readonly SpotSource[]) => (await Promise.all(sources.map((s) => ask(s)))).flat()
  const finding = async (
    base: Pick<CampFinding, 'id' | 'label' | 'source'>,
    read: () => Promise<Omit<CampFinding, 'id' | 'label' | 'source'>>,
  ): Promise<CampFinding> => {
    try {
      return { ...base, ...(await read()) }
    } catch (error) {
      if (signal?.aborted) throw error
      return { ...base, state: 'failed', detail: 'Could not be read. Try again with a connection.' }
    }
  }
  let site: { properties: CampSiteProperties; metres: number } | undefined
  const findings = await Promise.all([
    finding({ id: 'restriction', label: 'Area restriction', source: 'BC Wildfire Service' }, async () => {
      const [first] = await ask(RESTRICTED)
      if (!first) return { state: 'clear', detail: 'No wildfire area restriction here.' }
      const p = first.properties
      const since = day(p.ACCESS_STATUS_EFFECTIVE_DATE)
      return {
        state: 'found',
        detail: [plainText(p.NAME) || 'Area restriction', since && 'since ' + since].filter(Boolean).join(', ') + '.',
        url: govUrl(p.BULLETIN_URL),
      }
    }),
    finding({ id: 'land', label: 'Land ownership', source: 'ParcelMap BC' }, async () => {
      const owners = [...new Set((await all(PARCELS)).map((f) => plainText(f.properties.OWNER_TYPE)).filter(Boolean))]
      const others = owners.filter((owner) => !/provincial/i.test(owner))
      if (others.length)
        return {
          state: 'found',
          detail: `A surveyed parcel here is recorded as ${others.join(', ')}. Ask the owner before you camp.`,
        }
      return {
        state: 'clear',
        detail: owners.length
          ? 'The surveyed parcel here is recorded as provincial Crown land.'
          : 'No surveyed parcel here, as on most Crown land.',
      }
    }),
    finding(
      { id: 'first-nations', label: 'First Nations land', source: 'Canada Lands Survey and BC treaty records' },
      async () => {
        const rows = await all(NATIONS)
        const names = [
          ...new Set(
            rows
              .map((f) => titled(plainText(f.properties.ENGLISH_NAME ?? f.properties.FIRST_NATION_NAME)))
              .filter(Boolean),
          ),
        ]
        return rows.length
          ? {
              state: 'found',
              detail: `On or beside ${names.join(', ') || 'reserve or treaty land'}. Ask the First Nation first.`,
            }
          : { state: 'clear', detail: 'No reserve or treaty settlement land here.' }
      },
    ),
    finding({ id: 'park', label: 'Park or protected area', source: 'BC Parks and Parks Canada records' }, async () => {
      const rows = await all(PARKS)
      const names = [
        ...new Set(
          rows
            .map((f) =>
              titled(
                plainText(
                  f.properties.PROTECTED_LANDS_NAME ?? f.properties.CONSERVANCY_AREA_NAME ?? f.properties.ENGLISH_NAME,
                ),
              ),
            )
            .filter(Boolean),
        ),
      ]
      return rows.length
        ? {
            state: 'found',
            detail: `In or beside ${names.join(', ') || 'a protected area'}. Its own camping rules, permits and fees apply.`,
            url: BC_PARKS_URL,
          }
        : { state: 'clear', detail: 'No provincial or national park, conservancy or protected area here.' }
    }),
    finding({ id: 'site', label: 'Recreation site', source: 'Recreation Sites and Trails BC' }, async () => {
      const rows = await ask(
        { layer: REC_SITE_LAYER, geometry: 'GEOMETRY', fields: [...CAMP_SITE_FIELDS, 'GEOMETRY'] },
        NEAR_SITE_METRES,
      )
      const near = rows
        .flatMap((f, i) => {
          const properties = readCampSite(f.properties, i)
          if (!properties || f.geometry?.type !== 'Point') return []
          const [lng, lat] = f.geometry.coordinates
          return [{ properties, metres: haversineKm(point[1], point[0], lat, lng) * 1000 }]
        })
        .sort((a, b) => a.metres - b.metres)
      site = near[0]
      if (!site) return { state: 'clear', detail: `No recreation site within ${NEAR_SITE_METRES} m.` }
      const { title, lines } = describeCampSite(site.properties, { brief: true })
      return { state: 'found', detail: `${title}, ${Math.round(site.metres)} m away. ${lines.join('. ')}` }
    }),
    finding({ id: 'fire', label: 'Fire bans', source: 'BC Wildfire Service' }, async () => {
      const rows = await ask(BANS)
      if (!rows.length)
        return {
          state: 'clear',
          detail: 'No provincial fire ban here. A municipality can set its own.',
          url: FIRE_BANS_URL,
        }
      const said = [
        ...new Set(
          rows.map((f) => plainText(f.properties.ACCESS_PROHIBITION_DESCRIPTION) || plainText(f.properties.TYPE)),
        ),
      ].filter(Boolean)
      return { state: 'found', detail: said.join('; ') || 'A fire ban is in force.', url: FIRE_BANS_URL }
    }),
  ])
  const { status, headline } = campVerdict(findings, site?.properties)
  return { status, headline, findings, readAt: now().toISOString(), point: [point[0], point[1]] }
}

/** The strictest thing found names the answer; a record that failed keeps it from reading as clear. */
export function campVerdict(
  findings: readonly CampFinding[],
  site?: CampSiteProperties,
): { status: CampStatus; headline: string } {
  const found = (id: CampFindingId) => findings.some((f) => f.id === id && f.state === 'found')
  if (found('restriction'))
    return { status: 'closure', headline: 'An area restriction covers this spot. Do not enter it.' }
  if (found('land') || found('first-nations'))
    return { status: 'permission', headline: 'Someone else’s land, or right beside it. You need their permission.' }
  if (found('park')) return { status: 'permit', headline: 'Park land. Its camping rules, permits and fees apply.' }
  if (site) {
    if (site.status === 'closure')
      return { status: 'closure', headline: `${site.name} has a closure notice. Read it before you go.` }
    if (site.status === 'no-overnight')
      return { status: 'no-overnight', headline: `${site.name} is described as day use.` }
    const failed = findings.some((f) => f.state === 'failed')
    if (!failed)
      return site.status === 'campsites'
        ? { status: 'campsites', headline: `${site.name} lists ${sitesText(site.sites)}.` }
        : { status: 'unlisted', headline: `${site.name} lists no campsites. Ask before planning a night there.` }
  }
  if (findings.some((f) => f.state === 'failed'))
    return { status: 'unknown', headline: 'Some records could not be read, so this is not known yet.' }
  return {
    status: 'nothing-found',
    headline: 'No closure, private land, reserve or park found here. That is not permission: check Crown land rules.',
  }
}
