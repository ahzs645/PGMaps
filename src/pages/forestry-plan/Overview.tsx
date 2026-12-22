import { useAtom } from '@effect/atom-react'
import { Check } from 'lucide-react'
import { areaId, areaLabel } from '@/lib/forestry/myDefaults/defaults'
import { chooseArea, useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import type { Plan } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { overall, type Given } from './answers'
import type { BlockFacts } from './auto/facts'
import { groupsOf } from './auto/suggest'
import { VERDICTS } from './rulings'
import { m3, volumeOf } from './sales/saleFacts'
import { Suggest } from './Suggest'
import { shownGroupAtom } from './state/web'
import { checkIds, checks, currentNotes, selection, type Note } from './selection'

const columns = [...checkIds, 'impact'] as const
const labels: Record<(typeof columns)[number], string> = {
  'road-design': 'Road',
  'standards-unit-builder': 'Net area',
  'timber-volume': 'Volume m³',
  'thlb-impact': 'THLB',
  eca: 'ECA',
  'fuel-types': 'Fuel',
  'visual-quality': 'Views',
  impact: 'Impact',
}

const tones = { meets: 'success', short: 'danger', settle: 'warning', none: 'neutral' } as const

/**
 * Every block under one schedule, or those of one timber supply area or BCTS operating area: whether
 * each meets the rules, which checks it has, and a schedule suggested for the ones shown.
 */
export function Overview({
  projectId,
  plan,
  rows,
  facts,
  answers,
  scheduleId,
  blockId,
  choose,
  busy,
  change,
}: {
  projectId: string
  plan: Plan
  rows: Note[]
  facts: BlockFacts[]
  answers: ReadonlyMap<string, Given[]>
  scheduleId: string
  blockId: string
  choose: (blockId: string) => void
  busy: boolean
  change: (edit: (parts: ProjectParts) => ProjectParts, added?: string) => Promise<void>
}) {
  const schedule = plan.schedules.find((s) => s.id === scheduleId)
  const [picked, setPicked] = useAtom(shownGroupAtom)
  const mine = useMyDefaults()
  const home = mine.area
  // A person's own area is shown until they choose otherwise in this project.
  const shown = picked?.projectId === projectId ? picked.id : home && areaId(home)
  const groups = groupsOf(plan, scheduleId, facts)
  // Timber sales are listed too, but they are not places.
  const places = groups.filter((g) => g.area)
  const group = groups.find((g) => g.id === shown) ?? {
    id: '',
    label: 'All blocks',
    blockIds: plan.blocks.map((b) => b.id),
  }
  const place = 'area' in group ? group.area : undefined
  const listed = plan.blocks
    .filter((b) => group.blockIds.includes(b.id))
    .map((b) => ({ ...b, chosen: selection(plan, b.id, scheduleId)!, volume: volumeOf(plan, rows, b.id, scheduleId) }))
  const cut = listed.filter((b) => b.chosen.active)
  const measured = cut.filter((b) => b.volume !== undefined)
  return (
    <section aria-label="All blocks">
      <h2 className="text-lg font-semibold">All blocks · {schedule?.name}</h2>
      {groups.length > 0 && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <SelectField
            label="Show"
            fieldClassName="w-full max-w-sm"
            value={group.id}
            onValueChange={(id) => setPicked({ projectId, id })}
          >
            <option value="">All blocks ({plan.blocks.length})</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label} ({g.blockIds.length})
              </option>
            ))}
          </SelectField>
          {place && group.id !== (home && areaId(home)) && (
            <Button size="sm" variant="outline" onClick={() => chooseArea(place)}>
              Make this my area
            </Button>
          )}
        </div>
      )}
      {home && !group.id && places.length > 0 && !places.some((g) => g.id === areaId(home)) && (
        <p className="mt-1 text-xs text-muted-foreground">
          None of the checked blocks is in {areaLabel(home)}, your area, so every block is shown.
        </p>
      )}
      <div className="mt-2 relative overflow-x-auto">
        <table className="w-full whitespace-nowrap text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">Block</th>
              {plan.sales && <th className="px-2 font-medium">Sale</th>}
              <th className="px-2 font-medium">Harvest</th>
              <th className="px-2 text-right font-medium">Gross ha</th>
              <th className="px-2 font-medium">Rules</th>
              {columns.map((id) => (
                <th key={id} className="px-2 text-center font-medium">
                  {labels[id]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {listed.map(({ chosen, volume, ...b }) => {
              const saved = currentNotes(rows, plan, chosen.pick)
              const { verdict, words } = overall(answers.get(b.id) ?? [])
              return (
                <tr key={b.id} className={b.id === blockId ? 'bg-muted/60' : undefined}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                    <button
                      type="button"
                      className="text-primary underline"
                      aria-pressed={b.id === blockId}
                      onClick={() => choose(b.id)}
                    >
                      {b.name}
                    </button>
                  </th>
                  {plan.sales && (
                    <td className="whitespace-nowrap px-2">{plan.sales.find((s) => s.id === b.sale)?.name ?? '–'}</td>
                  )}
                  <td className="whitespace-nowrap px-2">{chosen.year ?? 'Not cut'}</td>
                  <td className="px-2 text-right tabular-nums">{chosen.hectares.toFixed(1)}</td>
                  <td className="whitespace-nowrap px-2" title={words}>
                    <Badge tone={tones[verdict]}>{VERDICTS[verdict]}</Badge>
                  </td>
                  {columns.map((id) => {
                    const result = saved.find((n) => n.tool === id)
                    const name = id === 'impact' ? 'Block impact' : checks[id][0]
                    return (
                      <td
                        key={id}
                        className="px-2 text-center"
                        title={result ? name + ': ' + result.summary : undefined}
                      >
                        {result && id === 'timber-volume' && volume !== undefined ? (
                          <span className="tabular-nums">{volume.toLocaleString('en-CA')}</span>
                        ) : result ? (
                          <>
                            <Check className="mx-auto size-4 text-primary" aria-hidden="true" />
                            <span className="sr-only">{result.auto ? 'Worked out' : 'Saved'}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground" aria-label="Not checked">
                            –
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
          {cut.length > 1 && (
            <tfoot>
              <tr className="border-t font-medium">
                <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                  {cut.length} cut
                </th>
                {plan.sales && <td />}
                <td />
                <td className="px-2 text-right tabular-nums">
                  {cut.reduce((sum, b) => sum + b.chosen.hectares, 0).toFixed(1)}
                </td>
                <td colSpan={columns.indexOf('timber-volume') + 1} />
                <td className="px-2 text-center tabular-nums">
                  {m3(
                    measured.reduce((sum, b) => sum + b.volume!, 0),
                    cut.length - measured.length,
                    cut.length,
                  )}
                </td>
                <td colSpan={columns.length - columns.indexOf('timber-volume') - 1} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <Suggest
        key={scheduleId + group.id + JSON.stringify(mine)}
        plan={plan}
        scheduleId={scheduleId}
        group={group}
        facts={facts}
        busy={busy}
        change={change}
      />
    </section>
  )
}
