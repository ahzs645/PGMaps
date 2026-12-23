/**
 * Each timber sale as one schedule stands: its hectares and volume, and what is left to settle before it
 * is offered. Worked out from the same answers and checks as its blocks, never stored.
 *
 * DOM- and network-free.
 */
import type { Plan } from '../../block-planning/plan'
import { offerYear, type Sale } from '../../block-planning/sales'
import { volumeInSummary } from '../../dev-forestry-volume/exportFiles'
import { overall, spoken, type Given } from '../answers'
import { TOPICS, topicIds, type Topic, type Verdict } from '../rulings'
import { currentNotes, selection, type Note } from '../selection'

/** A block's volume under one schedule: the kept result where there is one, else the one worked out. */
export const volumeOf = (plan: Plan, rows: Note[], blockId: string, scheduleId: string) =>
  volumeInSummary(
    currentNotes(rows, plan, selection(plan, blockId, scheduleId)!.pick).find((n) => n.tool === 'timber-volume')
      ?.summary,
  )

export interface SaleBlock {
  id: string
  name: string
  year: number
  hectares: number
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
  volume?: number
  verdict: Verdict
}
export interface OpenItem {
  topic: Topic
  label: string
  /** Every block it concerns, by verdict: the ones that fall short first. */
  short: SaleBlock[]
  settle: SaleBlock[]
}
export interface SaleRow {
  sale: Sale
  /** Blocks this schedule cuts. */
  blocks: SaleBlock[]
  /** Names of blocks in the sale that this schedule does not cut. Left out of every figure. */
  uncut: string[]
  hectares: number
  /** The sum over blocks with a volume. `unmeasured` names the others. */
  volume: number
  unmeasured: string[]
  years: string
  verdict: Verdict
  open: OpenItem[]
  /** What the sale itself gets wrong, in words. */
  warnings: string[]
}

export const yearsOf = (years: readonly number[]) => {
  if (!years.length) return '—'
  const first = Math.min(...years),
    last = Math.max(...years)
  return first === last ? String(first) : `${first}–${last}`
}

export function saleRows(
  plan: Plan,
  scheduleId: string,
  rows: Note[],
  answers: ReadonlyMap<string, Given[]>,
): SaleRow[] {
  return (plan.sales ?? []).map((sale) => {
    const uncut: string[] = []
    const blocks = plan.blocks.flatMap((block): SaleBlock[] => {
      if (block.sale !== sale.id) return []
      const { active } = selection(plan, block.id, scheduleId)!
      if (!active) {
        uncut.push(block.name)
        return []
      }
      const given = answers.get(block.id)
      return [
        {
          id: block.id,
          name: block.name,
          year: active.year,
          hectares: active.hectares,
          geometry: active.geometry,
          volume: volumeOf(plan, rows, block.id, scheduleId),
          verdict: given?.length ? overall(given).verdict : 'settle',
        },
      ]
    })
    const at = (topic: Topic, verdict: Verdict) =>
      blocks.filter((b) => answers.get(b.id)?.some((a) => a.topic === topic && spoken(a).verdict === verdict))
    const open = topicIds
      .map((topic) => ({ topic, label: TOPICS[topic], short: at(topic, 'short'), settle: at(topic, 'settle') }))
      .filter((o) => o.short.length || o.settle.length)
      .sort((a, b) => Number(!a.short.length) - Number(!b.short.length))
    const early = sale.offer ? blocks.filter((b) => b.year < offerYear(sale.offer!)) : []
    return {
      sale,
      blocks,
      uncut,
      hectares: blocks.reduce((sum, b) => sum + b.hectares, 0),
      volume: blocks.reduce((sum, b) => sum + (b.volume ?? 0), 0),
      unmeasured: blocks.filter((b) => b.volume === undefined).map((b) => b.name),
      years: yearsOf(blocks.map((b) => b.year)),
      verdict: blocks.some((b) => b.verdict === 'short')
        ? 'short'
        : !blocks.length || blocks.some((b) => b.verdict === 'settle')
          ? 'settle'
          : 'meets',
      open,
      warnings: [
        ...(blocks.length ? [] : ['No block in this sale is cut in this schedule.']),
        ...(early.length
          ? [
              `${early.map((b) => b.name).join(', ')} ${early.length === 1 ? 'is' : 'are'} cut before the sale is offered in ${offerYear(sale.offer!)}.`,
            ]
          : []),
      ],
    }
  })
}

export interface FiscalTotal {
  fiscal: number
  volume: number
  hectares: number
  sales: number
  blocks: number
  /** Blocks without a volume, so the total is at least this much. */
  unmeasured: number
  /** The volume in blocks that fall short of a rule. */
  short: number
}
/** What is offered in each fiscal year from the first to the last, a year with nothing offered included. Sales with no offer date are in none of them. */
export function fiscalTotals(rows: readonly SaleRow[]): FiscalTotal[] {
  const totals = new Map<number, FiscalTotal>()
  const none = { volume: 0, hectares: 0, sales: 0, blocks: 0, unmeasured: 0, short: 0 }
  for (const { sale, volume, hectares, unmeasured, blocks } of rows) {
    if (!sale.offer) continue
    const { fiscal } = sale.offer
    const t = totals.get(fiscal) ?? { fiscal, ...none }
    totals.set(fiscal, {
      fiscal,
      volume: t.volume + volume,
      hectares: t.hectares + hectares,
      sales: t.sales + 1,
      blocks: t.blocks + blocks.length,
      unmeasured: t.unmeasured + unmeasured.length,
      short: t.short + blocks.reduce((sum, b) => sum + (b.verdict === 'short' ? (b.volume ?? 0) : 0), 0),
    })
  }
  if (!totals.size) return []
  const first = Math.min(...totals.keys())
  return Array.from(
    { length: Math.max(...totals.keys()) - first + 1 },
    (_, i) => totals.get(first + i) ?? { ...none, fiscal: first + i },
  )
}

const n0 = (n: number) => Math.round(n).toLocaleString('en-CA')
export const m3 = (volume: number, unmeasured: number, blocks: number) =>
  unmeasured === blocks ? '—' : (unmeasured ? 'at least ' : '') + n0(volume)

/** How a year's offers stand against the target, in a few words. */
export function againstTarget({ volume, unmeasured }: FiscalTotal, target?: number) {
  if (!target) return ''
  const gap = target - volume
  if (gap <= 0) return gap === 0 ? 'meets your target' : `${n0(-gap)} m³ over your target`
  return `${unmeasured ? 'up to ' : ''}${n0(gap)} m³ short of your ${n0(target)} m³ target`
}

const blockCount = (n: number) => `${n} ${n === 1 ? 'block' : 'blocks'}`
/** A year's offers in words: the volume, the blocks it leaves out and how it stands against the target. */
export function yearText(year: FiscalTotal, target?: number) {
  const { blocks, unmeasured, volume, hectares, sales, short } = year
  if (!sales) return target ? `Nothing offered against your ${n0(target)} m³ target` : 'Nothing offered'
  const offered = `${sales} ${sales === 1 ? 'sale' : 'sales'} · ${blockCount(blocks)}, ${hectares.toFixed(1)} ha`
  if (unmeasured === blocks) return `${offered} · no volume yet`
  const gap = againstTarget(year, target)
  return (
    `${offered} · ${unmeasured ? 'at least ' : ''}${n0(volume)} m³` +
    (unmeasured ? `, with no volume yet for ${blockCount(unmeasured)}` : '') +
    (gap && ' · ' + gap) +
    (Math.round(short) ? ` · ${n0(short)} m³ is in blocks that do not meet the rules` : '')
  )
}
/** The sales no year's total counts, because they have no offer date. */
export function undatedText(rows: readonly SaleRow[]) {
  const undated = rows.filter((r) => !r.sale.offer)
  return undated.length ? `Not in any year, with no offer date: ${undated.map((r) => r.sale.name).join(', ')}.` : ''
}

/** Which blocks an open item concerns, in words. */
export const blocksOf = (blocks: readonly SaleBlock[], all: number) =>
  blocks.length === all && all > 1
    ? all === 2
      ? 'both blocks'
      : `all ${all} blocks`
    : blocks.map((b) => b.name).join(', ')
