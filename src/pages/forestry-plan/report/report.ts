/** Project screening record. Every footprint and observation follows the hub's effective
 * schedule and revision checks. The answers to the rules arrive worked out. The report starts no analysis. */
import type { Block, Document, ImageData } from 'document-kit'
import { b, heading, p, REPORT_THEME, table, t } from '@/lib/documentKit/blocks'
import { CLOSED_MILLS } from '@/lib/forestry/mills'
import { documentTitle } from '@/lib/documentTitle'
import { fiscalLabel, offerLabel } from '../../block-planning/sales'
import { requestedEntry } from '../../block-planning/fieldPlan'
import { nearbyHistorySummary } from '../../block-planning/nearbyHistory'
import { orderBoundaryInfo, type Plan } from '../../block-planning/plan'
import { abateText, levelText, type HazardForm } from '@/lib/forestry/fireHazard/form'
import { overall, spoken, type Given } from '../answers'
import type { ScheduleSummary } from '../compare'
import { connectBlocks, accessFor, groundFor } from '../auto/connect'
import {
  bridgesText,
  connectionText,
  haulLength,
  haulRoute,
  linkText,
  millName,
  toArrange,
  wayIn,
} from '../auto/accessWords'
import type { BlockFacts } from '../auto/facts'
import { joined, sentence } from '../wording'
import { TOPICS, topicIds, VERDICTS, type Topic } from '../rulings'
import { blocksOf, fiscalTotals, m3, saleRows, undatedText, yearText } from '../sales/saleFacts'
import { checkIds, checks, currentNotes, roadsKept, selection, type Note } from '../selection'

export interface ReportInput {
  projectName: string
  plan: Plan
  rows: Note[]
  /** Each block's answers under the schedule being reviewed, by block. */
  answers?: ReadonlyMap<string, Given[]>
  /** Timber to offer each fiscal year, in m³. */
  offerTarget?: number
  /** What was read for the blocks, for the way in and the haul. */
  facts?: readonly BlockFacts[]
  /** The schedules on the same terms, as the page compares them. */
  compared?: readonly ScheduleSummary[]
}
export interface ReportOptions {
  sales?: boolean
  answers?: boolean
  roads?: boolean
  title?: string
  mapSchedule?: string
  comparison?: boolean
  /** The fire hazard form of each block, as far as it is scored. */
  hazard?: boolean
  /** Every schedule’s saved results, or those of the one under review alone. */
  details: boolean | 'review'
}

const label = (tool: Note['tool']) => (tool === 'impact' ? 'Block impact' : checks[tool][0])
const tools: Note['tool'][] = ['impact', ...checkIds]
const count = (n: number, what: string) => n + ' ' + what + (n === 1 ? '' : 's')
const yearsOf = (first: number, last: number) => (first === last ? String(first) : first + '–' + last)

const watershed = (basin: string) =>
  basin.includes(' · ') ? `the ${basin.split(' · ').at(-1)} watershed` : 'an assessment watershed'

/** Said once for all the schedules, so the figure above is not taken for the most cleared ground of all. */
function moreCleared(rows: readonly ScheduleSummary[]) {
  const tops = rows.flatMap((r) => r.highest ?? [])
  if (!tops.length) return ''
  const least = Math.min(...tops.map((t) => t.percent)).toFixed(1)
  const most = Math.max(...tops.map((t) => t.percent)).toFixed(1)
  const names = [...new Set(tops.map((t) => watershed(t.basin)))]
  const which =
    names.length === 1 && !names[0].startsWith('an ') ? sentence(names[0]) : 'Another watershed these blocks lie in'
  return ` ${which} is more cleared: ${least === most ? most : `${least} to ${most}`}% at its highest.`
}

/** One row per scheduled block. An invalid or deferred treatment can have a requested
 * year but no effective cut. Do not substitute the proposed footprint in that case. */
export function reportFacts({ plan, rows, projectName, answers, offerTarget, facts = [], compared }: ReportInput) {
  let retained = 0
  const blocks = plan.blocks.map((block, i) => ({
    number: i + 1,
    name: block.name,
    source: block.source,
    stand: block.stand,
    answers: answers?.get(block.id) ?? [],
    entries: plan.schedules.map(({ id, name }) => {
      const { active, pick, year } = selection(plan, block.id, id)!
      const reason = active
        ? ''
        : year !== null
          ? 'No measurable area'
          : requestedEntry(plan, id, block.id).year === null
            ? 'Uncut'
            : 'Treatment withheld'
      const matches = active ? currentNotes(rows, plan, pick) : []
      const kept = tools.flatMap((tool) => {
        const result = matches.find((row) => row.tool === tool)
        return result ? [result] : []
      })
      retained += kept.length
      const read = active ? groundFor(plan, facts, block.id, id) : undefined
      const { water, access } = read ?? {}
      /** What was read round this cut, to draw. Absent parts were not read. */
      const ground = {
        streams: water?.lines,
        ponds: water && (water.ponds ? [water.ponds] : []),
        roads: access?.roads.map((r) => r.line),
      }
      return { id, name, active, reason, kept, ground }
    }),
  }))
  const schedules = plan.schedules.map(({ id, name }, i) => {
    const entries = blocks.map((block) => block.entries[i])
    let first = Infinity,
      last = -Infinity,
      area = 0,
      cuts = 0,
      saved = 0
    for (const { active, kept } of entries) {
      if (!active) continue
      first = Math.min(first, active.year)
      last = Math.max(last, active.year)
      area += active.hectares
      cuts++
      saved += kept.length
    }
    return { id, name, cuts, area, years: cuts ? yearsOf(first, last) : '—', saved }
  })
  const review = schedules.find((s) => s.id === plan.reviewSchedule)!
  return {
    projectName,
    blocks,
    schedules,
    review,
    compared,
    retained,
    omitted: rows.length - retained,
    sales: saleRows(plan, plan.reviewSchedule, rows, answers ?? new Map()),
    offerTarget,
    history: historyText(plan),
    access: plan.blocks.flatMap((b) => {
      const access = accessFor(plan, facts, b.id, plan.reviewSchedule)
      return access && selection(plan, b.id, plan.reviewSchedule)!.active ? [{ name: b.name, access }] : []
    }),
    connection: connectBlocks(plan, plan.reviewSchedule, facts, roadsKept(plan, rows, plan.reviewSchedule)),
    surroundings: diagramHistory(plan),
  }
}
export type ReportFacts = ReturnType<typeof reportFacts>
type Ground = ReportFacts['blocks'][number]['entries'][number]['ground']

// The page is a small locator map. Avoid building a multi-megabyte SVG for
// a full district. The complete baseline still contributes to all summaries.
function diagramHistory({ baseline }: Plan) {
  let vertices = 0
  for (const { geometry } of baseline) {
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    for (const rings of parts) {
      for (const ring of rings) vertices += ring.length
      if (vertices > 100_000) return null
    }
  }
  return baseline
}

function historyText(plan: Plan) {
  const { baseline, area } = plan
  const out: string[] = []
  const scope = [area.district, area.ndu].filter(Boolean).join(' · ')
  if (scope) out.push('Selected reporting unit · ' + scope)
  if (area.unit) {
    out.push('Boundary · ' + area.unit.source)
    out.push(
      area.patchExtent === 'clipped'
        ? 'Patches clipped at the reporting boundary.'
        : 'Whole patches including outside neighbours.',
    )
  } else out.push('No reporting boundary in the plan. Check the extent of the mapped history.')
  const warning = orderBoundaryInfo(area)?.warning
  if (warning) out.push(warning)
  const { baselineRead } = area
  if (baselineRead)
    out.push(
      'DataBC reporting unit read · ' +
        baselineRead.readOn +
        ' · From ' +
        baselineRead.fromYear +
        ' · ' +
        baselineRead.marginMetres +
        ' m margin',
    )
  const nearby = nearbyHistorySummary(plan)
  if (nearby) out.push(nearby)
  const inventory = [area.source, area.snapshotDate].filter(Boolean).join(' · ')
  if (inventory && inventory !== nearby) out.push('Plan source · ' + inventory)
  if (!baseline.length)
    out.push('No past disturbances in the plan. Neighbouring openings may be missing from patch comparisons.')
  else {
    let first = Infinity,
      last = -Infinity,
      harvest = 0,
      fire = 0,
      assumed = 0
    const sources = new Set<string>()
    for (const row of baseline) {
      first = Math.min(first, row.year)
      last = Math.max(last, row.year)
      if (row.kind === 'harvest') harvest++
      if (row.kind === 'fire') fire++
      if (row.yearBasis === 'editor-default') assumed++
      if (row.source && row.source !== area.source) {
        // Group only the local reader's records. Keep distinct read dates,
        // search distances and source layers, including infrequent fires.
        const local =
          row.localClip &&
          row.source.match(
            /^(DataBC consolidated cutblocks|DataBC historical fire perimeters), .+, read (\d{4}-\d{2}-\d{2}) · Local read within /,
          )
        sources.add(
          local && row.localClip
            ? local[1] + ' (' + local[2] + ', ' + row.localClip.marginMetres / 1000 + ' km)'
            : row.source,
        )
      }
    }
    out.unshift(
      yearsOf(first, last) +
        ' · ' +
        count(harvest, 'harvest') +
        ' · ' +
        count(fire, 'fire') +
        ' · ' +
        (baseline.length - harvest - fire) +
        ' other',
    )
    if (assumed)
      out.push(
        count(assumed, 'disturbance') + ' with assumed year. Verify the source dates before comparing patch ages.',
      )
    if (sources.size)
      out.push(
        'Disturbance sources · ' +
          Array.from(sources).slice(0, 4).join(' · ') +
          (sources.size > 4 ? ' and ' + (sources.size - 4) + ' more in the plan.' : ''),
      )
  }
  return out
}

/** The timber sales under the schedule being reviewed: what each holds, and what is left before it is offered. */
function salesSection({ sales, offerTarget, review }: ReportFacts): Block[] {
  if (!sales.length) return []
  return [
    heading(2, 'Timber sales · ' + review.name),
    table(
      ['Sale', 'Blocks', 'Gross ha', 'Volume m³', 'Harvest', 'Offer', 'Rules'],
      sales.map((r) => [
        r.sale.name,
        r.blocks.map((block) => block.name).join(', ') || '—',
        r.hectares.toFixed(1),
        m3(r.volume, r.unmeasured.length, r.blocks.length),
        r.years,
        r.sale.offer ? offerLabel(r.sale.offer) : 'Not set',
        VERDICTS[r.verdict],
      ]),
      [16, 24, 11, 14, 12, 12, 11],
    ),
    ...sales.flatMap((r) => {
      const left = r.open.map((o) =>
        [
          o.label,
          o.short.length && 'does not meet: ' + blocksOf(o.short, r.blocks.length),
          o.settle.length && 'to settle: ' + blocksOf(o.settle, r.blocks.length),
        ]
          .filter(Boolean)
          .join(' · '),
      )
      const said = [
        ...r.warnings,
        ...(r.uncut.length && r.blocks.length
          ? [`Not cut in ${review.name}, so left out: ${r.uncut.join(', ')}.`]
          : []),
        ...(r.unmeasured.length ? [`No volume yet for ${r.unmeasured.join(', ')}.`] : []),
        ...left,
      ]
      return said.length
        ? [p(b('Before offering ' + r.sale.name), { keepWithNext: true }), ...said.map((text) => p(text))]
        : []
    }),
    ...fiscalTotals(sales).map((year) =>
      p([b('Offered in ' + fiscalLabel(year.fiscal)), t(' · ' + yearText(year, offerTarget))]),
    ),
    ...(undatedText(sales) && fiscalTotals(sales).length ? [p(undatedText(sales))] : []),
    p('Volumes are inventory estimates, not a cruise. Fiscal years run from April to March.', { style: 'small' }),
  ]
}

/** The road in to each block, the haul out, and what the blocks could share. */
function roadsSection({ access, connection, review }: ReportFacts): Block[] {
  if (!access.length) return []
  const arrange = new Map<string, string[]>()
  for (const { name, access: a } of access)
    for (const text of toArrange(a, connection.links.find((l) => l.name === name)?.own))
      arrange.set(text, [...(arrange.get(text) ?? []), name])
  return [
    heading(2, 'Roads and haul · ' + review.name),
    table(
      ['Block', 'Way in', 'Nearest mill', 'Haul'],
      access.map(({ name, access: a }) => {
        const mill = a.mills.find((m) => !CLOSED_MILLS[m.id])
        const link = connection.links.find((l) => l.name === name)
        return [
          name,
          wayIn(a, link).join(' '),
          mill ? millName(mill) : 'Not found',
          mill ? [haulLength(mill) + '.', haulRoute(mill), bridgesText(mill)].filter(Boolean).join(' ') : '—',
        ]
      }),
      [12, 40, 18, 30],
    ),
    ...(access.length > 1
      ? [
          p([b('Connecting the blocks'), t(' · ' + connectionText(connection))]),
          ...connection.links.map((l) => p(`${l.name}: ${linkText(l)}.`)),
        ]
      : []),
    ...(arrange.size
      ? [
          p(b('To arrange'), { keepWithNext: true }),
          ...[...arrange].map(([text, names]) =>
            p(text + ' ' + (names.length === review.cuts && names.length > 1 ? 'Every block.' : joined(names) + '.')),
          ),
        ]
      : []),
    p(
      'From the Digital Road Atlas, forest tenure roads and the province’s list of lumber and veneer mills, without those announced as closed.' +
        (connection.metres ? ' New road is measured in straight lines, so a real road is longer.' : '') +
        ' Whoever buys the wood chooses the mill.',
      { style: 'small' },
    ),
  ]
}

/** Rows to settle that the count above leaves out, so it can be told apart from the table under it. */
function notCounted(answers: Given[]): Block[] {
  const aside = answers
    .filter((a) => a.known && spoken(a).verdict === 'settle')
    .map((a) => TOPICS[a.topic].toLowerCase())
  return aside.length ? [p(`Not in that count: ${joined(aside)}.`, { style: 'small' })] : []
}

/** The stewardship plan's commitments by how each stands, since the table above only counts them. */
function commitmentsBlock(answers: Given[]): Block[] {
  const fsp = answers.find((a) => a.topic === 'fsp' && !a.ruling)
  return (['short', 'settle', 'meets', 'none'] as const).flatMap((verdict) => {
    const rows = fsp?.commitments?.filter((c) => c.verdict === verdict) ?? []
    if (!rows.length) return []
    return [
      p([
        b('Stewardship plan commitments · ' + VERDICTS[verdict].toLowerCase()),
        t(' · ' + rows.map((c) => `${c.id} ${c.heading} (page ${c.page})`).join('; ')),
      ]),
    ]
  })
}

/** BC Timber Sales' fire hazard form, with a blank to fill where a row is scored on site. */
function hazardBlock(form: HazardForm): Block[] {
  return [
    heading(3, 'Fire hazard form'),
    p(abateText(form)),
    table(
      ['Row', 'Found', 'Points'],
      [form.consequence, form.spread, form.fuel].flatMap((part) => [
        [part.title, '', levelText(part)],
        ...part.rows.map((r) => [
          '   ' + r.label,
          r.value ?? '',
          r.points === undefined ? `____ (${r.range[0]} to ${r.range[1]})` : String(r.points),
        ]),
      ]),
      [48, 28, 24],
    ),
    p(
      'Points follow BC Timber Sales’ Fire Hazard Assessment Guide, May 2024. A blank is scored on site or by the planner.',
      {
        style: 'small',
      },
    ),
  ]
}

/** What the schedules come to beside each other: the figures of the page's own comparison. */
function alternatives({ schedules, compared }: ReportFacts): Block[] {
  if (!compared)
    return [
      table(
        ['Schedule', 'Cuts', 'Harvest years', 'Gross ha', 'Checks'],
        schedules.map((s) => [s.name, String(s.cuts), s.years, s.area.toFixed(2), String(s.saved)]),
        [30, 10, 25, 19, 16],
      ),
    ]
  const basin = compared.find((r) => r.peak)?.peak?.basin
  return [
    table(
      ['Schedule', 'Cuts', 'Years', 'Gross ha', 'Volume m³', 'Watershed cleared', 'Rules'],
      schedules.map((s) => {
        const r = compared.find((row) => row.id === s.id)!
        const peak = r.peak
        return [
          s.name,
          String(s.cuts),
          s.years,
          s.area.toFixed(1),
          m3(r.volume, r.unmeasured, r.cut),
          peak
            ? `${r.unread ? 'at least ' : ''}${peak.percent.toFixed(1)}% in ${peak.year}` +
              (peak.limit ? `, limit ${peak.limit}%` : '')
            : 'Not read',
          !r.cut
            ? '—'
            : r.unchecked === r.cut
              ? 'Not checked'
              : [
                  // “None short” beside something to settle reads as done.
                  r.short ? `${count(r.short, 'block')} short` : !r.settle && !r.unchecked && 'None short',
                  r.settle && `${r.settle} to settle`,
                  r.unchecked && `${r.unchecked} not checked`,
                ]
                  .filter(Boolean)
                  .join(', '),
        ]
      }),
      [19, 8, 13, 11, 13, 19, 17],
    ),
    ...(basin
      ? [
          p(
            `Watershed cleared is the highest yearly share of ${watershed(basin)} that counts as clearcut in 50 years. It is the watershed nearest its limit, or the one this cutting changes most.` +
              moreCleared(compared),
            {
              style: 'small',
            },
          ),
        ]
      : []),
  ]
}

/** What the printed answers assume, once each, since most blocks assume the same. */
function assumptions({ blocks }: ReportFacts, { answers, details }: ReportOptions): Block[] {
  if (!answers || details === true) return []
  const said = new Map<string, Topic>()
  for (const a of blocks.flatMap((b) => b.answers))
    if (a.assumes && !a.ruling && a.verdict !== 'none') said.set(a.assumes, a.topic)
  if (!said.size) return []
  const rows = [...said].sort(([, a], [, b]) => topicIds.indexOf(a) - topicIds.indexOf(b))
  return [heading(2, 'What the answers assume'), ...rows.map(([text, topic]) => p([b(TOPICS[topic]), t(' · ' + text)]))]
}

function blockDetails(
  block: ReportFacts['blocks'][number],
  { details, hazard, answers: answered }: ReportOptions,
  review: { id: string; name: string },
) {
  const { stand } = block
  const body: Block[] = [
    heading(2, block.number + '   ' + block.name),
    p('Boundary · ' + (block.source || 'Source not recorded on this block'), { style: 'small', keepWithNext: true }),
    ...(stand
      ? [
          p('Stand age · ' + stand.age + ' years in ' + stand.year + ' · ' + stand.source, {
            style: 'small',
            keepWithNext: true,
          }),
        ]
      : []),
    table(
      ['Schedule', 'Cut year', 'Footprint', 'Gross ha', 'Checks'],
      block.entries.map(({ name, active, reason, kept }) =>
        active
          ? [name, String(active.year), active.shape, active.hectares.toFixed(2), String(kept.length)]
          : [name, '—', reason, '—', '—'],
      ),
      [25, 14, 32, 16, 13],
    ),
  ]
  // A settled answer is one line, unless everything is asked for. The reviewer's own always print in full.
  const brief = (a: Given) => details !== true && !a.ruling && ['meets', 'none'].includes(a.verdict)
  const named = (verdict: 'meets' | 'none') =>
    block.answers.filter((a) => brief(a) && a.verdict === verdict).map((a) => TOPICS[a.topic].toLowerCase())
  if (answered && block.answers.length)
    body.push(
      heading(3, 'Does it meet the rules? · ' + review.name),
      p(b(overall(block.answers).words)),
      ...notCounted(block.answers),
      table(
        ['Rule', 'Answer', 'In words'],
        block.answers.flatMap((a) => {
          if (brief(a)) return []
          const { verdict, words } = spoken(a)
          return [
            [
              TOPICS[a.topic],
              VERDICTS[verdict] +
                (a.ruling ? ' (reviewer, ' + a.ruling.date + (a.stale ? ', to confirm again' : '') + ')' : ''),
              words +
                (a.ruling
                  ? ''
                  : (a.next ? ' Next: ' + a.next : '') +
                    (a.more && !a.ruling ? ' ' + a.more : '') +
                    (a.assumes && details === true ? ' Assumes: ' + a.assumes : '')),
            ],
          ]
        }),
        [21, 20, 59],
      ),
      ...(['meets', 'none'] as const).flatMap((v) =>
        named(v).length ? [p([b(VERDICTS[v]), t(' · ' + joined(named(v)))])] : [],
      ),
      ...commitmentsBlock(block.answers),
    )
  const form = hazard && block.answers.find((a) => a.hazard)?.hazard
  if (form) body.push(...hazardBlock(form))
  if (details)
    for (const { id, name, active, kept } of block.entries) {
      if (!active || !kept.length || (details === 'review' && id !== review.id)) continue
      body.push(heading(3, name + ' · ' + active.year + ' · ' + active.shape))
      for (const note of kept) {
        body.push(
          p([b(label(note.tool)), t('   ·   ' + (note.auto ? 'Worked out ' : 'Saved ') + note.date)], {
            keepWithNext: true,
            spacing: { before: 5, after: 2 },
          }),
          p(note.summary),
        )
      }
      const missing = tools.filter((tool) => !kept.some((row) => row.tool === tool)).map(label)
      if (missing.length) body.push(p('No saved result · ' + missing.join(', '), { style: 'small' }))
    }
  return body
}

/** One source for PDF and editable Word. Images are prepared by the browser on request. */
export function planningDocument(
  facts: ReportFacts,
  options: ReportOptions,
  day: string,
  image?: ImageData,
  comparison?: ImageData,
): Document {
  const { projectName, blocks, schedules, review, retained, omitted, history } = facts
  const title = documentTitle(options.title, projectName)
  const overview: Block[] = [
    p(b('FORESTRY   /   PLANNING REPORT     •     ' + day), { style: 'small' }),
    heading(1, title),
    p([
      ...(projectName === title ? [] : [t(projectName + ' · ')]),
      b(count(blocks.length, 'block') + ' · ' + count(schedules.length, 'schedule')),
      t(' · Under review · ' + review.name),
    ]),
    heading(2, 'Harvest alternatives'),
    ...alternatives(facts),
    p(
      'Gross hectares sum the effective cuts within each schedule. Overlapping ground counts in each block. Compare schedules separately.',
      { style: 'small' },
    ),
  ]
  if (options.sales !== false) overview.push(...salesSection(facts))
  if (options.roads !== false) overview.push(...roadsSection(facts))
  if (options.comparison) {
    if (!comparison) throw Error('Could not draw schedule comparison. Disable it and rebuild the report.')
    overview.push({
      type: 'figure',
      image: comparison,
      alt: 'Gross hectares of effective cuts per alternative. Values are in the Harvest alternatives table.',
      fit: { width: 500, height: 245 },
    })
  }
  if (options.mapSchedule) {
    const schedule = schedules.find((s) => s.id === options.mapSchedule)
    if (!schedule) throw Error('Select a current schedule for the overview.')
    /** Names the cuts whose ground was not read, so a bare map is not taken as ground without any. */
    const unread = (what: string, part: (ground: Ground) => unknown) => {
      const cut = blocks.flatMap((block) => {
        const entry = block.entries.find((e) => e.id === schedule.id)
        return entry?.active ? [{ name: block.name, read: part(entry.ground) !== undefined }] : []
      })
      const without = cut.filter((c) => !c.read).map((c) => c.name)
      return without.length
        ? `${what} not read ${without.length === cut.length ? 'for these blocks' : 'for ' + joined(without)}, so not drawn. `
        : ''
    }
    overview.push(heading(2, 'Footprints · ' + schedule.name))
    if (!schedule.cuts) overview.push(p('No effective cuts in this schedule.'))
    else {
      if (!image) throw Error('Could not draw the overview. Disable it and rebuild the report.')
      overview.push(
        {
          type: 'figure',
          image,
          alt: 'Scheduled cut boundaries and saved access alignments',
          fit: { width: 500, height: 337 },
        },
        p(
          `Numbers: ${blocks.flatMap((block) => (block.entries.find((e) => e.id === schedule.id)?.active ? [`${block.number} ${block.name}`] : [])).join(', ')}. ` +
            (facts.surroundings === null ? 'Detailed disturbance layer omitted at this scale. ' : '') +
            unread('Streams, wetlands and lakes', (g) => g.streams) +
            unread('Mapped roads', (g) => g.roads) +
            'Streams and roads are drawn only near each block. BC Albers, grid north up. For screening only.',
          { style: 'small' },
        ),
      )
    }
  }
  overview.push(heading(2, 'Disturbance history'), ...history.map((text) => p(text, { style: 'note' })))
  const body: Block[] = [
    heading(1, 'Block comparisons'),
    p(
      count(retained, 'saved result') +
        ' · ' +
        (omitted
          ? count(omitted, 'earlier result') + ' excluded after changes to the plan.'
          : 'No earlier results excluded.'),
    ),
    p(
      'Checks count saved observations. Zero means no result was kept. A dash means no effective cut. Verify source coverage and dates before relying on a comparison.',
      { style: 'note' },
    ),
  ]
  if (!options.details) body.push(p('Result details omitted for this export.'))
  for (const block of blocks) body.push(...blockDetails(block, options, review))
  body.push(
    ...assumptions(facts, options),
    heading(2, 'How to use these figures'),
    p(
      options.answers
        ? 'The answers to the rules are worked out from the reviewer’s answers, the design and public maps on the day of this report. An answer marked reviewer is theirs. Confirm the mapped conditions in the field. The professional who signs the plan decides.'
        : 'This record supports screening. Confirm the mapped conditions in the field and complete the legal review before deciding on a layout.',
    ),
    p(
      'Timber estimates use their inventory dates. A saved watershed result says whether it counted the plan’s other blocks. An access sketch does not establish road feasibility or visibility.',
      { style: 'note' },
    ),
  )
  return {
    metadata: { title, subject: 'Forestry planning report' },
    theme: REPORT_THEME,
    sections: [{ body: overview }, { body }],
  }
}
