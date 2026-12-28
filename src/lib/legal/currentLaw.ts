/**
 * What a current-law check reads and what it confirms (`scripts/legal-rules/check-current-law.ts`,
 * record `packages/legal-rules/catalogue/current-checks.json`, applied by `releaseWindow`).
 *
 * A current release rests on the statutes and regulations it cites, section by section, and on the
 * orders it cites, whole. A check confirms a release on its day only when every one of those still
 * prints what the release was read from: each cited section's text equal to the stored text, no
 * change to a cited section listed in the point-in-time record since the release's window ended,
 * and each order's signed PDF the same file as at its last check. Anything not read, changed or
 * not catalogued leaves the release unconfirmed, with the reason. Policy and letters are context,
 * never what a release rests on, so they are listed and never checked. DOM-free and network-free.
 */
import type { Pack } from '../../../packages/legal-rules/src/contract'
import {
  REPEALED,
  UNSIGNED_SCAN,
  windowOf,
  type CheckedSource,
  type CurrentCheck,
  type CurrentChecks,
  type EndedPart,
} from '../../../packages/legal-rules/src/currentChecks'
import { parseProvision } from './provisions'
import { exceptionKey, quotesFor, type RuleQuotesFile } from './ruleQuotes'

export interface CatalogueEntry {
  id: string
  url: string
  kind: string
  title?: string
  civix?: unknown
}

/** Suggested order of work only. A release is never confirmed by this projection. */
export const prioritySources = ['bc.fppr', 'bc.frpa', 'bc.forest-act', 'bc.wlppr', 'bc.pmfla'] as const

export function refreshPlan(packs: readonly Pack[], catalogue: readonly CatalogueEntry[], quotes: RuleQuotesFile) {
  const priority = new Set<string>(prioritySources)
  const sources = new Map<
    string,
    { id: string; url: string; group: string; releases: string[]; sections: Set<string> }
  >()
  const releases = packs.map((pack) => {
    const { statutes, orders, uncatalogued } = releaseSources(pack, catalogue, quotes)
    const key = pack.id + '@' + pack.version
    const required = [...statutes.keys(), ...orders]
    for (const id of required) {
      const row = sources.get(id) ?? {
        id,
        url: catalogue.find((c) => c.id === id)!.url,
        group: orders.has(id) ? 'order' : 'legislation',
        releases: [],
        sections: new Set<string>(),
      }
      row.releases.push(key)
      for (const s of statutes.get(id) ?? []) row.sections.add(s)
      sources.set(id, row)
    }
    return {
      key,
      rules: pack.rules.length,
      required,
      uncatalogued,
      priorityOnly: !!required.length && !uncatalogued.length && required.every((id) => priority.has(id)),
    }
  })
  return {
    prioritySources,
    priorityRules: releases.filter((r) => r.priorityOnly).reduce((n, r) => n + r.rules, 0),
    releases,
    sources: [...sources.values()].map((row) => ({ ...row, sections: sorted(row.sections) })),
  }
}

/** What the reading helper (`current_law_source.py`) reports for one source. */
export type SourceReading =
  | {
      printedCurrentTo: string | null
      xmlSha256: string
      pointInTimeSha256: string
      sections: Record<
        string,
        { live: string | null; stored: string | null; repealed?: boolean; repealedParts?: string[] }
      >
      pointInTimeChanges: Record<string, string[]>
    }
  | {
      url: string
      pdfSha256: string
      bytes: number
      textLayer: boolean
      quotes: number
      quotesFound: number
      missing: string[]
    }
  | { error: string }

/** Every section of the source: a source cited only as a whole, or by provisions the parser cannot read. */
export const WHOLE_SOURCE = '*'

/**
 * The current release of each instrument `entries` lists (the profile's lines, each current release
 * first, then its dated releases). Only these are checked: a dated release reads a past text.
 */
export function currentReleases(packs: readonly Pack[], entries: readonly string[]): Pack[] {
  const firsts = new Map<string, string>()
  for (const key of entries) {
    const instrument = key.slice(0, key.lastIndexOf('@'))
    if (!firsts.has(instrument)) firsts.set(instrument, key)
  }
  return [...firsts.values()].map((key) => {
    const pack = packs.find((p) => `${p.id}@${p.version}` === key)
    if (!pack) throw Error(`The profile lists ${key}, which is not in the library.`)
    if (pack.historical) throw Error(`The profile lists dated release ${key} as an instrument's current release.`)
    return pack
  })
}

/** What a release rests on, by catalogue id: statutes and regulations with the sections cited, orders, context. */
export function releaseSources(pack: Pack, catalogue: readonly CatalogueEntry[], quotes: RuleQuotesFile) {
  // A guidance document may reuse the signed order's URL (Prince George TSA).
  // Resolving that URL to the guidance would silently skip the binding source.
  const byUrl = new Map<string, CatalogueEntry>()
  for (const c of catalogue) {
    const existing = byUrl.get(c.url)
    if (!existing || existing.kind === 'guidance') byUrl.set(c.url, c)
  }
  const byId = new Map(catalogue.map((c) => [c.id, c]))
  const statutes = new Map<string, Set<string>>()
  const orders = new Set<string>()
  const context = new Set<string>()
  const uncatalogued: string[] = []
  const local = new Map<string, CatalogueEntry>()
  for (const s of pack.sources) {
    const entry = byUrl.get(s.url)
    if (!entry) {
      uncatalogued.push(s.url)
      continue
    }
    local.set(s.id, entry)
    if (entry.civix) statutes.set(entry.id, statutes.get(entry.id) ?? new Set())
    else if (entry.kind === 'guidance') context.add(entry.id)
    else orders.add(entry.id)
  }
  const cite = (sourceId: string | undefined, provision: string) => {
    if (!sourceId || !byId.get(sourceId)?.civix) return
    for (const ref of parseProvision(provision, sourceId)) {
      if (ref.kind !== 'section') continue
      const id = ref.source ?? sourceId
      if (!byId.get(id)?.civix) continue
      const set = statutes.get(id) ?? new Set<string>()
      set.add(ref.section)
      statutes.set(id, set)
    }
  }
  for (const r of pack.rules) {
    cite(local.get(r.source)?.id, r.provision)
    for (const x of r.exceptions ?? []) cite(local.get(x.source)?.id, x.provision)
    for (const key of [r.id, ...(r.exceptions ?? []).map((x) => exceptionKey(r.id, x.id))])
      for (const q of quotesFor(quotes, pack.id, key, pack.version)) cite(q.source, q.provision)
  }
  for (const [id, set] of statutes) if (!set.size) statutes.set(id, new Set([WHOLE_SOURCE]))
  return { statutes, orders, context, uncatalogued }
}

/** Whether a citation's "(1)(b)" or "(2)–(4)" names a repealed "(1)" or "(3)", or a paragraph inside it. */
function namesPart(sub: string, part: string): boolean {
  if (sub.startsWith(part)) return true
  const range = sub.match(/^\((\d+)\)\s*[–-]\s*\((\d+)\)/)
  const n = Number(part.match(/^\((\d+)\)$/)?.[1])
  return !!range && n >= Number(range[1]) && n <= Number(range[2])
}

/**
 * The rules of a release that rest on a section, or on one `part` of it ("(2)(a)"), by their own
 * provision or quotes. An exception's law is not the rule's, and a rule citing a whole section does
 * not rest on one part of it.
 */
function rulesOn(
  pack: Pack,
  catalogue: readonly CatalogueEntry[],
  quotes: RuleQuotesFile,
  source: string,
  section: string,
  part?: string,
): string[] {
  const own = new Set(
    pack.sources.filter((s) => catalogue.some((c) => c.id === source && c.url === s.url)).map((s) => s.id),
  )
  return pack.rules
    .filter((r) =>
      [
        { source: own.has(r.source) ? source : '', provision: r.provision },
        ...quotesFor(quotes, pack.id, r.id, pack.version),
      ].some((c) =>
        parseProvision(c.provision, c.source).some(
          (ref) =>
            ref.kind === 'section' &&
            ref.source === source &&
            ref.section === section &&
            (!part || namesPart(ref.sub, part)),
        ),
      ),
    )
    .map((r) => r.id)
}

const isError = (r: SourceReading | undefined): r is { error: string } | undefined => !r || 'error' in r
const sorted = (s: Iterable<string>) => [...s].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

/** The order's file as recorded at its most recent earlier check, if any. */
function lastOrderFile(id: string, previous: CurrentChecks) {
  for (let i = previous.checks.length - 1; i >= 0; i--) {
    const s = previous.checks[i].sources[id]
    if (s && 'pdfSha256' in s) return { on: previous.checks[i].on, sha: s.pdfSha256 }
  }
  return null
}

/**
 * The check of `on`: what each source printed and, for each current release whose window ends before
 * `on`, whether every source it rests on is unchanged. A release confirmed here covers `on`.
 */
export function decideCheck(input: {
  on: string
  releases: readonly Pack[]
  catalogue: readonly CatalogueEntry[]
  quotes: RuleQuotesFile
  readings: Record<string, SourceReading>
  previous: CurrentChecks
  /** Scanned orders the owner confirms are in place (`assumed-current.json`): taken while the PDF is the same file. */
  acceptedOrders?: readonly string[]
  scanProof?: {
    source: string
    url: string
    pdfSha256: string
    transcriptionSha256: string
    reviewSha256: string
    reviewedOn: string
  }
}): CurrentCheck {
  const { on, catalogue, quotes, readings, previous } = input
  const sources: Record<string, CheckedSource> = {}
  const context = new Set<string>()
  const results: CurrentCheck['releases'] = {}
  const sectionsKept = new Map<string, Set<string>>()
  /** Every source a checked release rests on, read or not: each is recorded. */
  const asked = new Set<string>()
  const accepted = new Set<string>()
  const scans = new Map<string, { transcriptionSha256: string; reviewSha256: string; reviewedOn: string }>()
  for (const pack of input.releases) {
    const since = windowOf(pack, previous).through
    if (since >= on) continue
    const why: string[] = []
    const ended: EndedPart[] = []
    const rests = releaseSources(pack, catalogue, quotes)
    if (!rests.statutes.size && !rests.orders.size) why.push('No binding source was identified.')
    for (const url of rests.uncatalogued) why.push(`A source is not in the catalogue: ${url}`)
    rests.context.forEach((id) => context.add(id))
    for (const [id, cited] of rests.statutes) {
      asked.add(id)
      const r = readings[id]
      if (isError(r) || !('sections' in r)) {
        why.push(`${id} was not read${r && 'error' in r ? `: ${r.error}` : ''}.`)
        continue
      }
      const sections = cited.has(WHOLE_SOURCE) ? Object.keys(r.sections) : [...cited]
      const kept = sectionsKept.get(id) ?? new Set<string>()
      for (const n of sections) {
        const s = r.sections[n]
        const end = (part: string, rules: string[]) => {
          // Law only an exception or a whole-source citation names stops no rule, and is still said.
          if (!rules.length) return why.push(`${id} ${part} was repealed or removed; no rule rests on it alone.`)
          why.push(`${id} ${part} ${REPEALED}`)
          const days = Object.entries(r.pointInTimeChanges).flatMap(([day, named]) =>
            day > since && day <= on && named.includes(n) ? [day] : [],
          )
          ended.push({
            law: catalogue.find((c) => c.id === id)?.title ?? id,
            part,
            on: days.sort().at(-1) ?? on,
            rules,
          })
        }
        if (!s?.live || (s.repealed && s.live !== s.stored)) end(`s. ${n}`, rulesOn(pack, catalogue, quotes, id, n))
        else if (s.live !== s.stored) {
          why.push(`${id} s. ${n} no longer prints the stored text.`)
          for (const part of s.repealedParts ?? []) end(`s. ${n}${part}`, rulesOn(pack, catalogue, quotes, id, n, part))
        } else kept.add(n)
      }
      sectionsKept.set(id, kept)
      for (const [day, named] of Object.entries(r.pointInTimeChanges))
        if (day > since && day <= on) {
          const hit = named.includes('*')
            ? ['a section it does not name']
            : named.filter((n) => sections.includes(n) && r.sections[n]?.live === r.sections[n]?.stored)
          if (hit.length)
            why.push(
              `${id}: the point-in-time record lists a change on ${day} to ${hit.map((n) => (n.startsWith('a ') ? n : `s. ${n}`)).join(', ')}.`,
            )
        }
    }
    for (const id of rests.orders) {
      asked.add(id)
      const r = readings[id]
      if (isError(r) || !('pdfSha256' in r)) {
        why.push(`${id} was not read${r && 'error' in r ? `: ${r.error}` : ''}.`)
        continue
      }
      if (r.url !== catalogue.find((c) => c.id === id)?.url) why.push(`${id}: the order URL does not match.`)
      const last = lastOrderFile(id, previous)
      if (last && last.sha !== r.pdfSha256)
        why.push(`${id}: the signed PDF is not the file read at the check of ${last.on}.`)
      // A receipt records observations even for a failed check. Re-reading the same bytes
      // does not repair an inadequate text layer or independently validate a transcription.
      const proof = input.scanProof
      // Only this known scan can use a separately checked transcription. Never trust a proof in a download.
      if (
        id === 'bc.pg.ancient-forest-ogma.2009' &&
        proof?.source === id &&
        proof.url === r.url &&
        proof.pdfSha256 === r.pdfSha256 &&
        proof.reviewedOn <= on &&
        last?.sha === r.pdfSha256 &&
        r.quotes === 6
      ) {
        scans.set(id, {
          transcriptionSha256: proof.transcriptionSha256,
          reviewSha256: proof.reviewSha256,
          reviewedOn: proof.reviewedOn,
        })
      } else if (input.acceptedOrders?.includes(id) && last?.sha === r.pdfSha256 && r.quotesFound < r.quotes) {
        accepted.add(id)
      } else if (id === 'bc.pg.ancient-forest-ogma.2009') {
        why.push(id + ': ' + UNSIGNED_SCAN)
      } else if (r.textLayer && r.quotesFound * 2 <= r.quotes)
        why.push(`${id}: the PDF's text prints ${r.quotesFound} of its transcription's ${r.quotes} quotes.`)
    }
    results[`${pack.id}@${pack.version}`] = why.length
      ? { confirmed: false, why, ...(ended.length ? { ended } : {}) }
      : { confirmed: true }
  }
  for (const id of sorted(new Set([...sectionsKept.keys(), ...asked]))) {
    const r = readings[id]
    if (isError(r)) sources[id] = { notRead: r?.error ?? 'Not read' }
    else if ('sections' in r)
      sources[id] = {
        printedCurrentTo: r.printedCurrentTo,
        xmlSha256: r.xmlSha256,
        pointInTimeSha256: r.pointInTimeSha256,
        sections: Object.fromEntries(sorted(sectionsKept.get(id) ?? []).map((n) => [n, r.sections[n].live!])),
      }
    else
      sources[id] = {
        pdfSha256: r.pdfSha256,
        bytes: r.bytes,
        textLayer: r.textLayer,
        quotes: r.quotes,
        quotesFound: r.quotesFound,
        ...(accepted.has(id) ? { accepted: true as const } : {}),
        ...(scans.has(id) ? { scanReview: scans.get(id) } : {}),
      }
  }
  return { on, sources, context: sorted(context), releases: results }
}
