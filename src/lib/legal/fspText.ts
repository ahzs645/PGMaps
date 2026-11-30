/**
 * A forest stewardship plan as PGMaps keeps it (`packages/legal-rules/catalogue/fsp/bc.fsp.<id>.json`):
 * the plan's amendments as the FDU layer and the plan's own documents date them, and for an
 * amendment whose text is catalogued, the provisions PGMaps shows beside a block, each with its page
 * in the published PDF and short quotes transcribed word for word, as orders are (`orderText.ts`).
 *
 * The file speaks for the plan's text, never for a permit: the FDU layer says where a plan's units
 * lie, and which plan and amendment a permit relied on is the reviewer's record. No holder's,
 * licensee's or official's name and no licence number is kept. DOM-free.
 */
import { MAX_ORDER_QUOTE_CHARS } from './orderText'

/** A quote keeps under 125 characters, as an order's do. */
export const MAX_FSP_QUOTE_CHARS = MAX_ORDER_QUOTE_CHARS

/** What a provision is in the plan: the research behind the pilot kept these apart, never one "rule". */
export const FSP_PROVISION_KINDS = [
  'term',
  'application',
  'unit',
  'result-or-strategy',
  'measure',
  'stocking',
  'decision',
] as const
export type FspProvisionKind = (typeof FSP_PROVISION_KINDS)[number]

export interface FspProvision {
  /** The plan's own number: "6.2", "7.2.4", "4 FDU 3", "Approval". */
  id: string
  heading: string
  /** Page of the PDF, counted from 1 (not the plan's printed page number). */
  page: number
  kind: FspProvisionKind
  /** The plan's unit numbers the provision speaks for, or every unit. */
  fdus: number[] | 'all'
  /** The section of the law that requires it (FPPR s. 16, 17, 18), when one does. */
  implements?: { source: string; provision: string }
  /** From the shared vocabulary, `catalogue/topics.json`. */
  topics: string[]
  quotes: string[]
}

export interface FspDate {
  kind: 'decision' | 'start' | 'approval'
  value: string
  /** Where the date is read: the approval letter's page, or the layer and its field. */
  source: string
}

export interface FspDocument {
  role: string
  url: string
  pdfSha256: string
  pages: number
  read: string
  transcribedFrom: string
}

export type FspRevision =
  | { amendment: number; text: 'not-catalogued'; dates: FspDate[] }
  | { amendment: number; text: 'catalogued'; dates: FspDate[]; document: FspDocument; provisions: FspProvision[] }

export interface FspText {
  format: 'pgmaps-fsp-text/v1'
  fspId: string
  title: string
  transcribedOn: string
  notes?: string[]
  /** The layer's `FDU_ID` of each of the plan's units, by amendment: amendment 25's ids are not in unit order. */
  units: { fduId: number; unit: number; amendments: number[] }[]
  unitsSource: string
  revisions: FspRevision[]
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

export function parseFspText(raw: unknown): FspText {
  const o = raw as FspText
  const at = `FSP text ${o?.fspId ?? '?'}`
  if (o?.format !== 'pgmaps-fsp-text/v1') throw Error(`${at}: unknown format.`)
  if (!/^\d+$/.test(String(o.fspId))) throw Error(`${at}: fspId must be the plan's number.`)
  for (const key of ['title', 'transcribedOn', 'unitsSource'] as const)
    if (typeof o[key] !== 'string' || !o[key].trim()) throw Error(`${at}: ${key} is missing.`)
  const fduIds = new Set<number>()
  for (const u of o.units ?? []) {
    if (!Number.isInteger(u.fduId) || !Number.isInteger(u.unit) || !u.amendments?.length)
      throw Error(`${at}: a unit needs its FDU_ID, its number and the amendments it holds.`)
    if (fduIds.has(u.fduId)) throw Error(`${at}: FDU_ID ${u.fduId} appears twice.`)
    fduIds.add(u.fduId)
  }
  const numbers = new Set<number>()
  for (const r of o.revisions ?? []) {
    const rat = `${at} amendment ${r.amendment}`
    if (!Number.isInteger(r.amendment) || r.amendment < 0) throw Error(`${rat}: amendment must be a number.`)
    if (numbers.has(r.amendment)) throw Error(`${rat}: appears twice.`)
    numbers.add(r.amendment)
    for (const d of r.dates ?? [])
      if (!['decision', 'start', 'approval'].includes(d.kind) || !ISO.test(d.value) || !d.source?.trim())
        throw Error(`${rat}: a date needs its kind, an ISO day and where it was read.`)
    if (r.text === 'not-catalogued') continue
    if (r.text !== 'catalogued') throw Error(`${rat}: text is catalogued or not-catalogued.`)
    const doc = r.document
    if (!doc || !/^https:\/\//.test(doc.url) || !/^[0-9a-f]{64}$/.test(doc.pdfSha256) || !Number.isInteger(doc.pages))
      throw Error(`${rat}: a catalogued text needs its PDF, the PDF's SHA-256 and its page count.`)
    const ids = new Set<string>()
    for (const p of r.provisions ?? []) {
      const pat = `${rat} ${p.id}`
      if (ids.has(p.id)) throw Error(`${pat}: appears twice.`)
      ids.add(p.id)
      if (!Number.isInteger(p.page) || p.page < 1 || p.page > doc.pages) throw Error(`${pat}: page is not in the PDF.`)
      if (!FSP_PROVISION_KINDS.includes(p.kind)) throw Error(`${pat}: unknown kind ${p.kind}.`)
      if (p.fdus !== 'all' && (!Array.isArray(p.fdus) || !p.fdus.length || p.fdus.some((n) => !Number.isInteger(n))))
        throw Error(`${pat}: fdus is "all" or the plan's unit numbers.`)
      if (!p.topics?.length) throw Error(`${pat}: give at least one topic.`)
      if (!p.quotes?.length) throw Error(`${pat}: give at least one quote.`)
      for (const q of p.quotes)
        if (q.length > MAX_FSP_QUOTE_CHARS) throw Error(`${pat}: a quote is ${q.length} characters; keep it under 125.`)
    }
    if (!ids.size) throw Error(`${rat}: a catalogued text has no provisions.`)
  }
  if (!numbers.size) throw Error(`${at}: no amendments.`)
  return { ...o, fspId: String(o.fspId), revisions: [...o.revisions].sort((a, b) => a.amendment - b.amendment) }
}

/** The plan's unit number for a layer `FDU_ID`, as the file maps it; undefined when the file does not. */
export const fspUnitOf = (text: FspText, fduId: string | number | undefined) =>
  fduId === undefined ? undefined : text.units.find((u) => u.fduId === Number(fduId))?.unit

/** The page link a PDF viewer opens at: `#page=n`. */
export const fspPageUrl = (doc: FspDocument, page: number) => `${doc.url.replace(/#.*$/, '')}#page=${page}`

/** Whether a provision speaks for any of the given units (all of them when none is known). */
export const fspProvisionFor = (p: FspProvision, units: number[]) =>
  p.fdus === 'all' || !units.length || p.fdus.some((n) => units.includes(n))

/**
 * What the file can say about the amendment the reviewer states: its text, that its text is not
 * catalogued, or that the plan holds no such amendment as the file lists them. With none stated,
 * the catalogued texts are shown as the plan's, never as the permit's.
 */
export function fspStatedText(
  text: FspText,
  amendment: string | undefined,
): { state: 'unstated' } | { state: 'catalogued' | 'not-catalogued' | 'not-listed'; amendment: number } {
  const n = amendment === undefined || amendment.trim() === '' ? NaN : Number(amendment)
  if (!Number.isInteger(n)) return { state: 'unstated' }
  const r = text.revisions.find((x) => x.amendment === n)
  return { state: r ? (r.text === 'catalogued' ? 'catalogued' : 'not-catalogued') : 'not-listed', amendment: n }
}
