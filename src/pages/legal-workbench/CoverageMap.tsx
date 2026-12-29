import { Measure } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { categories } from '@/lib/plotExport'
import { useRef, useState } from 'react'
import {
  coverageCsv,
  gapsOf,
  ordersInDistrict,
  ordersUnder,
  sectionKey,
  sectionsWithTopic,
  sectionState,
  STATE_LABEL,
  topicCounts,
  type AdminAreasFile,
  type CoverageEntry,
  type Enabling,
  type LawTopicsFile,
  type OrderLinks,
  type SectionState,
} from '@/lib/legal/coverage'
import { catalogueSource, catalogueSources } from '@/lib/legal/lawLibrary'
import { downloadText } from '@/lib/download'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { SelectField } from '@/components/ui/form-field'
import { TableFrame } from '@/components/ui/table-frame'
import adminAreas from '../../../packages/legal-rules/catalogue/admin-areas.json' with { type: 'json' }
import topicsFile from '../../../packages/legal-rules/catalogue/topics.json'
import { ProvisionText } from '@/components/legal/ProvisionPreview'
import { isOrder, shortName, sourceCounts, useCoverage, type CoverageData, type SourceCounts } from './coverageData'
import { LwDialog, Pill } from './parts'

/** The pill tone each section state takes. */
const TONE: Record<SectionState, string> = {
  rule: 'rule',
  screen: 'screen',
  'gap-high': 'high',
  'gap-medium': 'gap',
  'gap-low': 'gap',
  outside: '',
  unreviewed: '',
}
const ORDER: SectionState[] = ['rule', 'screen', 'gap-high', 'gap-medium', 'gap-low', 'outside', 'unreviewed']
const { topics: TOPICS } = topicsFile as LawTopicsFile
const TOPIC_GROUPS = [...new Set(TOPICS.map((t) => t.group))]
const topicLabel = (id: string) => TOPICS.find((t) => t.id === id)?.label ?? id
const { districts: DISTRICTS, regions: REGIONS } = adminAreas as AdminAreasFile
const districtName = (code: string) =>
  DISTRICTS.find((d) => d.code === code)?.name.replace(' Natural Resource District', '') ?? code
/** Every order and policy the catalogue places in an area, with the sections it is made under. */
const ORDERS: OrderLinks[] = catalogueSources.filter((s) => s.areas)
const UNDER = ordersUnder(ORDERS)
const shortTitle = (id: string) => catalogueSource(id)?.title.replace(/,.*$/, '') ?? id
const enablingText = (e: Enabling) => (e.source ? `${shortTitle(e.source)} s. ${e.provision}` : (e.text ?? ''))
const title = (id: string) => catalogueSource(id)?.title ?? id
const label = (src: string, n: string) => (isOrder(src) ? n : `s. ${n}`)

interface Picked {
  source: string
  entry: CoverageEntry
  state: SectionState
}

function Bar({ c }: { c: SourceCounts }) {
  const seg = (k: string, v: number) =>
    v ? <Measure min={0} max={c.sections} value={v} color={`var(--lw-${k})`} /> : null
  return (
    <div className="lw-bar" title={`${c.rule} rule, ${c.screen} screen, ${c.gap} gap of ${c.sections}`}>
      {seg('rule', c.rule)}
      {seg('screen', c.screen)}
      {seg('high', c.high)}
      {seg('gap', c.gap - c.high)}
    </div>
  )
}

/**
 * The coverage map: every section of every reviewed source, coloured by whether a pack rule or a
 * map screen cites it or the review found a gap, each opening its text and its review.
 */
export default function CoverageMap() {
  const data = useCoverage()
  if (!data) return <p className="lw-muted">Reading the section-by-section review…</p>
  return <Coverage data={data} />
}

function Coverage({ data }: { data: CoverageData }) {
  const { reviews: ordered, index } = data
  const [source, setSource] = useState('bc.fppr')
  const [showAll, setShowAll] = useState(false)
  const [allGaps, setAllGaps] = useState(false)
  const [topic, setTopic] = useState('')
  const [district, setDistrict] = useState('')
  const [picked, setPicked] = useState<Picked | null>(null)
  const mapRef = useRef<HTMLElement>(null)
  const review = ordered.find((r) => r.source === source) ?? ordered[0]
  const states = review.sections.map((entry) => ({
    entry,
    state: sectionState(index.get(sectionKey(review.source, entry.n)), entry),
  }))
  const counts = ORDER.map((s) => [s, states.filter((x) => x.state === s).length] as const).filter(([, n]) => n)
  const listed = states.filter((x) => showAll || x.state !== 'outside')
  const pick = (src: string, entry: CoverageEntry) =>
    setPicked({ source: src, entry, state: sectionState(index.get(sectionKey(src, entry.n)), entry) })
  const cited = picked ? (index.get(sectionKey(picked.source, picked.entry.n)) ?? []) : []
  const pickedSource = picked ? catalogueSource(picked.source) : undefined
  const counted = topicCounts(ordered)
  const onTopic = topic ? sectionsWithTopic(ordered, topic) : []
  const onTopicSources = [...new Set(onTopic.map((x) => x.source))]
  const allCounts = ordered.map((r) => sourceCounts(data, r))
  const statutes = ordered.filter((r) => !isOrder(r.source))
  const orders = ordered.filter((r) => isOrder(r.source))
  const choose = (id: string, scroll = false) => {
    setSource(id)
    setTopic('')
    setDistrict('')
    setAllGaps(false)
    if (scroll)
      mapRef.current?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
  }
  const sourceRow = (c: SourceCounts) => (
    <tr key={c.source} className="cursor-pointer" onClick={() => choose(c.source, true)}>
      <td>
        <button
          type="button"
          className="lw-linkbtn"
          onClick={(event) => {
            // The row chooses the source too; stop here so the choice (and its scroll) runs once.
            event.stopPropagation()
            choose(c.source, true)
          }}
        >
          {title(c.source)}
        </button>
      </td>
      <td className="text-right tabular-nums">{c.sections}</td>
      <td className="text-right tabular-nums">{c.rule}</td>
      <td className="text-right tabular-nums">{c.screen}</td>
      <td className="text-right tabular-nums">{c.gap}</td>
      <td>
        <Bar c={c} />
      </td>
    </tr>
  )
  const tab = (id: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      className="lw-tab"
      aria-selected={!topic && !district && !allGaps && id === review.source}
      onClick={() => choose(id)}
      title={title(id)}
    >
      {shortName(id)}
    </button>
  )
  return (
    <div className="lw-panel" data-testid="law-coverage">
      <section className="lw-section" aria-labelledby="lw-src-h">
        <h2 id="lw-src-h">Source by source</h2>
        <p className="lw-muted">
          Sections in force (or provisions, for an order), with what cites them read from the shipped packs and the
          ground catalogue. Select a source to open its map.
        </p>
        <div className="lw-legend" aria-label="Legend">
          <span>
            <i className="lw-sw rule" />
            Drives a rule in a pack
          </span>
          <span>
            <i className="lw-sw screen" />
            Cited by a map screen only
          </span>
          <span>
            <i className="lw-sw high" />
            About a block, not covered (high priority)
          </span>
          <span>
            <i className="lw-sw gap" />
            Not covered (medium or low)
          </span>
          <span>
            <i className="lw-sw other" />
            Not about a block
          </span>
        </div>
        {allCounts.length > 0 && (
          <AnalysisFigureButton
            label="Source coverage figure"
            build={() =>
              categories(
                'Legal coverage by source',
                'Sections',
                allCounts.map((c) => shortName(c.source)),
                [
                  { name: 'Rule', values: allCounts.map((c) => c.rule) },
                  { name: 'Screen', values: allCounts.map((c) => c.screen) },
                  { name: 'High priority gap', values: allCounts.map((c) => c.high) },
                  { name: 'Other counted gaps', values: allCounts.map((c) => c.gap - c.high) },
                  { name: 'Other sections', values: allCounts.map((c) => c.other) },
                ],
              )
            }
          />
        )}
        <TableFrame>
          <EngineeringTable variant="text" data-testid="law-sources">
            <thead>
              <tr>
                <ColumnHeader label="Source" />
                <ColumnHeader label="Sections" className="w-16 text-right" />
                <ColumnHeader label="Rule" className="w-16 text-right" />
                <ColumnHeader label="Screen" className="w-16 text-right" />
                <ColumnHeader label="Gap" className="w-16 text-right" />
                <ColumnHeader label="Share" />
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={6} className="!pt-4 font-mono text-2xs font-semibold uppercase tracking-wide text-primary">
                  Acts and regulations
                </td>
              </tr>
              {statutes.map((r) => sourceRow(allCounts.find((c) => c.source === r.source)!))}
              <tr>
                <td colSpan={6} className="!pt-4 font-mono text-2xs font-semibold uppercase tracking-wide text-primary">
                  Orders, letters and policy
                </td>
              </tr>
              {orders.map((r) => sourceRow(allCounts.find((c) => c.source === r.source)!))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
      </section>

      <section className="lw-section" aria-labelledby="lw-map-h" ref={mapRef}>
        <h2 id="lw-map-h">Coverage map</h2>
        <p className="lw-muted">
          Every square is a section, in the source’s order. Select one to read it, see what cites it, and jump to it on
          BC Laws.
        </p>
        <div className="lw-filters">
          <SelectField
            label="Topic"
            value={topic}
            onValueChange={(v) => {
              setTopic(v)
              if (v) {
                setAllGaps(false)
                setDistrict('')
              }
            }}
          >
            <option value="">Every topic</option>
            {TOPIC_GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {TOPICS.filter((t) => t.group === g).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} ({counted.get(t.id) ?? 0})
                  </option>
                ))}
              </optgroup>
            ))}
          </SelectField>
          <SelectField
            label="Natural resource district"
            value={district}
            onValueChange={(v) => {
              setDistrict(v)
              if (v) {
                setAllGaps(false)
                setTopic('')
              }
            }}
          >
            <option value="">Every district</option>
            {REGIONS.map((r) => (
              <optgroup key={r.code} label={r.name}>
                {DISTRICTS.filter((d) => d.region === r.code).map((d) => (
                  <option key={d.code} value={d.code}>
                    {districtName(d.code)} ({ordersInDistrict(ORDERS, d.code).length})
                  </option>
                ))}
              </optgroup>
            ))}
          </SelectField>
          <div className="lw-btns">
            <button
              type="button"
              className={`lw-btn${allGaps ? ' primary' : ''}`}
              aria-pressed={allGaps}
              onClick={() => {
                setAllGaps(!allGaps)
                setTopic('')
                setDistrict('')
              }}
            >
              Every gap, all sources
            </button>
            <button
              type="button"
              className="lw-btn"
              onClick={() => downloadText(coverageCsv(ordered, index), 'pgmaps-law-coverage.csv', 'text/csv')}
            >
              Download CSV
            </button>
          </div>
        </div>
        <div className="lw-chiprow" role="tablist" aria-label="Acts and regulations">
          {statutes.map((r) => tab(r.source))}
        </div>
        <div className="lw-chiprow" role="tablist" aria-label="Orders, letters and policy">
          {orders.map((r) => tab(r.source))}
        </div>
        <div className="lw-map">
          {district ? (
            <DistrictView district={district} reviewed={ordered.map((r) => r.source)} onSource={(id) => choose(id)} />
          ) : topic ? (
            <div className="lw-section" data-testid="law-topic">
              <div className="lw-maphead">
                <h3>{topicLabel(topic)}</h3>
                <span className="lw-muted lw-small">
                  {onTopic.length} sections and provisions in {onTopicSources.length} sources
                </span>
              </div>
              <p className="lw-muted lw-small">{TOPICS.find((t) => t.id === topic)?.description}</p>
              {onTopicSources.map((src) => (
                <div key={src} className="lw-section" aria-label={title(src)}>
                  <h3>{title(src)}</h3>
                  <SectionRows
                    src={src}
                    rows={onTopic
                      .filter((x) => x.source === src)
                      .map(({ entry }) => ({ entry, state: sectionState(index.get(sectionKey(src, entry.n)), entry) }))}
                    onPick={pick}
                  />
                </div>
              ))}
            </div>
          ) : allGaps ? (
            <div className="lw-section">
              <div className="lw-maphead">
                <h3>Every high and medium gap</h3>
                <span className="lw-muted lw-small">Sections about a block that no rule tests yet</span>
              </div>
              <TableFrame>
                <EngineeringTable variant="text" aria-label="Every high and medium gap">
                  <tbody>
                    {gapsOf(ordered)
                      .filter((g) => g.entry.gapPriority !== 'low')
                      .map(({ source: src, entry }) => (
                        <tr key={src + entry.n} className="cursor-pointer" onClick={() => pick(src, entry)}>
                          <td style={{ width: 90 }}>
                            <Pill tone={entry.gapPriority === 'high' ? 'high' : 'gap'}>{entry.gapPriority}</Pill>
                          </td>
                          <td>
                            <b>
                              {shortName(src)}, {label(src, entry.n)}
                            </b>
                            <div className="mt-0.5 text-muted-foreground">{entry.gapNote ?? entry.bearsOn}</div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </EngineeringTable>
              </TableFrame>
            </div>
          ) : (
            <>
              <div className="lw-maphead">
                <h3>{title(review.source)}</h3>
                {catalogueSource(review.source)?.url && (
                  <a
                    className="lw-btn"
                    href={catalogueSource(review.source)!.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open the source ↗
                  </a>
                )}
              </div>
              {catalogueSource(review.source)?.areas && <OrderLinksLine order={catalogueSource(review.source)!} />}
              <div className="lw-btns" style={{ gap: 4 }} aria-label="Sections by state">
                {counts.map(([state, n]) => (
                  <Pill key={state} tone={TONE[state]}>
                    {STATE_LABEL[state]} · {n}
                  </Pill>
                ))}
              </div>
              <div className="lw-grid" role="list" aria-label={`Sections of ${title(review.source)}`}>
                {states.map(({ entry, state }) => (
                  <button
                    key={entry.n}
                    type="button"
                    role="listitem"
                    className={`lw-chip ${state}`}
                    title={`${label(review.source, entry.n)}: ${entry.bearsOn}`}
                    onClick={() => pick(review.source, entry)}
                  >
                    {entry.n.length > 10 ? entry.n.slice(0, 9) + '…' : entry.n}
                  </button>
                ))}
              </div>
              <label className="lw-toggle">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                List the sections that are not about a block too
              </label>
              <SectionRows src={review.source} rows={listed} onPick={pick} />
              <p className="lw-fine">
                {review.method} Reviewed {review.reviewedOn}. Whether a rule or screen cites a section is read from the
                packs and the ground catalogue as they ship.
              </p>
            </>
          )}
        </div>
      </section>

      <LwDialog
        open={!!picked}
        onClose={() => setPicked(null)}
        eyebrow="Coverage"
        title={picked ? `${title(picked.source)}, ${label(picked.source, picked.entry.n)}` : ''}
        pill={picked && <Pill tone={TONE[picked.state]}>{STATE_LABEL[picked.state]}</Pill>}
        subtitle={picked && `${picked.entry.relevance} · review: ${picked.entry.review}`}
        footer={
          pickedSource?.url && (
            <a className="lw-btn primary" href={pickedSource.url} target="_blank" rel="noopener noreferrer">
              Open on {/bclaws/.test(pickedSource.url) ? 'BC Laws' : 'the source'} ↗
            </a>
          )
        }
      >
        {picked && (
          <>
            <p>{picked.entry.bearsOn}</p>
            {picked.entry.topics?.length ? (
              <div className="lw-chiprow" aria-label="Topics">
                {picked.entry.topics.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="lw-tab"
                    onClick={() => {
                      setTopic(t)
                      setAllGaps(false)
                      setDistrict('')
                      setPicked(null)
                    }}
                  >
                    {topicLabel(t)}
                  </button>
                ))}
              </div>
            ) : null}
            {picked.entry.gapNote && (
              <p className="lw-alert">
                <b>What a rule would need: </b>
                {picked.entry.gapNote}
              </p>
            )}
            {picked.entry.proposedFacts?.length ? (
              <ul className="lw-steps">
                {picked.entry.proposedFacts.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            ) : null}
            {!isOrder(picked.source) && (UNDER.get(sectionKey(picked.source, picked.entry.n)) ?? []).length > 0 && (
              <div className="lw-chiprow" aria-label="Orders made under it">
                <span className="lw-small lw-muted">Orders made under it:</span>
                {UNDER.get(sectionKey(picked.source, picked.entry.n))!.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="lw-tab"
                    onClick={() => {
                      if (ordered.some((r) => r.source === o.id)) choose(o.id)
                      else window.open(catalogueSource(o.id)?.url, '_blank', 'noopener')
                      setPicked(null)
                    }}
                  >
                    {o.title}
                  </button>
                ))}
              </div>
            )}
            {cited.length > 0 && (
              <p className="lw-small">
                <b>Cited by: </b>
                {[...new Set(cited.map((c) => c.label))].join(' · ')}
              </p>
            )}
            {pickedSource && (
              <div className="lw-provision">
                <ProvisionText
                  citation={{ sourceUrl: pickedSource.url, sourceTitle: pickedSource.title, provision: picked.entry.n }}
                />
              </div>
            )}
          </>
        )}
      </LwDialog>
    </div>
  )
}

function SectionRows({
  src,
  rows,
  onPick,
}: {
  src: string
  rows: { entry: CoverageEntry; state: SectionState }[]
  onPick: (src: string, entry: CoverageEntry) => void
}) {
  if (!rows.length)
    return (
      <p className="lw-muted lw-small">
        No section here is cited or flagged. Its subject (administration, funding or restructuring) does not bear on a
        block.
      </p>
    )
  return (
    <TableFrame>
      <EngineeringTable variant="text">
        <tbody>
          {rows.map(({ entry, state }) => (
            <tr key={entry.n} className="cursor-pointer" onClick={() => onPick(src, entry)}>
              <td style={{ width: 96 }} className="lw-mono">
                {label(src, entry.n)}
              </td>
              <td>
                {entry.bearsOn}
                {entry.gapNote && <div className="mt-0.5 text-muted-foreground">{entry.gapNote}</div>}
              </td>
              <td style={{ width: 150 }}>
                <Pill tone={TONE[state]}>{STATE_LABEL[state]}</Pill>
              </td>
            </tr>
          ))}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}

function DistrictView({
  district,
  reviewed,
  onSource,
}: {
  district: string
  reviewed: string[]
  onSource: (id: string) => void
}) {
  const list = ordersInDistrict(ORDERS, district)
  return (
    <div className="lw-section" data-testid="law-district">
      <div className="lw-maphead">
        <h3>{districtName(district)}</h3>
        <span className="lw-muted lw-small">{list.length} orders and policies cover it, in part or in whole</span>
      </div>
      <p className="lw-muted lw-small">
        The district says an order applies somewhere in it; the map layers decide whether one reaches a block.
      </p>
      <TableFrame>
        <EngineeringTable variant="text">
          <thead>
            <tr>
              <ColumnHeader label="Order" />
              <ColumnHeader label="Made under" />
            </tr>
          </thead>
          <tbody>
            {list.map((o) => (
              <tr key={o.id}>
                <td>
                  {reviewed.includes(o.id) ? (
                    <button type="button" className="lw-linkbtn" onClick={() => onSource(o.id)}>
                      {o.title}
                    </button>
                  ) : (
                    <a href={catalogueSource(o.id)?.url} target="_blank" rel="noopener noreferrer">
                      {o.title}
                    </a>
                  )}
                  <div className="mt-0.5 text-muted-foreground">{o.areas?.basis}</div>
                </td>
                <td style={{ width: 260 }}>
                  {(o.enabling ?? []).map(enablingText).join('; ') || 'No enabling section recorded'}
                </td>
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
    </div>
  )
}

/** Under an order's map: the sections it is made under and the districts it covers. */
function OrderLinksLine({ order }: { order: OrderLinks }) {
  const areas = order.areas
  return (
    <p className="lw-small" data-testid="order-links">
      <b>Made under: </b>
      {(order.enabling ?? []).map(enablingText).join('; ') || 'No enabling section recorded'}
      <b> · Covers: </b>
      {areas?.scope === 'province' ? 'the whole province' : (areas?.districts ?? []).map(districtName).join(', ')}
      <span className="lw-muted" style={{ display: 'block' }}>
        {areas?.basis}
      </span>
    </p>
  )
}
