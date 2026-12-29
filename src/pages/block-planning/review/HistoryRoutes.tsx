import { lazy, Suspense, useState } from 'react'
import {
  ChevronRight,
  CircleDashed,
  FileSearch,
  FileText,
  Trees,
  MapPinned,
  ScanLine,
  Axe,
  Layers,
  Shrub,
  NotebookPen,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExceptionClaim } from '@/components/legal/ExceptionClaim'
import { evidenceRows } from '@/lib/legal/readingAids'
import { exceptionKey } from '@/lib/legal/ruleQuotes'
import { setClaim } from '@/lib/legal/review/caseEdits'
import { STATUS_WORDS, STANDING_WORDS } from '@/lib/legal/review/wording'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { releaseKey, type Pack, type Rule } from '../../../../packages/legal-rules/src/contract'
import { recordIdsOf } from '../acquire/record'
import type { Plan } from '../plan'
import { orderOn, selectedRelease, type HistoryEntry } from './history'
import { HistoricalFsp } from './HistoricalFsp'
import { pathways } from './pathways'
const ProvisionLink = lazy(() =>
  import('@/components/legal/ProvisionPreview').then((m) => ({ default: m.ProvisionLink })),
)

const names: Record<string, string> = {
  'salvage-or-natural': 'Salvage or natural disturbance',
  salvage: 'Salvage',
  sanitation: 'Sanitation',
  'natural-design': 'Natural disturbance design',
  'basal-retention': 'Basal area retention',
  'tree-lengths': 'Tree lengths and reserves',
  'fsp-result': 'FSP result or strategy',
  'fop-exemption': 'Operations plan exemption',
  'size-exception': 'Size exception',
  'tenure-exemption': 'Tenure exemption',
}
const groups = [
  { id: 'size', title: 'Cutblock size', icon: ScanLine, rules: ['limit-60', 'limit-40'] },
  { id: 'adjacent', title: 'Adjacency', icon: MapPinned, rules: ['adjacency'] },
  { id: 'retain', title: 'Wildlife trees', icon: Trees, rules: ['retention-block', 'retention-period'] },
  {
    id: 'pg',
    title: 'PG order',
    icon: Layers,
    rules: [
      'recruitment',
      'rationale',
      'protected-credit',
      'combined-units',
      'affected-stands',
      'younger-credit',
      'transition',
    ],
  },
]
const symbols: Record<string, typeof Trees> = {
  'salvage-or-natural': Axe,
  salvage: Axe,
  'natural-design': Trees,
  'basal-retention': Shrub,
  'fsp-result': FileText,
  'fop-exemption': NotebookPen,
  'tree-lengths': MapPinned,
}

export function HistoryRoutes({
  plan,
  entry,
  library,
  save,
  onReview,
}: {
  plan: Plan
  entry: HistoryEntry
  library: Pack[]
  save: (record: HistoryEntry) => void
  onReview: () => void
}) {
  const { review } = entry
  const practice = selectedRelease(entry, 'bc.fppr', library)
  const order = orderOn(review.date, library)
  const [groupId, setGroup] = useState(practice ? 'size' : 'pg')
  const [choice, setChoice] = useState('')
  const group = groups.find((g) => g.id === groupId)!
  const pg = groupId === 'pg'
  const pack = pg ? order : practice
  const rules = group.rules.flatMap((id) => pack?.rules.filter((r) => r.id === id) ?? [])
  const ids = recordIdsOf(plan, entry.block)
  const [ruleId, setRule] = useState('')
  const data = practice ? review.sets[releaseKey(practice)] : undefined
  const nar = data?.facts.find((f) => f.id === 'nar')?.value
  let findings
  try {
    findings = practice ? assess(review.date, [practice], data ? [data] : []).releases[0].findings : []
  } catch {
    return (
      <InlineAlert tone="warning">The recorded answers are unreadable. Check the event in Legal review.</InlineAlert>
    )
  }
  const rule =
    rules.find((r) => r.id === ruleId) ??
    rules.find((r) => findings.some((f) => f.rule === r.id && f.status === 'review_required')) ??
    rules[0]
  const finding = findings.find((f) => f.rule === rule?.id)
  const selected = finding && 'exception' in finding ? finding.exception : undefined
  const routes = pg
    ? rules.map((r) => ({ id: r.id, title: r.title, provision: r.provision }))
    : (rule?.exceptions?.map((e) => ({ id: e.id, title: names[e.id] ?? e.label, provision: e.provision })) ?? [])
  const pick = routes.find((t) => t.id === choice) ?? routes.find((t) => t.id === selected?.id) ?? routes[0]
  const ref = pg ? rules.find((r) => r.id === pick?.id) : rule
  const exception = ref?.exceptions?.find((e) => e.id === pick?.id)
  const source = pack?.sources.find((s) => s.id === (exception ?? ref)?.source)
  const steps = pg
    ? pathways(plan, undefined, undefined)
        .find((p) => p.id === ref?.provision)
        ?.steps.map((s) => s.label)
    : undefined
  const items = pack && ref && exception ? evidenceRows(pack, ref, exception.id, review.date) : (steps ?? [])
  return (
    <div className="space-y-4">
      {!practice && (
        <InlineAlert tone="warning">
          No selected FPPR release covers {review.date}. Obtain the point-in-time regulation. Size, adjacency and
          wildlife tree pathways are withheld.
        </InlineAlert>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {groups.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === groupId}
            onClick={() => {
              setGroup(id)
              setChoice('')
              setRule('')
            }}
            className={cn(
              'flex flex-wrap items-center justify-center gap-2 rounded-lg border px-2 py-3 text-xs font-semibold',
              id === groupId
                ? 'border-info bg-info-surface text-info-foreground'
                : 'border-border bg-background hover:border-info hover:bg-info-surface',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {title}
          </button>
        ))}
      </div>
      {pack && rule ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {!pg &&
              rules.map((r) => (
                <Button
                  size="sm"
                  variant={r === rule ? 'default' : 'outline'}
                  aria-pressed={r === rule}
                  className={r === rule ? 'bg-info text-background hover:bg-info/90' : 'bg-background'}
                  key={r.id}
                  onClick={() => {
                    setRule(r.id)
                    setChoice('')
                  }}
                >
                  {r.id.startsWith('limit-')
                    ? r.id.slice(6) + ' ha'
                    : r.id === 'retention-period'
                      ? 'Annual'
                      : r.id === 'retention-block'
                        ? 'Per block'
                        : '§65'}
                </Button>
              ))}
            {pg ? (
              <p className="text-xs text-muted-foreground">
                Check Crown land, exclusions, transition and later orders. Review the full landscape in the main PG
                order section.
              </p>
            ) : (
              <>
                <Badge tone={finding?.status === 'review_required' ? 'warning' : 'neutral'}>
                  {finding ? STATUS_WORDS[finding.status] : 'Review needed'}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  FPPR §{rule.provision} · {pack.version}
                  {groupId === 'size' && typeof nar === 'number' && (
                    <strong className="ml-2 text-foreground">
                      {nar} ha NAR ·{' '}
                      {nar === Number(rule.id.slice(6))
                        ? 'at the threshold'
                        : Math.abs(nar - Number(rule.id.slice(6))).toLocaleString('en-CA', {
                            maximumFractionDigits: 3,
                          }) +
                          ' ha ' +
                          (nar > Number(rule.id.slice(6)) ? 'over' : 'under') +
                          ' the threshold'}
                    </strong>
                  )}
                </span>
              </>
            )}
          </div>
          {!pg && (
            <p className="text-xs text-muted-foreground">
              {groupId === 'size' ? 'Confirm the region and site-plan net area to be reforested (NAR). ' : ''}Explore
              the evidence below. Select a claim only on a raised finding.
            </p>
          )}
          <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]">
            <div
              className="space-y-1 rounded-lg border border-border bg-background p-2 shadow-sm"
              aria-label="Pathway options"
            >
              {routes.map((t) => {
                const Icon = symbols[t.id] ?? FileSearch
                return (
                  <button
                    type="button"
                    key={t.id}
                    aria-pressed={t.id === pick?.id}
                    onClick={() => setChoice(t.id)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg border p-2.5 text-left text-xs',
                      t.id === pick?.id
                        ? 'border-info bg-info-surface text-info-foreground'
                        : 'border-transparent hover:bg-muted',
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{t.title}</span>
                      <span className="text-muted-foreground">
                        {pg ? '' : '§'}
                        {t.provision}
                        {selected?.id === t.id ? ' · Claim recorded' : ''}
                      </span>
                    </span>
                    <ChevronRight className="size-3.5 shrink-0" />
                  </button>
                )
              })}
            </div>
            {ref && pick && source && (
              <div className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-4 text-xs leading-relaxed shadow-sm">
                <p className="flex items-center gap-2 font-semibold uppercase tracking-wide text-muted-foreground">
                  <FileSearch className="size-4" />
                  Evidence to check
                </p>
                <h3 className="text-base font-semibold">{pick.title}</h3>
                <p>{exception?.label ?? ref.title}</p>
                <Suspense fallback={pick.provision}>
                  <ProvisionLink
                    citation={{
                      sourceUrl: source.url,
                      sourceTitle: source.title,
                      provision: pick.provision,
                      rule: {
                        pack: pack.id,
                        id: exception ? exceptionKey(ref.id, exception.id) : ref.id,
                        version: pack.version,
                      },
                    }}
                  />
                </Suspense>
                {exception?.decidedBy && (
                  <p>
                    <strong>Decision</strong> · {exception.decidedBy}
                  </p>
                )}
                {items.length ? (
                  <ul className="space-y-2 border-t border-border pt-3">
                    {items.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <CircleDashed className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EvidenceFacts pack={pack} rule={ref} />
                )}
                {pick.id === 'fsp-result' && (
                  <HistoricalFsp statement={ids.fsp} date={review.date} provision={pick.provision} />
                )}
                {!pg && (
                  <Button size="sm" variant="outline" onClick={onReview}>
                    Open legal review <ChevronRight className="size-3.5" />
                  </Button>
                )}
              </div>
            )}
          </div>
          {!pg && finding?.status === 'review_required' && (
            <div className="space-y-3 rounded-lg border border-border bg-background p-3 text-xs shadow-sm">
              <p className="font-semibold">
                Claim for {rule.title} · {selected ? STANDING_WORDS[selected.standing] : 'None recorded'}
              </p>
              <ExceptionClaim
                key={rule.id}
                pack={pack}
                rule={rule}
                finding={finding}
                date={review.date}
                onChange={(claim) => save({ ...entry, review: setClaim(review, pack, rule.id, claim) })}
              />
            </div>
          )}
        </div>
      ) : (
        <InlineAlert tone="info">
          {pg
            ? 'The PG order is outside the stored dates for this event. Check earlier instruments.'
            : 'This pathway has no selected release for the event. Check coverage in Legal review.'}
        </InlineAlert>
      )}
    </div>
  )
}

function EvidenceFacts({ rule, pack }: { rule: Rule; pack: Pack }) {
  const keys = new Set(rule.when.flat().map((p) => p.fact))
  return (
    <ul className="space-y-2">
      {pack.facts
        .filter((f) => keys.has(f.id))
        .map((f) => (
          <li key={f.id}>{f.label}</li>
        ))}
    </ul>
  )
}
