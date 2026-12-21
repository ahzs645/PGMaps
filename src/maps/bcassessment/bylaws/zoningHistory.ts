import rows from '../../../../packages/legal-rules/spatial/prince-george-zoning-amendments.json'
import { normalizePid } from './cityLayers'
import type { BylawLink } from './sources'
import { MAPPED_AMENDMENT_NUMBERS, ZONING_EXHIBITS } from './zoningInventory'

const bylaw = 'https://www.princegeorge.ca/sites/default/files/2026-12/BL7850_CONSOLIDATED_2026-11-30.pdf'
const statute = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/r15001_14'

export const AMENDMENT_INDEX: BylawLink = { label: 'Zoning Bylaw 7850 · List of Amendments', url: `${bylaw}#page=2` }
export const NONCONFORMING = {
  use: { label: 'Local Government Act § 528 · continued use', url: `${statute}#section528` },
  structure: { label: '§ 529 · structures and parking', url: `${statute}#section529` },
  expansion: { label: '§§ 530–532 · expansion, alteration and damage', url: `${statute}#section530` },
  contract: { label: '§ 533 · terminated land use contracts', url: `${statute}#section533` },
  contractSunset: { label: '§ 547 · June 30, 2024 termination', url: `${statute}#section547` },
  ownership: { label: '§ 534 · change of ownership or occupants', url: `${statute}#section534` },
  city: { label: 'Zoning Bylaw 7850 § 1.6.1 · lawful exceptions', url: `${bylaw}#page=36` },
}

export interface ZoningAmendment {
  number: string
  adopted: string
  page: number
  kind: string
  subject: string
  purpose: string
  sections: string
  matches: { pid: string; basis: 'legal-description' | 'published-pid' | 'address' }[]
}

interface ParcelAmendment {
  amendment: ZoningAmendment
  basis: ZoningAmendment['matches'][number]['basis'] | 'exhibit'
}

interface ParcelHistoryEvidence {
  amendment: string
  type:
    | 'Historical lawful non-conforming use'
    | 'Site-specific zoning provision'
    | 'Former temporary-use permit'
    | 'Legal description discrepancy · review required'
  detail: string
  sources: BylawLink[]
  documentedUse?: { use: string; period: string; continuity: string }
}

const councilDocument = (id: string, page: number) =>
  `https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=${id}#page=${page}`

const glendaleDescription: ParcelHistoryEvidence = {
  amendment: '9436',
  type: 'Legal description discrepancy · review required',
  detail:
    'Section 1(a) identifies District Lot 243. Appendix A identifies District Lot 2433 and shows the old Lot 8 split into two proposed lots. Both current lots in the split carry District Lot 2433 and zoning RT2. Confirm the parcel wording against the signed record.',
  sources: [
    { label: 'Bylaw 9436 § 1(a) · District Lot 243', url: councilDocument('28441', 1) },
    { label: 'Appendix A · District Lot 2433', url: councilDocument('28441', 3) },
    { label: 'Council minutes · final adoption', url: councilDocument('25286', 7) },
  ],
}

const evidenceByPid: Record<string, ParcelHistoryEvidence[]> = {
  '032592493': [glendaleDescription],
  '032592507': [glendaleDescription],
  '012625612': [
    {
      amendment: '8993',
      type: 'Historical lawful non-conforming use',
      detail:
        'The City’s 2019 summary describes the earlier fourplex as legal non-conforming and records a rezoning for a duplex. The location match is by civic address. Verify the legal parcel, use and permits since adoption.',
      documentedUse: {
        use: 'Fourplex',
        period: 'Described as legal non-conforming in the April 29, 2019 amendment register entry.',
        continuity: 'Later use and any discontinuance require dated records.',
      },
      sources: [{ label: 'City amendment register · Bylaw 8993', url: `${bylaw}#page=16` }],
    },
  ],
  '005235847': [
    {
      amendment: '9591',
      type: 'Historical lawful non-conforming use',
      detail:
        'City staff described two existing single-family dwellings and an animal boarding business as legal non-conforming before the May 2026 rezoning. Verify later permits, subdivision and use for current status.',
      documentedUse: {
        use: 'Two single-family dwellings and an animal boarding business',
        period: 'The May 2026 staff report identifies the uses as predating the zoning bylaw.',
        continuity: 'Check later subdivision and dated evidence of continuing or discontinued use.',
      },
      sources: [{ label: 'Council staff report · existing use', url: councilDocument('37217', 3) }],
    },
    {
      amendment: '9591',
      type: 'Site-specific zoning provision',
      detail:
        'Section 1(b) lists Lot 1, District Lot 4030, Plan 30943 as an exception to the AR1 limits on animal breeding and boarding and animal shelters.',
      sources: [{ label: 'Bylaw 9591 § 1(b)', url: councilDocument('37367', 1) }],
    },
    {
      amendment: '9591',
      type: 'Legal description discrepancy · review required',
      detail:
        'Section 1(a) says “Except Plan 30943.” Appendix A identifies Plan 30943 as the subject parcel and shows it split between AR1 and AR2, as does current City zoning GIS. Confirm the parcel wording against the signed record.',
      sources: [
        { label: 'Bylaw 9591 § 1(a)', url: councilDocument('37367', 1) },
        { label: 'Appendix A · subject parcel', url: councilDocument('37367', 3) },
        { label: 'Council minutes · final adoption', url: councilDocument('37910', 7) },
      ],
    },
  ],
  '012951731': [
    {
      amendment: '9139',
      type: 'Former temporary-use permit',
      detail:
        'The City report records temporary use permit TU000045 for cannabis retail at 421 George Street, issued April 9, 2019, with a stated expiry of April 9, 2022. Council rezoned the site to C1c in December 2020 to accommodate that use. Any current licence needs its own record.',
      sources: [
        { label: 'Council staff report · temporary use permit', url: councilDocument('6127', 2) },
        { label: 'Bylaw 9139 § 1(a)', url: councilDocument('6596', 1) },
      ],
    },
  ],
}

export function parcelHistoryEvidence(rawPid: string | null): ParcelHistoryEvidence[] {
  return evidenceByPid[normalizePid(rawPid) ?? ''] ?? []
}

export const ZONING_AMENDMENTS = rows as ZoningAmendment[]
const byPid = new Map<string, ParcelAmendment[]>()
for (const amendment of ZONING_AMENDMENTS) {
  for (const match of amendment.matches) {
    const entries = byPid.get(match.pid) ?? []
    entries.push({ amendment, basis: match.basis })
    byPid.set(match.pid, entries)
  }
}

export function parcelAmendments(rawPid: string | null): ParcelAmendment[] {
  return byPid.get(normalizePid(rawPid) ?? '') ?? []
}

export function amendmentLink(amendment: ZoningAmendment): BylawLink {
  return { label: `Bylaw ${amendment.number} · amendment register`, url: `${bylaw}#page=${amendment.page}` }
}

export function latestZoningAmendment(rawPid: string | null) {
  const record = parcelAmendments(rawPid).find(({ amendment }) => /Schedule\s+["“]?A\b/i.test(amendment.sections))
  if (record?.basis !== 'legal-description') return null
  const { amendment } = record
  if (MAPPED_AMENDMENT_NUMBERS.has(amendment.number)) return null
  if (!/\brezon(?:e|ed|ing) from\b/i.test(amendment.purpose)) return null
  const targets = [...amendment.purpose.matchAll(/\bto\s+["“]?([A-Z]{1,3}\d{0,2}[a-z]?)\s*:/g)]
  return targets.length === 1 ? { amendment, zone: targets[0][1] } : null
}

export const AMENDMENT_YEARS = [...new Set(ZONING_AMENDMENTS.map(({ adopted }) => adopted.slice(0, 4)))]

export function mappedAmendmentPids(year: string, addressOnly = false): Set<string> {
  return new Set(
    ZONING_AMENDMENTS.flatMap(({ number, adopted, matches }) =>
      !MAPPED_AMENDMENT_NUMBERS.has(number) && (year === 'all' || adopted.startsWith(year))
        ? matches.filter(({ basis }) => (basis === 'address') === addressOnly).map(({ pid }) => pid)
        : [],
    ),
  )
}

export function amendmentsOnExhibits(pid: string | null, numbers: string[]) {
  const entries: ParcelAmendment[] = parcelAmendments(pid).map((entry) => ({ ...entry }))
  const measured = new Set(numbers)
  for (const amendment of ZONING_AMENDMENTS) {
    if (!measured.has(amendment.number)) continue
    const entry = entries.find((item) => item.amendment.number === amendment.number)
    if (entry) entry.basis = 'exhibit'
    else entries.push({ amendment, basis: 'exhibit' })
  }
  return entries.sort((a, b) => b.amendment.adopted.localeCompare(a.amendment.adopted))
}

export function originalExhibitLink(number: string): BylawLink | undefined {
  const exhibit = ZONING_EXHIBITS.find((entry) => entry.number === number)
  return exhibit && { label: 'Original rezoning exhibit', url: exhibit.source }
}

export function constructionTiming(yearBuilt: number | null, adopted: string) {
  if (!yearBuilt || !Number.isInteger(yearBuilt) || yearBuilt < 1800) return 'unknown'
  const adoptionYear = Number(adopted.slice(0, 4))
  return yearBuilt < adoptionYear ? 'earlier' : yearBuilt > adoptionYear ? 'later' : 'same-year'
}

export const basisLabel = {
  'legal-description': 'Legal description match',
  'published-pid': 'Published PID match',
  address: 'Civic address match · verify the legal parcel',
  exhibit: 'Published exhibit overlaps the selected parcel',
}
export const timingLabel = {
  earlier: 'Assessment construction year predates adoption.',
  later: 'Assessment construction year follows adoption.',
  'same-year': 'Assessment construction year is the adoption year. The sequence needs dated records.',
  unknown: 'Assessment construction year unavailable.',
}
