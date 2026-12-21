import { useState } from 'react'
import { Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { order } from '../../forest-patches/project'
import { countingUnit } from '../plan'
import type { Rules } from './methods'
import type { PatchMethods } from './usePatchMethods'

function summary(r: Rules) {
  const inputs = { all: 'all recorded disturbances', harvest: 'harvests only', 'no-fire': 'fires excluded' }[r.inputs]
  const merge = r.method === 'touch' ? 'touching only' : r.stages.map((s) => s.buffer * 2).join(' / ') + ' m gaps'
  return `${r.minAge}–${r.maxAge} yr · ${inputs} · ${merge} · ${r.size === 'young' ? 'young area' : 'merged shape'} for size`
}

export function ComparisonInfo({ methods: m }: { methods: PatchMethods }) {
  const [open, setOpen] = useState(false)
  const { plan, reference, trial, stage, shown, impact } = m
  const { area } = plan
  return (
    <PanelDialog
      title="About this comparison"
      subtitle={[area.district, area.ndu, shown.year].filter(Boolean).join(' · ')}
      size="md"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label="About this comparison"
          title="Sources, methods and limits"
        >
          <Info />
        </Button>
      }
    >
      <div className="space-y-4 break-words p-4 text-sm leading-relaxed">
        <section className="space-y-1">
          <h3 className="font-semibold">Inventory and boundary</h3>
          <p>{area.source || 'No inventory source recorded.'}</p>
          {area.snapshotDate && <p>Inventory date · {area.snapshotDate}</p>}
          <p>
            {area.unit?.source ||
              (area.unit
                ? 'Reporting boundary supplied with the plan.'
                : 'No reporting boundary. All supplied young area counts.')}
          </p>
          {area.unit && (
            <p>
              {countingUnit(plan)
                ? 'Whole patches determine size. Only young ground inside the boundary contributes hectares. Merge counts include outside neighbours.'
                : 'Patches are clipped to the boundary before merging.'}
            </p>
          )}
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">{impact ? 'With and without the block' : 'Reference and trial'}</h3>
          <p>
            {impact
              ? 'Both sides use the same year and rules. Only the selected block is removed from the first run.'
              : 'Both methods use the same year and schedule.'}
          </p>
          <p>
            <strong>{m.options[m.base].name}</strong>
            <br />
            {summary(reference)}
          </p>
          {!impact && (
            <p>
              <strong>
                {m.draft ? 'Custom draft' : m.options[m.choice].name}
                {stage ? ' · through stage ' + stage : ''}
              </strong>
              <br />
              {summary(stage ? { ...trial, stages: trial.stages.slice(0, stage) } : trial)}
            </p>
          )}
          <p>
            Share divides each class’s young hectares by all young hectares on that side, including unclassified ground.
            Count includes each contributing patch once. Gaps between openings add no young hectares.
          </p>
        </section>
        <section className="space-y-1">
          <h3 className="font-semibold">Planning context</h3>
          <p>
            This preview leaves the assessment unchanged. Check the applicable order, tenure and plan before using these
            results. A local window cannot establish a landscape trend.
          </p>
          <p>
            The{' '}
            <a className="underline" target="_blank" rel="noreferrer" href={order.source.url + '#page=11'}>
              Prince George TSA order, Objective C
            </a>{' '}
            addresses the distribution by natural disturbance sub-unit within each forest district. Include eligible
            stand-initiating disturbances such as fire when assessing the landscape.
          </p>
        </section>
      </div>
    </PanelDialog>
  )
}
