import { ToolDisclosure } from '@/components/ui/tool-section'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { insetBox } from '@/components/ui/inset-box'
import { Field, NumberField, OptionalNumberField, RoadSelect } from './Controls'
import { FullCostSetupEditor } from './FullCostSetupEditor'
import { createTotalCostPlanningDefaults } from './fullCostPlanning'
import { defaultHarvestPlanning, type HarvestPlanning } from './harvestPlanning'
import { DEFAULT_VEHICLE_CHECK } from './sweptPath'
import type { SidebarProps } from './DesignSidebarBody'

export function HarvestFields({
  p,
  blockId,
  dirty,
  onDirty,
}: {
  p: SidebarProps
  blockId: string
  dirty: boolean
  onDirty: (d: boolean) => void
}) {
  const w = p.workspace
  const { project } = w
  const [plan, setPlan] = useState(() =>
    project.harvestPlanning?.blockId === blockId ? project.harvestPlanning : defaultHarvestPlanning(blockId, project),
  )
  const [network, setNetwork] = useState(() => {
    const base = project.totalCostPlanning ?? createTotalCostPlanningDefaults()
    const dest = project.haulDestination?.destination
    return base.outlet || !dest ? base : { ...base, outlet: dest.coordinate, outletRoadId: null }
  })
  const update = (change: Partial<HarvestPlanning>) => {
    setPlan({ ...plan, ...change })
    onDirty(true)
  }
  const save = () => {
    try {
      w.commitParsed(
        { ...project, harvestPlanning: plan, totalCostPlanning: network },
        'Set block service and network outlet',
        true,
      )
      onDirty(false)
      w.setError('')
    } catch (e) {
      w.setError(e instanceof Error ? e.message : 'Check harvest and haul inputs.')
    }
  }
  const areas = project.context.filter((f) => f.kind === 'harvest' && f.geometry.type === 'Polygon' && f.id !== blockId)
  return (
    <div className={insetBox({ padding: 'md' })}>
      <div className="space-y-2 text-xs">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Harvest system">
            <RoadSelect
              ariaLabel="Harvest system"
              value={plan.machine}
              onValueChange={(v) => update({ machine: v as HarvestPlanning['machine'], spurs: false })}
            >
              <option value="skidder">Ground skidder</option>
              <option value="forwarder">Forwarder</option>
              <option value="cable">Cable</option>
              <option value="mixed">Skidder + cable</option>
            </RoadSelect>
          </Field>
          <Field label="Serve at least">
            <RoadSelect
              ariaLabel="Service measure"
              value={plan.targetUnit}
              onValueChange={(v) => update({ targetUnit: v as HarvestPlanning['targetUnit'] })}
            >
              <option value="percent">Block %</option>
              <option value="ha">Hectares</option>
              <option value="m3">Volume m³</option>
            </RoadSelect>
          </Field>
          <NumberField
            label="Service target"
            value={plan.target}
            min={0.01}
            max={plan.targetUnit === 'percent' ? 100 : 1e9}
            onChange={(target) => update({ target })}
          />
          <OptionalNumberField
            label="Timber (m³/ha)"
            value={plan.density}
            min={0}
            max={3000}
            placeholder="unknown"
            onChange={(density) => update({ density })}
          />
        </div>
        {areas.length > 0 && (
          <ToolDisclosure label={<>Volume by harvest polygon</>}>
            <p>Overlapping polygons use the first entered density. Other cells use the block rate above.</p>
            {areas.map((a) => (
              <OptionalNumberField
                key={a.id}
                label={a.name + ' (m³/ha)'}
                value={plan.areas.find((t) => t.id === a.id)?.density ?? null}
                min={0}
                max={3000}
                placeholder="block rate"
                onChange={(v) =>
                  update({
                    areas:
                      v === null
                        ? plan.areas.filter((t) => t.id !== a.id)
                        : plan.areas.some((t) => t.id === a.id)
                          ? plan.areas.map((t) => (t.id === a.id ? { ...t, density: v } : t))
                          : [...plan.areas, { id: a.id, density: v }],
                  })
                }
              />
            ))}
          </ToolDisclosure>
        )}
        <ToolDisclosure
          label={
            <>
              Deck and truck limits · {plan.widthM} × {plan.lengthM} m
            </>
          }
        >
          <p>
            {(w.alignment.vehicleCheck ?? DEFAULT_VEHICLE_CHECK).vehicle.name} · Check planning defaults against the
            site and truck.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['widthM', 'Deck width (m)', 5, 200],
                ['lengthM', 'Deck length (m)', 5, 200],
                ['maxMeanSlopePercent', 'Mean slope (%)', 0.5, 50],
                ['radiusM', 'Steer radius (m)', 3, 200],
                ['hostWidthM', 'Host width (m)', 1, 60],
                ['flareM', 'Corner flare (m)', 0, 100],
                ['sightM', 'Required sight (m)', 1, 500],
                ['matchM', 'Vertical tolerance (m)', 0, 10],
              ] as const
            ).map(([key, label, min, max]) => (
              <NumberField
                key={key}
                label={label}
                value={plan[key]}
                min={min}
                max={max}
                onChange={(n) => update({ [key]: n })}
              />
            ))}
          </div>
          {plan.flareM > 0 && (
            <OptionalNumberField
              label="Flare allowance ($/junction)"
              value={plan.flareCost}
              min={0}
              max={1e9}
              placeholder="unpriced"
              onChange={(flareCost) => update({ flareCost })}
            />
          )}
        </ToolDisclosure>
        <ToolDisclosure
          label={
            <>
              Lifecycle rates ·{' '}
              {
                ['maintenance', 'deactivation', 'extraction', 'deckCost'].filter(
                  (k) => plan[k as keyof HarvestPlanning] === null,
                ).length
              }{' '}
              missing
            </>
          }
        >
          <p>Use project currency and lifetime amounts for new work. Enter zero for costs included elsewhere.</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['maintenance', 'Maintenance ($/m)'],
                ['deactivation', 'Deactivation ($/m)'],
                ['extraction', 'Extraction ($/m³)'],
                ['deckCost', 'Setup ($/deck)'],
              ] as const
            ).map(([key, label]) => (
              <OptionalNumberField
                key={key}
                label={label}
                value={plan[key]}
                min={0}
                max={1e9}
                placeholder="unpriced"
                onChange={(n) => update({ [key]: n })}
              />
            ))}
          </div>
        </ToolDisclosure>
        <ToolDisclosure label={<>Network outlet and haul · {network.outlet ? 'set' : 'required'}</>}>
          {project.haulDestination?.destination && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setNetwork({ ...network, outlet: project.haulDestination!.destination!.coordinate, outletRoadId: null })
                onDirty(true)
              }}
            >
              Use {project.haulDestination.destination.name}
            </Button>
          )}
          {p.onPickOnPlan && (
            <Button
              variant="outline"
              size="xs"
              onClick={() =>
                p.onPickOnPlan?.('Pick the haul outlet on an existing road.', (at) => {
                  setNetwork({ ...network, outlet: at, outletRoadId: null })
                  onDirty(true)
                })
              }
            >
              Pick outlet on map
            </Button>
          )}
          <FullCostSetupEditor
            workspace={w}
            planning={network}
            blockAccess
            onChange={(v) => {
              setNetwork(v)
              onDirty(true)
            }}
            onReviewRoads={() => p.onShowExistingRoads?.()}
          />
        </ToolDisclosure>
        {plan.machine !== 'cable' && plan.machine !== 'mixed' && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={plan.spurs} onChange={(e) => update({ spurs: e.target.checked })} />
            Try one connected spur if short of target
          </label>
        )}
        <p className="text-2xs text-muted-foreground">
          Compares the selected site and one other interior site, up to two tie-ins per site and two decks per line.
          Network settings are shared with Complete costs.
        </p>
        <Button size="xs" variant="outline" className="w-full" disabled={!!w.busy || !dirty} onClick={save}>
          {dirty ? 'Apply harvest inputs' : 'Harvest inputs saved'}
        </Button>
      </div>
    </div>
  )
}
