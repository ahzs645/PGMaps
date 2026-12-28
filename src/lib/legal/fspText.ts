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
  /** For a measure: the steps a reviewer can check, each read from the provision's own quotes. */
  cards?: FspCard[]
  /** For a stocking table: its rows, every value as printed. */
  table?: FspStockingTable
  /** Where the provision is printed in another document of the same amendment (its approval letter). */
  document?: FspDocument
}

/** One part of a card: PGMaps' plain reading and the quote of the provision it rests on (none for "no time set"). */
export interface FspCardPart {
  text: string
  quote: string | null
  /** Another provision of the same text whose quote it is: a branch whose actor only the section's opening names. */
  from?: string
}

/**
 * One step of a measure a reviewer can check: who does what, when, unless what, and the record that
 * would show it. The text is PGMaps' reading of the quotes, never the plan's words; the evidence is
 * what PGMaps would ask for. A card is never a finding: whether the step happened is the reviewer's record.
 */
export interface FspCard {
  id: string
  title: string
  trigger: FspCardPart
  actor: FspCardPart
  action: FspCardPart
  timing: FspCardPart
  exceptions: FspCardPart[]
  evidence: string[]
}

/** A stocking standards table: rows by biogeoclimatic zone, variant and site series. */
export interface FspStockingTable {
  title: string
  pages: number[]
  hasHeightOverBrush: boolean
  rows: FspStockingRow[]
}

export interface FspStockingRow {
  page: number
  zone: string
  variant: string
  siteSeries: string[]
  /** [species, minimum free growing height in m] as printed. */
  preferred: [string, string][]
  acceptable: [string, string][]
  /** Target stocking, preferred and acceptable (well-spaced stems/ha). */
  tss: string
  /** Minimum stocking, preferred and acceptable. */
  mssPa: string
  /** Minimum stocking, preferred. */
  mssP: string
  /** Minimum inter-tree distance (m). */
  mitd: string
  /** Tree height over brush (minimum %), where the table has the column. */
  htOverBrushPct?: string
}

export interface FspDate {
  /** `end` is the last day of the plan's term, as the document prints it. */
  kind: 'decision' | 'start' | 'approval' | 'end'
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

/** One thing an amendment changed, in PGMaps' words, resting on a printed quote. */
export interface FspChange {
  text: string
  quote: string
  page: number
  /** The amendment whose published PDF prints the quote. */
  in: number
  /** The provision of it with its own PDF, where the quote is there (an approval letter). */
  provision?: string
  /** Read by comparing the two published editions; the plan does not spell it out. */
  compared?: true
}

/**
 * One amendment of the plan. `amendment` is the FDU layer's number, except where a document cannot
 * be tied to one: it then carries its own number with `label`, the document's own name for it
 * ("the holder's consolidation ARA-015"), which is what is shown.
 */
export type FspRevision =
  | { amendment: number; label?: string; text: 'not-catalogued'; dates: FspDate[]; changes?: FspChange[] }
  | {
      amendment: number
      label?: string
      text: 'catalogued'
      dates: FspDate[]
      changes?: FspChange[]
      document: FspDocument
      provisions: FspProvision[]
    }

export interface FspText {
  format: 'pgmaps-fsp-text/v1'
  fspId: string
  title: string
  transcribedOn: string
  notes?: string[]
  /**
   * The layer's `FDU_ID` of each of the plan's units, by amendment (FSP 24's amendment 25 ids are not in
   * unit order). `unit` numbers them for the provisions' `fdus`; `label` is the plan's own name for a
   * unit where its units are not one series (FSP 109 numbers Merritt's and Lillooet's from 1 each).
   */
  units: { fduId: number; unit: number; label?: string; amendments: number[] }[]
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
      if (!['decision', 'start', 'approval', 'end'].includes(d.kind) || !ISO.test(d.value) || !d.source?.trim())
        throw Error(`${rat}: a date needs its kind, an ISO day and where it was read.`)
    for (const c of r.changes ?? []) {
      const doc = fspChangeDocument(o, c)
      if (!c.text?.trim() || c.text.length > 120 || !c.quote?.trim() || c.quote.length > MAX_FSP_QUOTE_CHARS)
        throw Error(`${rat}: a change needs PGMaps' words and a short quote.`)
      if (!doc || !Number.isInteger(c.page) || c.page < 1 || c.page > doc.pages)
        throw Error(`${rat}: a change needs a page of a catalogued PDF.`)
    }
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
      const own = p.document ?? doc
      if (
        p.document &&
        (!/^https:\/\//.test(own.url) || !/^[0-9a-f]{64}$/.test(own.pdfSha256) || !Number.isInteger(own.pages))
      )
        throw Error(`${pat}: its own document needs its PDF, the PDF's SHA-256 and its page count.`)
      if (!Number.isInteger(p.page) || p.page < 1 || p.page > own.pages) throw Error(`${pat}: page is not in the PDF.`)
      if (!FSP_PROVISION_KINDS.includes(p.kind)) throw Error(`${pat}: unknown kind ${p.kind}.`)
      if (p.fdus !== 'all' && (!Array.isArray(p.fdus) || !p.fdus.length || p.fdus.some((n) => !Number.isInteger(n))))
        throw Error(`${pat}: fdus is "all" or the plan's unit numbers.`)
      if (!p.topics?.length) throw Error(`${pat}: give at least one topic.`)
      if (!p.quotes?.length) throw Error(`${pat}: give at least one quote.`)
      for (const q of p.quotes)
        if (q.length > MAX_FSP_QUOTE_CHARS) throw Error(`${pat}: a quote is ${q.length} characters; keep it under 125.`)
      if (p.table) checkTable(p.table, pat, own.pages)
    }
    for (const p of r.provisions) checkCards(p, `${rat} ${p.id}`, r.provisions)
    if (!ids.size) throw Error(`${rat}: a catalogued text has no provisions.`)
  }
  if (!numbers.size) throw Error(`${at}: no amendments.`)
  return { ...o, fspId: String(o.fspId), revisions: [...o.revisions].sort((a, b) => a.amendment - b.amendment) }
}

function checkCards(p: FspProvision, at: string, all: FspProvision[]) {
  if (!p.cards) return
  if (p.kind !== 'measure') throw Error(`${at}: only a measure has cards.`)
  const ids = new Set<string>()
  const part = (x: FspCardPart | undefined, what: string, cat: string, quoteNeeded = true) => {
    if (!x || typeof x.text !== 'string' || !x.text.trim() || x.text.length > 200)
      throw Error(`${cat}: ${what} needs PGMaps' reading in 200 characters or fewer.`)
    if (x.quote === null && !quoteNeeded) return
    const source = x.from === undefined ? p : all.find((o) => o.id === x.from)
    if (typeof x.quote !== 'string' || !source?.quotes.includes(x.quote))
      throw Error(`${cat}: ${what} must rest on one of the provision's own quotes, or of the provision it names.`)
  }
  for (const c of p.cards) {
    const cat = `${at} card ${c.id}`
    if (!c.id || ids.has(c.id)) throw Error(`${cat}: a card id is missing or appears twice.`)
    ids.add(c.id)
    if (!c.title?.trim() || c.title.length > 90)
      throw Error(`${cat}: the title is missing or longer than 90 characters.`)
    part(c.trigger, 'its trigger', cat)
    // A provision may name no one: its actor is then PGMaps' statement of that, with no quote.
    part(c.actor, 'its actor', cat, false)
    part(c.action, 'its action', cat)
    part(c.timing, 'its timing', cat, false)
    for (const x of c.exceptions ?? []) part(x, 'an exception', cat)
    if (!c.evidence?.length || c.evidence.some((e) => !e.trim() || e.length > 140))
      throw Error(`${cat}: give the evidence that would show the step, each 140 characters or fewer.`)
  }
}

function checkTable(t: FspStockingTable, at: string, pages: number) {
  if (!t.title?.trim() || !t.pages?.length || t.pages.some((n) => !Number.isInteger(n) || n < 1 || n > pages))
    throw Error(`${at}: a table needs its title and its pages in the PDF.`)
  if (!t.rows?.length) throw Error(`${at}: a table has no rows.`)
  const text = (v: unknown) => typeof v === 'string' && v.trim() !== ''
  for (const [i, r] of t.rows.entries()) {
    const rat = `${at} row ${i + 1}`
    if (!t.pages.includes(r.page)) throw Error(`${rat}: its page is not one of the table's.`)
    if (!text(r.zone) || !text(r.variant) || !r.siteSeries?.length || !r.siteSeries.every(text))
      throw Error(`${rat}: zone, variant and site series are required.`)
    for (const list of [r.preferred, r.acceptable])
      if (!Array.isArray(list) || list.some((x) => !Array.isArray(x) || x.length !== 2 || !text(x[0]) || !text(x[1])))
        throw Error(`${rat}: species are [species, height] pairs as printed.`)
    if (!r.preferred.length) throw Error(`${rat}: a row has at least one preferred species.`)
    for (const k of ['tss', 'mssPa', 'mssP', 'mitd'] as const) if (!text(r[k])) throw Error(`${rat}: ${k} is missing.`)
    if (t.hasHeightOverBrush !== text(r.htOverBrushPct))
      throw Error(`${rat}: height over brush does not match the table.`)
  }
}

/** The rows of a stocking table for a biogeoclimatic variant ("SBS mk1"), every site series. */
export function stockingRowsFor(t: FspStockingTable, zone: string, variant: string) {
  return t.rows.filter((r) => r.zone === zone && r.variant === variant)
}

/** The table's variants, as "ZONE variant", in the order the table prints them. */
export function stockingVariants(t: FspStockingTable): string[] {
  return [...new Set(t.rows.map((r) => `${r.zone} ${r.variant}`))]
}

/** The plan's unit number for a layer `FDU_ID`, as the file maps it; undefined when the file does not. */
export const fspUnitOf = (text: FspText, fduId: string | number | undefined) =>
  fduId === undefined ? undefined : text.units.find((u) => u.fduId === Number(fduId))?.unit

/** The PDF that prints what an amendment changed. */
export function fspChangeDocument(text: FspText, c: FspChange): FspDocument | undefined {
  const r = text.revisions.find((x) => x.amendment === c.in)
  if (r?.text !== 'catalogued') return undefined
  return c.provision ? r.provisions.find((p) => p.id === c.provision)?.document : r.document
}

/** The document a provision is printed in: its own, else its amendment's. */
export const fspDocumentOf = (r: Extract<FspRevision, { text: 'catalogued' }>, p: FspProvision) =>
  p.document ?? r.document

/** How the plan names its unit `n`: its own label, else "FDU n". */
export const fspUnitLabel = (text: FspText, n: number) =>
  text.units.find((u) => u.unit === n && u.label)?.label ?? `FDU ${n}`

/** How an amendment is named: its document's own label, else "Amendment n". */
export const fspRevisionName = (r: FspRevision) => r.label ?? `Amendment ${r.amendment}`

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
