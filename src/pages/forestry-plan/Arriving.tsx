import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, NumberField, SelectField } from '@/components/ui/form-field'
import type { PlanDesign } from '@/components/forestry/PlanLink'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { lineLengthM } from '../block-planning/crossings/geometry'
import { entryOf, shapeOf, standWindow } from '../block-planning/plan'
import { changeParts, type ProjectInfo, type Workspace } from '../block-planning/store'
import { heldBlock, joinDesign, reachText, roadReach } from './design'

/** A road and its blocks sent from another tool. Nothing joins the plan until the person says what and how. */
export function Arriving({
  design,
  workspace,
  done,
  close,
}: {
  design: PlanDesign
  workspace: Workspace
  done: (project: ProjectInfo) => void
  close: () => void
}) {
  const { plan, project } = workspace
  const { first, last } = standWindow(plan)
  const road = design.road
  const [blocks, setBlocks] = useState(() => design.blocks.map((_, i) => i))
  const [year, setYear] = useState(first)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const inPlan = plan.blocks.map((b) => ({
    id: b.id,
    name: b.name,
    geometry: shapeOf(b, entryOf(plan, plan.reviewSchedule, b.id)).geometry,
    cut: entryOf(plan, plan.reviewSchedule, b.id).year !== null,
  }))
  const targets = road
    ? [
        ...blocks.map((i) => ({
          value: 'added:' + i,
          name: design.blocks[i].name,
          geometry: design.blocks[i].geometry,
        })),
        ...inPlan.filter((b) => b.cut).map((b) => ({ value: 'plan:' + b.id, name: b.name, geometry: b.geometry })),
      ]
    : []
  // Suggest the block the road reaches. A road that reaches none is kept without one.
  const [chosen, setChosen] = useState<string | null>(null)
  const [nearest] = useState(() => {
    if (!road) return ''
    let best = ''
    let most = 0
    for (const t of targets) {
      const { inside } = roadReach(road, t.geometry)
      if (inside > most) {
        most = inside
        best = t.value
      }
    }
    return best || (targets[0]?.value ?? '')
  })
  const serves = [chosen ?? nearest].find((v) => v === '' || targets.some((t) => t.value === v)) ?? ''
  const adding = blocks.some((i) => !heldBlock(plan, design.blocks[i].geometry))
  const years = !adding || (Number.isInteger(year) && year >= first && year <= last)
  async function add() {
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      const target = serves
        ? serves.startsWith('plan:')
          ? { plan: serves.slice(5) }
          : { added: Number(serves.slice(6)) }
        : null
      const updated = await changeParts(project, (parts) =>
        joinDesign(parts, design, { blocks, year, road: { keep: true, serves: target } }, new Date().toLocaleString()),
      )
      done(updated)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not add this to the plan.')
      setBusy(false)
    }
  }
  const schedule = plan.schedules.find((s) => s.id === plan.reviewSchedule)
  return (
    <section
      aria-label="Add to your plan"
      className="mb-4 space-y-3 rounded-lg border border-primary/40 bg-card p-4 text-sm text-card-foreground shadow-sm [overflow-wrap:anywhere] sm:p-6"
    >
      <h2 className="text-lg font-semibold">Add to {project.name}</h2>
      <p className="text-muted-foreground">From {design.source}</p>
      {road && (
        <p>
          <span className="font-semibold">{road.name}</span> ·{' '}
          {Math.round(lineLengthM(road.geometry.coordinates)).toLocaleString()} m of road
        </p>
      )}
      {design.blocks.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="font-medium">Blocks drawn with it</legend>
          {design.blocks.map((block, i) => {
            const held = heldBlock(plan, block.geometry)
            return (
              <label key={i} className="flex min-h-9 items-center gap-2">
                <input
                  type="checkbox"
                  checked={blocks.includes(i)}
                  onChange={() =>
                    setBlocks((list) => (list.includes(i) ? list.filter((n) => n !== i) : [...list, i].sort()))
                  }
                />
                <span>
                  {block.name} · {blockAreaHa(block.geometry).toFixed(2)} ha gross
                  {held && ' · already in the plan as ' + held.name}
                </span>
              </label>
            )
          })}
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {adding && (
          <NumberField
            label={'Harvest year in ' + schedule?.name}
            value={year}
            min={first}
            max={last}
            step={1}
            onValueChange={setYear}
          />
        )}
        {road && (
          <SelectField
            className={FORM_ROW_INPUT_CLASS}
            label="Block this road serves"
            value={serves}
            onValueChange={setChosen}
          >
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.name} ({reachText(road, t.geometry)})
              </option>
            ))}
            <option value="">No block yet. Keep the road in the project</option>
          </SelectField>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || !years || (!road && !blocks.length)} onClick={() => void add()}>
          Add to plan
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={close}>
          Not now
        </Button>
      </div>
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
    </section>
  )
}
