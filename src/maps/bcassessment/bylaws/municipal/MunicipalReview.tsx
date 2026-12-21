import { useState } from 'react'
import { municipalFindingsReport } from '@ahzs645/legalkit/municipal'
import { encodeFindingsReport } from '@ahzs645/legalkit/rules'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CheckboxField, FORM_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { heritageEvidence } from '../heritageEvidence'
import type { ParcelScreen } from '../screen'
import { ZONING_EXHIBITS } from '../zoningExhibits'
import { ZONING_AMENDMENTS } from '../zoningHistory'
import url from './catalogue.json?url'
import contracts from './contracts.json'
import { evaluate, type Review } from './engine'
import {
  banks,
  forms,
  fields,
  keys,
  labels,
  observation,
  projectSchema,
  questions,
  vancouverDay,
  verifyCatalogue,
  work,
  type Catalogue,
  type Project,
  type Site,
} from './model'
import { housingForm, usesFor } from './zoning'

interface Props {
  pid: string | null
  address: string
  screen: ParcelScreen
}
const sources = { exhibits: ZONING_EXHIBITS, amendments: ZONING_AMENDMENTS }
const link = 'text-primary underline underline-offset-2'
const grid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2'
const order = keys(labels)
const initial = (): Project => projectSchema.parse({ date: observation.observed, work: [] })

export function MunicipalReview({ screen, pid, address }: Props) {
  const [catalogue, setCatalogue] = useState<Catalogue>()
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle')
  const heritage = heritageEvidence(pid)
  async function load() {
    if (status === 'loading' || catalogue) return
    setStatus('loading')
    try {
      const response = await fetch(url)
      if (!response.ok) throw Error('Unavailable')
      const bytes = await response.arrayBuffer()
      if (globalThis.crypto?.subtle) {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
        if (Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join('') !== observation.catalogue)
          throw Error('Changed source')
      }
      setCatalogue(verifyCatalogue(JSON.parse(new TextDecoder().decode(bytes))))
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
  }
  const site: Site = {
    ...screen,
    legal: screen.cityParcel?.legal,
    pid,
    address,
    heritage: heritage?.designation?.description ?? (heritage ? 'Legacy heritage area.' : undefined),
  }
  return (
    <details
      className="rounded-md border bg-background p-3"
      onToggle={(e) => {
        if (e.currentTarget.open && status === 'idle') void load()
      }}
    >
      <summary className="cursor-pointer font-semibold">Project and bylaw review</summary>
      {status === 'loading' && <InlineAlert loading>Loading municipal rules…</InlineAlert>}
      {status === 'failed' && (
        <InlineAlert tone="warning">
          Municipal rules could not be verified.{' '}
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </InlineAlert>
      )}
      {catalogue && <ProjectPanel c={catalogue} site={site} />}
    </details>
  )
}

function ProjectPanel({ c, site }: { c: Catalogue; site: Site }) {
  const [p, set] = useState(initial)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const parsed = projectSchema.safeParse(p)
  const valid = parsed.success
  const review = evaluate(c, site, valid ? p : { ...p, date: observation.observed, numbers: {} }, sources)
  const structures = ['principal', 'secondary', 'accessory']
  const choices = usesFor(c, review.zones, p.role)
  const update = (patch: Partial<Project>) => {
    setError('')
    set({ ...p, ...patch })
  }
  async function restore(file: File) {
    try {
      if (file.size > 2_000_000) throw Error()
      const saved = JSON.parse(await file.text())
      if (
        !site.pid ||
        ![review.format, 'pgmaps-municipal-1'].includes(saved.format) ||
        saved.pid !== site.pid ||
        !saved.current
      )
        throw Error()
      const restored = projectSchema.parse(saved.project)
      if (restored.work.filter((w) => structures.includes(w)).length > 1) throw Error()
      setNotice(
        'Recalculated the saved inputs with this parcel’s loaded maps and the installed rules.' +
          (saved.engineRevision !== review.engineRevision
            ? ' The original engine differs or was unversioned. Compare results before relying on them.'
            : ''),
      )
      set(restored)
      setError('')
    } catch {
      setError('Choose an exported review for this PID with valid project inputs.')
    }
  }
  return (
    <div className="mt-3 space-y-3">
      <p>
        Screen a proposal for <strong>{site.address || site.pid || 'this parcel'}</strong>. Public register checked{' '}
        {observation.observed}.{' '}
        {globalThis.crypto?.subtle ? 'Verified catalogue digest.' : 'Catalogue digest unavailable.'} Findings are
        provisional or unresolved. Confirm the signed bylaws, current amendments and permits with the City.
      </p>
      {notice && <InlineAlert>{notice}</InlineAlert>}
      {p.date !== vancouverDay() && review.current && (
        <InlineAlert tone="warning">
          Using the {p.date} public snapshot. Today is {vancouverDay()}. This is a dated comparison only.
        </InlineAlert>
      )}
      <p>
        Available snapshot dates · {[...observation.previous, observation.observed].join(', ')}. Map loaded ·{' '}
        {site.capturedAt ?? 'time unavailable'}. These layers do not establish historical zoning.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          Review date
          <input
            className={FORM_INPUT_CLASS}
            type="date"
            value={p.date}
            onChange={(e) => update({ date: e.target.value })}
          />
        </label>
        {p.date !== vancouverDay() && (
          <Button size="sm" variant="outline" onClick={() => update({ date: vancouverDay() })}>
            Check today
          </Button>
        )}
        {p.date !== observation.observed && (
          <Button size="sm" variant="outline" onClick={() => update({ date: observation.observed })}>
            Use {observation.observed} snapshot
          </Button>
        )}
      </div>
      {review.current && (
        <>
          <fieldset className="space-y-2">
            <legend className="font-semibold">Planned work</legend>
            <p className="text-muted-foreground">
              Use one building at a time. Combine it with other activities and repeat for each proposed lot or
              structure. Save first, since changing structures clears measurements.
            </p>
            <div className={grid}>
              {keys(work).map((k) => (
                <CheckboxField
                  key={k}
                  label={work[k]}
                  checked={p.work.includes(k)}
                  onCheckedChange={(on) => {
                    const switching = on && structures.includes(k) && p.work.some((w) => structures.includes(w))
                    update({
                      work: on
                        ? [...p.work.filter((w) => !switching || !structures.includes(w)), k]
                        : p.work.filter((w) => w !== k),
                      ...(switching
                        ? { numbers: {}, answers: {}, use: '', role: 'principalUse', form: 'unknown' }
                        : {}),
                      ...(!on && structures.includes(k)
                        ? { numbers: {}, use: '', form: 'unknown', role: 'principalUse' }
                        : {}),
                      ...(k === 'secondary' ? { use: '', role: 'principalUse' } : {}),
                    })
                  }}
                />
              ))}
            </div>
          </fieldset>
          {p.work.some((w) =>
            ['principal', 'secondary', 'accessory', 'change', 'subdivision', 'alteration'].includes(w),
          ) && (
            <div className="space-y-2">
              <label className="block">
                Development type
                <StyledSelect
                  aria-label="Development type"
                  value={p.form}
                  onValueChange={(v) => update({ form: v as Project['form'] })}
                  options={keys(forms).map((value) => ({ value, label: forms[value] }))}
                />
              </label>
              {p.work.includes('secondary') ? (
                <p>Use · secondary dwelling</p>
              ) : (
                <>
                  <label className="block">
                    Use category
                    <StyledSelect
                      aria-label="Use category"
                      value={p.role}
                      onValueChange={(v) => update({ role: v as Project['role'], use: '' })}
                      options={[
                        { value: 'principalUse', label: 'Principal' },
                        { value: 'secondaryUse', label: 'Secondary' },
                      ]}
                    />
                  </label>
                  <label className="block">
                    Proposed use
                    <StyledSelect
                      aria-label="Proposed use"
                      className="w-full"
                      value={p.use || 'unknown'}
                      onValueChange={(v) =>
                        update({
                          use: v === 'unknown' ? '' : v,
                          form: p.role === 'principalUse' && p.form === 'unknown' ? (housingForm(v) ?? p.form) : p.form,
                        })
                      }
                      options={[{ value: 'unknown', label: 'Select a defined use' }, ...choices]}
                    />
                  </label>
                </>
              )}
            </div>
          )}
          {!!p.work.length && (
            <>
              <details className="space-y-2">
                <summary className="cursor-pointer font-semibold">
                  Site facts and exceptions · {review.questions.filter((q) => p.answers[q] === undefined).length}{' '}
                  unanswered
                </summary>
                <p>Use confirmed evidence. Utility lines alone cannot establish a connection.</p>
                <div className={grid}>
                  {review.questions.map((k) => (
                    <label key={k}>
                      {questions[k]}
                      <StyledSelect
                        aria-label={questions[k]}
                        value={String(p.answers[k] ?? 'unknown')}
                        options={[
                          { value: 'unknown', label: 'Unknown' },
                          { value: 'true', label: 'Yes' },
                          { value: 'false', label: 'No' },
                        ]}
                        onValueChange={(v) =>
                          update({ answers: { ...p.answers, [k]: v === 'unknown' ? undefined : v === 'true' } })
                        }
                      />
                    </label>
                  ))}
                </div>
                {p.work.includes('trees') && (
                  <label className="block">
                    Bank and use
                    <StyledSelect
                      aria-label="Bank and use"
                      value={p.bank}
                      onValueChange={(v) => update({ bank: v as Project['bank'] })}
                      options={keys(banks).map((value) => ({ value, label: banks[value] }))}
                    />
                  </label>
                )}
              </details>
              {!!review.fields.length && (
                <details className="space-y-2">
                  <summary className="cursor-pointer font-semibold">
                    Measurements · {review.fields.filter((k) => p.numbers[k] === undefined).length} blank
                  </summary>
                  <p>
                    Assessment footprint {site.parcelArea.toLocaleString('en-CA', { maximumFractionDigits: 2 })} m².
                    Enter surveyed or design values. Leave unknown or irrelevant fields blank.
                  </p>
                  <div className={grid}>
                    {review.fields.map((k) => (
                      <label key={k}>
                        {fields[k]}
                        <input
                          className={FORM_INPUT_CLASS}
                          type="number"
                          min="0"
                          step="any"
                          value={p.numbers[k] ?? ''}
                          onChange={(e) =>
                            update({
                              numbers: {
                                ...p.numbers,
                                [k]: e.target.value === '' ? undefined : e.target.valueAsNumber,
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <label className="block">
                Evidence or exception references
                <textarea
                  className={FORM_INPUT_CLASS + ' min-h-16'}
                  value={p.evidence}
                  maxLength={2000}
                  onChange={(e) => update({ evidence: e.target.value })}
                />
              </label>
            </>
          )}
        </>
      )}
      {!valid ? (
        <InlineAlert tone="warning">{parsed.error.issues[0].message}</InlineAlert>
      ) : (
        <Findings review={review} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={!valid || !review.current || !review.evidence}
          onClick={() =>
            downloadText(
              JSON.stringify(review, null, 2),
              'pg-bylaws-' + (site.pid ?? 'parcel') + '-' + p.date + '.json',
              'application/json',
            )
          }
        >
          Save review
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!valid}
          onClick={() => {
            try {
              const report = municipalFindingsReport(review, 'City of Prince George, BC')
              downloadText(encodeFindingsReport(report), 'pg-findings-' + p.date + '.json', 'application/json')
              setError('')
            } catch {
              setError('Could not verify the findings for export. Save the full review to inspect the inputs.')
            }
          }}
        >
          Export LegalKit findings
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            set(initial())
            setNotice('')
            setError('')
          }}
        >
          Reset inputs
        </Button>
      </div>
      {site.pid && (
        <label className="block">
          Reload project inputs from a saved review
          <input
            type="file"
            className="block w-full"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void restore(file)
              e.target.value = ''
            }}
          />
        </label>
      )}
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      <p className="text-muted-foreground">
        {!review.current && 'Only a read-only findings report is available for this date or jurisdiction. '}
        Saved reviews include the address, PID, legal description and project notes. Reloading recalculates locally.
        LegalKit exports are read-only. Check both files for site details before sharing.
      </p>
      <Register c={c} />
    </div>
  )
}

function Findings({ review: r }: { review: Review }) {
  return (
    <section aria-label="Municipal findings" className="space-y-2">
      <p className="font-semibold" aria-live="polite">
        {r.current ? (r.zones.join(' / ') || 'Zoning unknown') + ' · ' : ''}
        {r.findings.length} findings
      </p>
      {r.zoneOptions.length > 1 && (
        <InlineAlert tone="warning">
          Compare these alternatives separately. Confirm the applicable zone with Planning before using any comparison.
          <ul>
            {r.zoneOptions.map((o) => (
              <li key={o.code}>
                <strong>{o.code}</strong> · {o.sources.join(', ')}
              </li>
            ))}
          </ul>
        </InlineAlert>
      )}
      {order.map((status) => {
        const group = r.findings.filter((f) => f.status === status)
        if (!group.length) return null
        return (
          <details
            key={status}
            open={['conflict', 'outside', 'unavailable'].includes(status)}
            className="border-t pt-2"
          >
            <summary className="cursor-pointer">
              <Badge tone={['within', 'inactive', 'info'].includes(status) ? 'neutral' : 'warning'}>
                {labels[status]} · {group.length}
              </Badge>
            </summary>
            <ul className="mt-2 space-y-2">
              {group.map((f, i) => (
                <li key={f.id + i}>
                  <p className="font-semibold">{f.title}</p>
                  <p>
                    {f.evidenceLevel === 'provisional' ? 'Provisional' : 'Unresolved'}
                    {f.conditionalStatus && ' · If this zone applies · ' + labels[f.conditionalStatus]}
                  </p>
                  <p>{f.detail}</p>
                  <a
                    className={link}
                    href={r.sources[f.bylaw].url + '#page=' + f.page}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Bylaw {f.bylaw} · {f.clause} · PDF p. {f.page}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )
      })}
      {r.contractLeads.map((row) => (
        <ContractLead key={row.number} row={row} />
      ))}
      <details className="border-t pt-2">
        <summary className="cursor-pointer font-semibold">Amendments by review date · {r.history.length}</summary>
        <p>
          Current parcel links and mapped exhibits can miss changes in lot boundaries. Verify the enactment,
          commencement, later amendments and continued lawful use. A missing match is inconclusive.
        </p>
        {r.history.map((h) => (
          <div key={h.number} className="mt-2 space-y-1">
            <a className={link} target="_blank" rel="noreferrer" href={r.sources['7850'].url + '#page=' + h.page}>
              {h.adopted} · {h.number} · {h.basis}
              {h.targets.length ? ' · ' + h.targets.join(' / ') : ''}
            </a>
            <p>{h.purpose}</p>
            {h.sources.map((s, i) => (
              <p key={i}>
                <a className={link} href={s.source} target="_blank" rel="noreferrer">
                  Exhibit
                </a>
                {s.adoption && (
                  <>
                    {' '}
                    ·{' '}
                    <a className={link} href={s.adoption} target="_blank" rel="noreferrer">
                      Adoption
                    </a>
                  </>
                )}
              </p>
            ))}
          </div>
        ))}
      </details>
    </section>
  )
}

function ContractLead({ row }: { row: (typeof contracts)[number] }) {
  return (
    <span className="block">
      Land use contract discharge · {row.number} · {row.date}.{' '}
      <a className={link} href={row.packet.url} target="_blank" rel="noreferrer">
        Council packet
      </a>
      {' · '}
      <a className={link} href={row.minutes.url} target="_blank" rel="noreferrer">
        Adoption minutes
      </a>
      . {row.note}
    </span>
  )
}

function Register({ c }: { c: Catalogue }) {
  const [query, search] = useState('')
  const [limit, show] = useState(10)
  const results = c.register.filter((r) =>
    (r.number + ' ' + r.title).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <details className="space-y-2 border-t pt-2">
      <summary className="cursor-pointer font-semibold">City register · {c.register.length} records</summary>
      <p>
        Directory only. Confirm status, amendments and effective dates. {Object.keys(c.sources).length} source PDFs
        support the automated review.
      </p>
      <input
        aria-label="Search City bylaws"
        className={FORM_INPUT_CLASS}
        placeholder="Bylaw number or title"
        value={query}
        onChange={(e) => {
          search(e.target.value)
          show(10)
        }}
      />
      <p>{results.length} matches</p>
      {results.slice(0, limit).map((r) => (
        <p key={r.id}>
          <a className={link} href={'https://www.princegeorge.ca/node/' + r.id} target="_blank" rel="noreferrer">
            {r.title}
          </a>{' '}
          · {r.adopted || 'Date unknown'}
          {r.missing ? ' · PDF missing from register' : r.weak ? ' · Check scanned pages' : ''}
          {contracts
            .filter((row) => row.number === r.number)
            .map((row) => (
              <ContractLead key={row.number} row={row} />
            ))}
        </p>
      ))}
      {limit < results.length && (
        <Button size="sm" variant="outline" onClick={() => show(limit + 20)}>
          Show more
        </Button>
      )}
    </details>
  )
}
