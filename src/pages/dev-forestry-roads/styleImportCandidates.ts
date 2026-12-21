/**
 * The symbols an imported style file offers for saving: every rule of its styled layers and every
 * library symbol, each with the notes about what its reader approximated. No DOM or network access.
 */
import type { SheetSymbol } from '@/lib/mapSheet/symbols'
import type { ExchangeDiagnostic, ExchangeFormat } from '@/lib/styleExchange/model'
import type { StyleFileRead } from '@/lib/styleExchange/readStyleFile'

/** One symbol found in an imported file, offered for saving. */
export interface Candidate {
  key: string
  name: string
  fileName: string
  format: ExchangeFormat
  symbol: SheetSymbol
  notes: string[]
}

export const noteText = (d: ExchangeDiagnostic) => `${d.subject ? `${d.subject}: ` : ''}${d.message}`

/** Every symbol a read found, from its styled layers' rules and its library, with the notes about it. */
export function importCandidates(reads: readonly StyleFileRead[]): Candidate[] {
  const out: Candidate[] = []
  for (const read of reads) {
    const result = read.result
    if (!result) continue
    const fileName = read.fileName.split('/').pop() ?? read.fileName
    const notesFor = (...subjects: string[]) =>
      result.diagnostics
        .filter((d) => d.severity !== 'info' && (!d.subject || subjects.includes(d.subject)))
        .map(noteText)
    for (const layer of result.layers)
      for (const rule of layer.rules)
        out.push({
          key: `${read.fileName}#${layer.id}#${out.length}`,
          name: layer.rules.length > 1 ? `${layer.name}: ${rule.label}` : layer.name,
          fileName,
          format: result.format,
          symbol: rule.symbol,
          notes: notesFor(layer.name, layer.id, rule.label),
        })
    for (const entry of result.symbols)
      out.push({
        key: `${read.fileName}#${entry.id}#${out.length}`,
        name: entry.name,
        fileName,
        format: result.format,
        symbol: entry.symbol,
        notes: notesFor(entry.name, entry.id),
      })
  }
  return out
}

/**
 * The candidates ticked when a file is offered: those named in `preferred` when any are (gq's stream
 * and road symbols), else every candidate, but never more than the library has `room` for, so the
 * offer can always be saved as it opens. `capped` says the list was cut to fit.
 */
export function defaultChoice(
  candidates: readonly Candidate[],
  room: number,
  preferred?: ReadonlySet<string>,
): { keys: Set<string>; capped: boolean } {
  const wanted = preferred?.size ? candidates.filter((c) => preferred.has(c.name)) : candidates
  const pool = wanted.length ? wanted : candidates
  const fits = Math.max(0, room)
  return { keys: new Set(pool.slice(0, fits).map((c) => c.key)), capped: pool.length > fits }
}
