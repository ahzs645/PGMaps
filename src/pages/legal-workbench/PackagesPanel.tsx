import { useMemo, useState, type ChangeEvent } from 'react'
import { authoringSchema, releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import example from '../../../packages/legal-rules/examples/water-monitoring.json'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { covers } from '@/lib/legal/review/releaseHistory'
import { REVIEW_SCOPES, type ReviewScopeId } from '@/lib/legal/review/scopes'
import { downloadText } from '@/lib/download'
import { instrumentRows, timelineSpan, type InstrumentRow, type ReleaseRow } from './packageIndex'
import { LwDialog, Pill, Timeline, TimelineAxis, longDate } from './parts'

const save = (data: unknown, file: string) => downloadText(JSON.stringify(data, null, 2), file, 'application/json')

export type Filter = 'all' | ReviewScopeId | 'installed'

export interface PackagesPanelProps {
  library: readonly Pack[]
  selected: readonly string[]
  date: string
  onSelect: (pack: Pack, on: boolean) => void
  /** Installing releases: the workbench only. Absent, the install row is left out. */
  onInstall?: (e: ChangeEvent<HTMLInputElement>) => void
  /** The filter it opens on, such as the selected case's scope; key the panel to change it later. */
  initialFilter?: Filter
  /** One short line in place of the full introduction, for a pane beside a review. */
  compact?: boolean
  /** Who the ticked releases belong to, in the use column's heading. */
  useLabel?: string
}

/** Every instrument in the library: its releases along one time axis, what each holds, and which the case uses. */
export function PackagesPanel({
  library,
  selected,
  date,
  onSelect,
  onInstall,
  initialFilter = 'all',
  compact,
  useLabel = 'Use',
}: PackagesPanelProps) {
  const rows = useMemo(() => instrumentRows(library), [library])
  const span = useMemo(() => timelineSpan(rows), [rows])
  const [filter, setFilter] = useState<Filter>(initialFilter)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<ReleaseRow | null>(null)
  const q = query.trim().toLowerCase()
  const shown = rows.filter(
    (r) =>
      (filter === 'all' || (filter === 'installed' ? !r.inProfile : r.scopes.includes(filter))) &&
      (!q || `${r.title} ${r.id} ${r.description}`.toLowerCase().includes(q)),
  )
  const filters: { id: Filter; label: string; n: number }[] = [
    { id: 'all', label: 'Every package', n: rows.length },
    ...(Object.keys(REVIEW_SCOPES) as ReviewScopeId[]).map((id) => ({
      id,
      label: REVIEW_SCOPES[id].label,
      n: rows.filter((r) => r.scopes.includes(id)).length,
    })),
    { id: 'installed', label: 'Not in the profile', n: rows.filter((r) => !r.inProfile).length },
  ]
  return (
    <div className="lw-panel">
      <section className="lw-section" aria-labelledby="lw-packs-h">
        <h2 id="lw-packs-h">Package by package</h2>
        {!compact && (
          <p className="lw-muted">
            A package is one instrument’s rules as JSON: its questions, its rules with the provision and quoted words
            each rests on, and the exceptions the law makes. Each instrument keeps a current release and the dated
            releases that read the law as it stood earlier; a case uses the one whose window holds its date. Tick a
            release to use it in the review.
          </p>
        )}
        <div className="lw-legend" aria-label="Timeline legend">
          <span>
            <i className="lw-sw accent" />
            Current release
          </span>
          <span>
            <i className="lw-sw screen" />
            Dated release, the law as it stood
          </span>
          <span>
            <i className="lw-sw" style={{ background: 'var(--lw-hl)' }} />
            The case’s date, {longDate(date)}
          </span>
        </div>
        {compact && (
          <p className="lw-muted lw-small">
            Each instrument’s releases along one axis, the case’s date marked. Tick a release to read the case against
            it; a case uses the one whose window holds its date.
          </p>
        )}
        {onInstall && (
          <div className="lw-btns">
            <label className="lw-field" style={{ minWidth: 240 }}>
              <span>Install JSON packs</span>
              <input
                className="lw-file"
                type="file"
                accept=".json,application/json"
                multiple
                aria-label="Install JSON packs"
                onChange={onInstall}
              />
              <small>Installed releases are saved in this browser.</small>
            </label>
            <button
              type="button"
              className="lw-btn"
              onClick={() => save(authoringSchema(), 'legal-pack-v1.schema.json')}
            >
              Download schema
            </button>
            <button type="button" className="lw-btn" onClick={() => save(example, 'example-water-monitoring.json')}>
              Download example pack
            </button>
          </div>
        )}
        <div className="lw-chiprow" role="group" aria-label="Show packages">
          {filters
            .filter((f) => f.n > 0 || f.id === 'all')
            .map((f) => (
              <button
                key={f.id}
                type="button"
                className="lw-tab"
                aria-pressed={filter === f.id}
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
                <span className="lw-count">{f.n}</span>
              </button>
            ))}
          <input
            className="lw-input"
            style={{ maxWidth: 240 }}
            type="search"
            placeholder="Find a package"
            aria-label="Find a package"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </section>
      <div className="lw-packs" data-testid="lw-packages">
        {shown.map((row) => (
          <InstrumentCard
            key={row.id}
            useLabel={useLabel}
            compact={compact}
            row={row}
            span={span}
            date={date}
            selected={selected}
            onSelect={onSelect}
            onOpen={setOpen}
          />
        ))}
        {!shown.length && <p className="lw-muted">No package matches.</p>}
      </div>
      <PackageDialog release={open} library={library} onClose={() => setOpen(null)} />
    </div>
  )
}

function InstrumentCard({
  row,
  span,
  date,
  selected,
  onSelect,
  onOpen,
  useLabel,
  compact,
}: {
  useLabel: string
  compact?: boolean
  row: InstrumentRow
  span: { from: string; through: string }
  date: string
  selected: readonly string[]
  onSelect: (pack: Pack, on: boolean) => void
  onOpen: (r: ReleaseRow) => void
}) {
  const [all, setAll] = useState(false)
  const listed = all ? row.releases : row.releases.slice(0, 4)
  return (
    <article className="lw-pack" data-instrument={row.id}>
      <div className="lw-pack-head">
        <h3>{row.title}</h3>
        <span className="lw-btns" style={{ gap: 4 }}>
          {row.scopes.map((s) => (
            <Pill key={s} tone="accent">
              {REVIEW_SCOPES[s].label}
            </Pill>
          ))}
          {!row.inProfile && <Pill tone="gap">Installed here, not in the profile</Pill>}
        </span>
      </div>
      <div className="lw-stats">
        <span className="lw-mono">{row.id}</span>
        <span>
          <b>{row.rules}</b> rules
        </span>
        <span>
          <b>{row.exceptions}</b> exceptions
        </span>
        <span>
          <b>{row.facts}</b> questions
        </span>
        <span>
          <b>{row.releases.length}</b> release{row.releases.length === 1 ? '' : 's'}
        </span>
        <span>
          {row.from} → {row.through}
        </span>
      </div>
      {!compact && <p className="lw-small">{row.description}</p>}
      <div style={{ display: 'grid', gap: 4 }}>
        <Timeline span={span} releases={row.releases} marker={date} label={`${row.title}: release windows`} />
        <TimelineAxis span={span} />
      </div>
      <TableFrame>
        <EngineeringTable variant="text">
          <thead>
            <tr>
              <ColumnHeader label={useLabel} />
              <ColumnHeader label="Release" />
              <ColumnHeader label="Assesses" />
              <ColumnHeader label="Rules" className="w-16 text-right" />
              <ColumnHeader label="" />
            </tr>
          </thead>
          <tbody>
            {listed.map((r) => (
              <tr key={r.key}>
                <td style={{ width: 48 }}>
                  <input
                    type="checkbox"
                    aria-label={`${r.pack.title} · ${r.pack.version}`}
                    checked={selected.includes(r.key)}
                    onChange={(e) => onSelect(r.pack, e.target.checked)}
                  />
                </td>
                <td>
                  <span className="lw-mono">{r.pack.version}</span> {r.current && <Pill tone="accent">current</Pill>}
                  {!r.listed ? (
                    <Pill title="Kept so earlier records replay; a new case is not given it">superseded</Pill>
                  ) : (
                    covers(r.pack, date) && (
                      <Pill tone="gap">{date > r.through ? 'assumed on the case date' : 'holds the case date'}</Pill>
                    )
                  )}
                </td>
                <td>
                  {r.from} – {r.through}
                  {r.checkedOn && (
                    <div className="mt-0.5 text-muted-foreground">its sources checked unchanged on {r.checkedOn}</div>
                  )}
                </td>
                <td className="text-right tabular-nums">{r.pack.rules.length}</td>
                <td style={{ textAlign: 'right' }}>
                  <span className="lw-btns" style={{ justifyContent: 'flex-end', gap: 4 }}>
                    <button type="button" className="lw-btn small" onClick={() => onOpen(r)}>
                      Details
                    </button>
                    <button
                      type="button"
                      className="lw-btn small"
                      onClick={() => save(r.pack, releaseKey(r.pack) + '.json')}
                      aria-label={`Download ${r.key}`}
                    >
                      Download pack
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
      {row.releases.length > 4 && (
        <button type="button" className="lw-linkbtn lw-small" onClick={() => setAll(!all)}>
          {all ? 'Show the latest four' : `Show all ${row.releases.length} releases`}
        </button>
      )}
    </article>
  )
}

const FACT_TYPE: Record<string, string> = { boolean: 'Yes / no', number: 'Number', choice: 'Choice', text: 'Text' }

function PackageDialog({
  release,
  library,
  onClose,
}: {
  release: ReleaseRow | null
  library: readonly Pack[]
  onClose: () => void
}) {
  const p = release?.pack
  return (
    <LwDialog
      open={!!p}
      onClose={onClose}
      eyebrow="Package"
      title={p ? `${p.title} · ${p.version}` : ''}
      pill={release?.current ? <Pill tone="accent">current</Pill> : <Pill tone="screen">dated</Pill>}
      subtitle={
        release && (
          <>
            <span className="lw-mono">{release.key}</span> · assesses {release.from} to {release.through}
          </>
        )
      }
      footer={
        p && (
          <button type="button" className="lw-btn primary" onClick={() => save(p, releaseKey(p) + '.json')}>
            Download pack
          </button>
        )
      }
      testId="lw-package-dialog"
    >
      {p && (
        <>
          <p>{p.description}</p>
          {p.relatedPacks?.length ? (
            <dl className="lw-dl">
              {p.relatedPacks.map((link) => (
                <div key={link.id} style={{ display: 'contents' }}>
                  <dt>{library.find((o) => o.id === link.id)?.title ?? link.id}</dt>
                  <dd>{link.relationship}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <h3>Sources</h3>
          <ul className="lw-steps">
            {p.sources.map((s) => (
              <li key={s.id}>
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.title}
                </a>{' '}
                <span className="lw-muted lw-small">read {s.asOf}</span>
              </li>
            ))}
          </ul>
          <h3>Rules ({p.rules.length})</h3>
          <TableFrame>
            <EngineeringTable variant="text" aria-label={`Rules (${p.rules.length})`}>
              <tbody>
                {p.rules.map((r) => {
                  const source = p.sources.find((s) => s.id === r.source)
                  return (
                    <tr key={r.id}>
                      <td style={{ width: 120 }} className="lw-mono">
                        {r.provision}
                      </td>
                      <td>
                        <b>{r.title}</b>
                        <div className="mt-0.5 text-muted-foreground">{r.finding}</div>
                        {r.exceptions?.length ? (
                          <div className="mt-0.5 text-muted-foreground">
                            Exceptions:{' '}
                            {r.exceptions
                              .map(
                                (x) =>
                                  `${x.label} (${x.provision}, ${x.kind === 'decision' ? 'a decision' : 'by law'})`,
                              )
                              .join(' · ')}
                          </div>
                        ) : null}
                        {source && <div className="mt-0.5 text-muted-foreground">{source.title}</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <h3>Questions ({p.facts.length})</h3>
          <TableFrame>
            <EngineeringTable variant="text" aria-label={`Questions (${p.facts.length})`}>
              <tbody>
                {p.facts.map((f) => (
                  <tr key={f.id}>
                    <td style={{ width: 120 }}>
                      <Pill>{FACT_TYPE[f.type] ?? f.type}</Pill>
                    </td>
                    <td>
                      {f.label}
                      {f.unit ? ` (${f.unit})` : ''}
                      {f.choices && <div className="mt-0.5 text-muted-foreground">{f.choices.join(' · ')}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
        </>
      )}
    </LwDialog>
  )
}
