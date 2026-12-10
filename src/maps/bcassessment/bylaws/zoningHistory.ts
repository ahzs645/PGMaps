import rows from '../../../../packages/legal-rules/spatial/prince-george-zoning-amendments.json'
import { normalizePid } from './cityLayers'
import type { BylawLink } from './sources'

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
  basis: ZoningAmendment['matches'][number]['basis']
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
  if (amendment.number === '9446') return null // Use the exhibit geometry for this split-site rezoning.
  if (!/\brezon(?:e|ed|ing) from\b/i.test(amendment.purpose)) return null
  const targets = [...amendment.purpose.matchAll(/\bto\s+["“]?([A-Z]{1,3}\d{0,2}[a-z]?)\s*:/g)]
  return targets.length === 1 ? { amendment, zone: targets[0][1] } : null
}

export const AMENDMENT_YEARS = [...new Set(ZONING_AMENDMENTS.map(({ adopted }) => adopted.slice(0, 4)))]

export function mappedAmendmentPids(year: string, addressOnly = false): Set<string> {
  return new Set(
    ZONING_AMENDMENTS.flatMap(({ number, adopted, matches }) =>
      number !== '9446' && (year === 'all' || adopted.startsWith(year))
        ? matches.filter(({ basis }) => (basis === 'address') === addressOnly).map(({ pid }) => pid)
        : [],
    ),
  )
}

export function historicalNonconformingUse(amendment: ZoningAmendment) {
  return amendment.number === '8993'
    ? 'The City’s 2019 summary describes the earlier fourplex as legal non-conforming and records a rezoning for a duplex. Verify the use and permits since adoption.'
    : null
}

export function constructionTiming(yearBuilt: number | null, adopted: string) {
  if (!yearBuilt || !Number.isInteger(yearBuilt) || yearBuilt < 1800) return 'unknown'
  const adoptionYear = Number(adopted.slice(0, 4))
  return yearBuilt < adoptionYear ? 'earlier' : yearBuilt > adoptionYear ? 'later' : 'same-year'
}
