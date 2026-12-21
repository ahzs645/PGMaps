import { ToolDisclosure } from '@/components/ui/tool-section'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { roadFieldClass } from './Controls'
import { rankHarvest, type HarvestOption, type HarvestReview } from './harvestComparison'
import type { RoadProject, Coordinate } from './types'

const where = (at: Coordinate) => at[1].toFixed(5) + ', ' + at[0].toFixed(5)

export function HarvestResults({
  review,
  selected,
  choose,
  onDraft,
  project,
  currency,
}: {
  review: HarvestReview
  selected: HarvestOption | undefined
  choose: (id: string) => void
  onDraft: (o: HarvestOption) => void
  project: RoadProject
  currency: string
}) {
  const prices = useMemo(
    () =>
      new Intl.NumberFormat('en-CA', {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol',
        maximumFractionDigits: 2,
      }),
    [currency],
  )
  const money = (n: number | null) => (n === null ? 'Unpriced' : prices.format(n))
  const [notes, setNotes] = useState<Record<string, string>>({})
  const ranked = rankHarvest(review.options, notes)
  const rank = new Map(ranked.map((o, i) => [o.id, i + 1]))
  const [winner] = ranked
  const bestReach = review.options
    .slice()
    .sort((a, b) =>
      project.harvestPlanning?.targetUnit === 'm3'
        ? (b.service.servedM3 ?? -1) - (a.service.servedM3 ?? -1)
        : b.service.servedHa - a.service.servedHa,
    )[0]
  const download = () =>
    downloadText(
      JSON.stringify(
        {
          status: 'Planning screen only. No field approval or authorization.',
          project: project.name,
          currency,
          plan: project.harvestPlanning,
          network: project.totalCostPlanning,
          siteDecisions: notes,
          ranking: ranked.map((o) => o.id),
          ...review,
        },
        null,
        2,
      ),
      'block-access-review.json',
      'application/json',
    )
  return (
    <div data-testid="harvest-results" className="min-w-0 space-y-2 text-xs">
      <strong>
        {review.options.length} alternatives · {currency}
      </strong>
      {winner ? (
        <InlineAlert>
          Lowest eligible planning cost · Plan {review.options.indexOf(winner) + 1} · {money(winner.costs.total)}.{' '}
          {ranked.length} of {review.options.length} eligible with recorded assumptions.
        </InlineAlert>
      ) : (
        <InlineAlert tone="warning">
          {review.options.some((o) => o.service.met)
            ? 'No ranked option. Review failed checks, missing prices and unresolved site decisions.'
            : 'No option demonstrates the required service. Check the outlet, decks, harvest system and target.'}
        </InlineAlert>
      )}
      {bestReach && (
        <div className="flex flex-wrap gap-1">
          {winner && (
            <Button size="xs" variant="outline" onClick={() => choose(winner.id)}>
              Show lowest cost
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => choose(bestReach.id)}>
            Show most service ·{' '}
            {project.harvestPlanning?.targetUnit === 'm3' && bestReach.service.servedM3 !== null
              ? bestReach.service.servedM3.toFixed(0) + ' m³'
              : bestReach.service.servedHa.toFixed(2) + ' ha'}
          </Button>
        </div>
      )}
      {selected && (
        <>
          <div className="overflow-x-auto">
            <table aria-label="Harvest alternatives" className="w-full text-right text-2xs tabular-nums">
              <thead>
                <tr>
                  <th scope="col" className="text-left">
                    Plan
                  </th>
                  <th scope="col" className="px-1">
                    Served
                  </th>
                  <th scope="col" className="px-1">
                    Road / clearing
                  </th>
                  <th scope="col">Cost / review</th>
                </tr>
              </thead>
              <tbody>
                {review.options.map((o, i) => (
                  <tr key={o.id} className={selected === o ? 'border-t bg-muted' : 'border-t'}>
                    <th scope="row" className="py-1 text-left">
                      <Button
                        size="xs"
                        className="h-auto whitespace-normal px-1 py-1 text-left"
                        variant={selected === o ? 'default' : 'outline'}
                        aria-pressed={selected === o}
                        onClick={() => choose(o.id)}
                      >
                        {i + 1} · {o.roads.length === 1 ? 'Branch' : o.title}
                      </Button>
                    </th>
                    <td className="whitespace-nowrap px-1 py-1">
                      {o.service.servedHa.toFixed(2)} ha
                      <div>{o.service.servedM3?.toFixed(0) ?? '?'} m³</div>
                    </td>
                    <td className="whitespace-nowrap px-1 py-1">
                      {Math.round(o.roads.reduce((n, r) => n + (r.lengthM ?? 0), 0))} m
                      <div>{o.clearing === null ? '?' : (o.clearing / 10000).toFixed(2)} ha</div>
                    </td>
                    <td className="py-1">
                      {money(o.costs.total)}
                      <div className="font-semibold">
                        {o.failures.length
                          ? o.failures.length + ' failed'
                          : !o.service.met
                            ? 'Target unmet'
                            : rank.has(o.id)
                              ? 'Rank ' + rank.get(o.id)
                              : o.costs.total === null
                                ? 'Check rates'
                                : o.unknowns.length + ' to review'}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="font-semibold">
            Plan {review.options.indexOf(selected) + 1} · {selected.host} · {where(selected.junction)}
          </p>
          {selected.roads.length > 0 && <p>Route goal · {selected.roads[0].label}</p>}
          <p>
            {selected.exit.loaded && selected.exit.empty
              ? 'Connected · ' +
                Math.round(selected.exit.loaded.lengthM) +
                ' m loaded / ' +
                Math.round(selected.exit.empty.lengthM) +
                ' m return on existing roads'
              : 'No verified round trip'}
          </p>
          <p>
            {selected.exit.loaded?.roadIds
              .map((id) => project.context.find((f) => f.id === id)?.name ?? id)
              .join(' → ')}
          </p>
          <p>
            {selected.service.met ? 'Target met' : 'Target unmet'} ·{' '}
            {(selected.service.totalHa - selected.service.servedHa).toFixed(2)} ha unserved or unknown (red). Decks in
            amber. Loaded exit in teal, return in violet.
          </p>
          <p>
            {selected.decks
              .map((d) => 'Deck ' + where(d.centre) + ' · ' + d.meanSlopePercent.toFixed(1) + '% slope')
              .join(' / ')}
          </p>
          {selected.facts.length > 0 && <p>{selected.facts.join(' · ')}</p>}
          {selected.failures.map((f) => (
            <InlineAlert key={f} tone="warning">
              {f}
            </InlineAlert>
          ))}
          <ToolDisclosure
            key={selected.id}
            defaultOpen={selected.costs.total === null}
            label="Lifecycle cost"
            summary={money(selected.costs.total)}
          >
            <dl>
              {Object.entries(selected.costs.items).map(([k, v]) => (
                <div className="flex justify-between" key={k}>
                  <dt>{k}</dt>
                  <dd>{money(v)}</dd>
                </div>
              ))}
            </dl>
            {selected.perAdditionalM3 !== null && (
              <p>{money(selected.perAdditionalM3)} per additional served m³ over this host’s existing service.</p>
            )}
            {selected.service.lostHa > 0 && (
              <p>{selected.service.lostHa.toFixed(2)} ha of existing service lost. Incremental cost per m³ withheld.</p>
            )}
          </ToolDisclosure>
          <ul className="list-disc space-y-1 pl-4">
            {selected.unknowns.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          {!selected.failures.length && selected.unknowns.length > 0 && (
            <label className="block">
              Site decision or planning exception for the listed uncertainties
              <textarea
                className={roadFieldClass}
                rows={3}
                value={notes[selected.id] ?? ''}
                maxLength={2000}
                placeholder="Reviewer, evidence and assumptions"
                onChange={(e) => setNotes({ ...notes, [selected.id]: e.target.value })}
              />
            </label>
          )}
        </>
      )}
      {selected && selected.roads.length > 0 && rank.has(selected.id) && (
        <Button size="xs" variant="outline" onClick={() => onDraft(selected)}>
          Add selected plan as draft
        </Button>
      )}
      {review.rejected.map((r, i) => (
        <p key={i} className="break-words">
          <strong>
            {r.host} · {where(r.at)}
          </strong>{' '}
          — {r.reason}
        </p>
      ))}
      <p className="text-2xs text-muted-foreground">
        Planning only. Export to keep decisions before rerunning. Only an explicit draft selection adds roads. Haul
        authorization is separate.
      </p>
      <Button size="xs" variant="outline" onClick={download}>
        Export access review
      </Button>
    </div>
  )
}
