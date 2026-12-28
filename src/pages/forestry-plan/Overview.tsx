import { useMemo, useState } from 'react'
import { useAtom } from '@effect/atom-react'
import { MapPinned } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { insidePoint } from '@/lib/askMap/shapes'
import { areaId, areaLabel } from '@/lib/forestry/myDefaults/defaults'
import { chooseArea, useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { Plan } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { overall, spoken, type Given } from './answers'
import type { BlockFacts } from './auto/facts'
import { brief } from './brief'
import { groupsOf } from './auto/suggest'
import { TONES, TOPICS, VERDICTS } from './rulings'
import { m3, volumeOf } from './sales/saleFacts'
import { AboutSchedules, AboutTimeline, BlockTimeline, CompareSchedules } from './Schedules'
import { Suggest } from './Suggest'
import { shownGroupAtom } from './state/web'
import { checkIds, checks, currentNotes, selection, type Note } from './selection'

const columns = [...checkIds, 'impact'] as const
const labels: Record<(typeof columns)[number], string> = {
  'road-design': 'Road',
  'standards-unit-builder': 'Net area',
  'timber-volume': 'Volume',
  'thlb-impact': 'THLB',
  eca: 'ECA',
  'fuel-types': 'Fuel',
  'visual-quality': 'Views',
  impact: 'Impact',
}

const nameOf = (id: (typeof columns)[number]) => (id === 'impact' ? 'Block impact' : checks[id][0])
const NotChecked = () => (
  <span className="text-muted-foreground">
    <span aria-hidden="true">–</span>
    <span className="sr-only">Not checked</span>
  </span>
)

/**
 * Every block under one schedule, or those of one timber supply area or BCTS operating area: whether
 * each meets the rules and what each check found, the schedules side by side, or when each is cut and
 * grows up. A schedule is suggested for the ones shown.
 */
export function Overview({
  projectId,
  plan,
  rows,
  facts,
  answers: answersUnder,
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
  /** Every block's answers under a schedule. */
  answers: (scheduleId: string) => ReadonlyMap<string, Given[]>
  scheduleId: string
  blockId: string
  choose: (blockId: string) => void
  busy: boolean
  change: (edit: (parts: ProjectParts) => ProjectParts, added?: string) => Promise<void>
}) {
  const answers = useMemo(() => answersUnder(scheduleId), [answersUnder, scheduleId])
  const [view, setView] = useState<'blocks' | 'schedules' | 'timeline'>('blocks')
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
  const totals = {
    hectares: cut.reduce((sum, b) => sum + b.chosen.hectares, 0).toFixed(1),
    volume: measured.length
      ? m3(
          measured.reduce((sum, b) => sum + b.volume!, 0),
          cut.length - measured.length,
          cut.length,
        ) + ' m³'
      : '–',
  }
  const phone = useIsMobile()
  const navigate = useNavigate()
  const openGround = () => {
    const shapes = plan.blocks.flatMap((b) => {
      const chosen = selection(plan, b.id, scheduleId)
      return chosen ? [{ id: b.id, name: b.name, geometry: chosen.shape.geometry }] : []
    })
    const first = shapes.find((s) => group.blockIds.includes(s.id)) ?? shapes[0]
    const at = first && insidePoint(first.geometry)
    navigate('/dev/forestry/open-ground' + (at ? '?at=' + at.map((v) => v.toFixed(5)).join(',') : ''), {
      state: { openGround: { blocks: shapes.map(({ name, geometry }) => ({ name, geometry })) } },
    })
  }
  const shortOf = (id: string) =>
    (answers.get(id) ?? [])
      .filter((a) => spoken(a).verdict === 'short')
      .map((a) => TOPICS[a.topic])
      .join(', ')
  return (
    <section aria-label="All blocks">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-center text-lg font-semibold">
          <span>All blocks</span>
          <InfoTip label="About these figures">
            {view === 'schedules' ? (
              <AboutSchedules />
            ) : view === 'timeline' ? (
              <AboutTimeline />
            ) : (
              'Volume covers the whole block, closed ground included. THLB is an estimate. ECA is for the watershed closest to its limit, or the most cleared, so blocks can be in different ones. Fuel is the largest type. The Block tab has each check in full.'
            )}
          </InfoTip>
        </h2>
        <SegmentedControl
          label="View"
          size="sm"
          value={view}
          options={[
            { value: 'blocks', label: 'Checks' },
            { value: 'schedules', label: 'Schedules' },
            { value: 'timeline', label: 'Timeline' },
          ]}
          onChange={setView}
        />
        {groups.length > 0 && (
          <SelectField
            className={FORM_ROW_INPUT_CLASS}
            label="Blocks to show"
            hideLabel
            fieldClassName="min-w-28 flex-1 sm:ml-auto sm:w-64 sm:flex-none"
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
        )}
        {place && group.id !== (home && areaId(home)) && (
          <Button size="sm" variant="outline" onClick={() => chooseArea(place)}>
            Make this my area
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={openGround}>
          <MapPinned /> Open ground around them
        </Button>
      </div>
      {home && !group.id && places.length > 0 && !places.some((g) => g.id === areaId(home)) && (
        <p className="mt-1 text-xs text-muted-foreground">
          None of the checked blocks is in {areaLabel(home)}, your area, so every block is shown.
        </p>
      )}
      {view === 'schedules' ? (
        <CompareSchedules
          plan={plan}
          rows={rows}
          facts={facts}
          blockIds={group.blockIds}
          answers={answersUnder}
          scheduleId={scheduleId}
        />
      ) : view === 'timeline' ? (
        <BlockTimeline
          plan={plan}
          facts={facts}
          blockIds={group.blockIds}
          scheduleId={scheduleId}
          blockId={blockId}
          choose={choose}
        />
      ) : phone ? (
        <>
          <ul className="mt-2 divide-y border-y">
            {listed.map(({ chosen, ...b }) => {
              const saved = currentNotes(rows, plan, chosen.pick)
              const { verdict } = overall(answers.get(b.id) ?? [])
              const sale = plan.sales?.find((s) => s.id === b.sale)?.name
              return (
                <li key={b.id} className={'py-2.5 text-sm' + (b.id === blockId ? ' -mx-2 bg-muted/60 px-2' : '')}>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 text-left font-semibold text-primary underline"
                      aria-pressed={b.id === blockId}
                      onClick={() => choose(b.id)}
                    >
                      {b.name}
                    </button>
                    <Badge tone={TONES[verdict]}>{VERDICTS[verdict]}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[chosen.year ? 'Harvest ' + chosen.year : 'Not cut', chosen.hectares.toFixed(1) + ' ha', sale]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {shortOf(b.id) && <p className="text-xs">Falls short: {shortOf(b.id)}</p>}
                  <dl className="mt-1.5 grid grid-cols-4 gap-x-2 gap-y-1.5">
                    {columns.map((id) => {
                      const result = saved.find((n) => n.tool === id)
                      return (
                        <div key={id} className="min-w-0">
                          <dt className="text-xs text-muted-foreground">{labels[id]}</dt>
                          <dd className="tabular-nums">{result ? brief(result).cell : <NotChecked />}</dd>
                        </div>
                      )
                    })}
                  </dl>
                </li>
              )
            })}
          </ul>
          {cut.length > 1 && (
            <p className="mt-2 text-sm font-medium tabular-nums">
              {cut.length} cut · {totals.hectares} ha · {totals.volume}
            </p>
          )}
        </>
      ) : (
        <div className="relative mt-2 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Block</th>
                {plan.sales && <th className="px-2 font-medium">Sale</th>}
                <th className="px-2 font-medium">Harvest</th>
                <th className="px-2 text-right font-medium">Gross ha</th>
                <th className="px-2 font-medium">Rules</th>
                {columns.map((id) => (
                  <th key={id} className="px-2 text-right font-medium">
                    {labels[id]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {listed.map(({ chosen, ...b }) => {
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
                      <Badge tone={TONES[verdict]}>{VERDICTS[verdict]}</Badge>
                      {shortOf(b.id) && (
                        <span className="block max-w-44 whitespace-normal text-xs text-muted-foreground">
                          {shortOf(b.id)}
                        </span>
                      )}
                    </td>
                    {columns.map((id) => {
                      const result = saved.find((n) => n.tool === id)
                      return (
                        <td
                          key={id}
                          className="px-2 text-right tabular-nums"
                          title={result ? nameOf(id) + ': ' + result.summary : undefined}
                        >
                          {result ? brief(result).cell : <NotChecked />}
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
                  <td className="px-2 text-right tabular-nums">{totals.hectares}</td>
                  <td colSpan={columns.indexOf('timber-volume') + 1} />
                  <td className="px-2 text-right tabular-nums">{totals.volume}</td>
                  <td colSpan={columns.length - columns.indexOf('timber-volume') - 1} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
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
