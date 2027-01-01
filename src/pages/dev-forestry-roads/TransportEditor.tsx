import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { ToolSection } from '@/components/ui/tool-section'
import { Field, NumberField, OptionalNumberField, roadFieldClass, RoadSelect } from './Controls'
import { projectCurrency } from './costPlaces/projectLocation'
import { TRANSPORT_LIMITS as limits, withoutMill, type TransportPlan } from './transportPlan'
import type { RoadProject } from './types'

const row = 'grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] items-end gap-2'
const yearField = { min: 1900, max: 2300, precision: 0, step: 1, updateOn: 'commit' } as const
const optional = { min: 0, max: limits.rate, updateOn: 'commit', placeholder: 'Enter rate' } as const

function replace<T>(rows: T[], index: number, next: Partial<T>) {
  return rows.map((item, i) => (i === index ? { ...item, ...next } : item))
}

interface TransportEditorProps {
  project: RoadProject
  firstRoad: string
  year: number
  error?: string
  onPlan: (next: TransportPlan | undefined) => void
}

/** Optional project data. Opening the designer alone must never create a road schedule. */
export function TransportEditor({ project, firstRoad, year, error, onPlan }: TransportEditorProps) {
  const plan = project.transportPlan
  const currency = projectCurrency(project.costLocation)
  const available = project.alignments
    .filter((a) => a.id !== project.designPlaceholderId && !a.mappedRoad)
    .map((a) => ({ value: a.id, label: a.name }))
  const unscheduled = available.filter((r) => !plan?.roads.some((o) => o.roadId === r.value))
  const scheduled = available.filter((r) => plan?.roads.some((o) => o.roadId === r.value))
  const start = () => {
    const opening = Math.max(1900, Math.min(year, 2300))
    onPlan({
      currency,
      endYear: Math.min(2300, opening + 4),
      roads: [{ roadId: firstRoad, year: opening, upkeep: null }],
      mills: [],
      lots: [],
    })
  }
  const patch = (edit: Partial<TransportPlan>) => {
    if (plan) onPlan({ ...plan, ...edit })
  }
  const addRoad = () => {
    if (!plan || !unscheduled.length) return
    patch({ roads: [...plan.roads, { roadId: unscheduled[0].value, year: plan.endYear, upkeep: null }] })
  }
  const addMill = () => {
    if (!plan) return
    patch({
      mills: [...plan.mills, { name: '', capacity: null }],
      lots: plan.lots.map((l) => ({ ...l, rates: [...l.rates, null] })),
    })
  }
  const addDelivery = () => {
    if (!plan || !scheduled.length) return
    patch({
      lots: [
        ...plan.lots,
        {
          roadId: scheduled[0].value,
          year: plan.endYear,
          volume: null,
          product: '',
          rates: plan.mills.map(() => null),
        },
      ],
    })
  }
  const count = (n: number, item: string, plural = item + 's') => n + ' ' + (n === 1 ? item : plural)
  const summary = plan
    ? error
      ? 'Check inputs'
      : [
          count(plan.roads.length, 'road'),
          count(plan.mills.length, 'mill'),
          count(plan.lots.length, 'delivery', 'deliveries'),
        ].join(' · ')
    : 'Optional · schedule roads and timber deliveries'
  return (
    <ToolSection
      title="Transport plan"
      summary={summary}
      className={`${insetBox({ padding: 'none' })} overflow-hidden [&>section]:border-0`}
      help="The schedule adds project-wide annual costs and network development to the available datasets. Include only roads you plan to build. Each road opens once and stays in service through the final year. Maintenance starts in the opening year. Overlapping routes count separately. Save the project to retain this schedule."
    >
      {!plan ? (
        <Button size="sm" variant="outline" onClick={start}>
          Schedule this road
        </Button>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <NumberField
              {...yearField}
              label="Last year"
              value={plan.endYear}
              onChange={(n) => patch({ endYear: Math.round(n) })}
            />
            <Button size="sm" variant="ghost" onClick={() => onPlan(undefined)}>
              Clear transport plan
            </Button>
          </div>
          {error && (
            <p className="text-xs text-warning" role="status">
              {error}
            </p>
          )}
          {currency !== plan.currency && (
            <Button size="sm" variant="outline" onClick={() => patch({ currency })}>
              Use reviewed prices in {currency} without conversion
            </Button>
          )}
          {plan.roads.map((r, i) => {
            const edit = (next: Partial<typeof r>) => patch({ roads: replace(plan.roads, i, next) })
            return (
              <div key={i} className={row}>
                <Field label="Road">
                  <RoadSelect
                    ariaLabel={`Scheduled road ${i + 1}`}
                    options={available.filter((a) => a.value === r.roadId || unscheduled.includes(a))}
                    value={r.roadId}
                    placeholder="Choose road"
                    onValueChange={(roadId) => edit({ roadId })}
                  />
                </Field>
                <NumberField
                  {...yearField}
                  label="Opening year"
                  value={r.year}
                  onChange={(n) => edit({ year: Math.round(n) })}
                />
                <OptionalNumberField
                  {...optional}
                  label={`Maintenance (${plan.currency}/km/yr)`}
                  value={r.upkeep}
                  onChange={(upkeep) => edit({ upkeep })}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove road ${i + 1} from schedule`}
                  onClick={() => patch({ roads: plan.roads.filter((_, j) => i !== j) })}
                >
                  Remove road
                </Button>
              </div>
            )
          })}
          {unscheduled.length > 0 && plan.roads.length < limits.roads && (
            <Button size="sm" variant="outline" onClick={addRoad}>
              Add road
            </Button>
          )}
          <h4 className="flex items-center gap-1 border-t pt-3 text-xs font-medium">
            Timber deliveries
            <InfoTip label="About timber deliveries">
              Enter total freight prices per cubic metre from origin to mill. Leave a price blank to exclude that
              destination. Each year, deliveries can split between eligible mills to minimize freight costs within
              annual capacities. Check routes and seasonal access separately.
            </InfoTip>
          </h4>
          {plan.mills.map((m, i) => (
            <div className={row} key={i}>
              <Field label="Mill">
                <input
                  className={roadFieldClass}
                  maxLength={80}
                  value={m.name}
                  onChange={(e) => patch({ mills: replace(plan.mills, i, { name: e.target.value }) })}
                />
              </Field>
              <OptionalNumberField
                {...optional}
                label="Capacity (m³/yr)"
                max={limits.volume}
                placeholder="Enter capacity"
                value={m.capacity}
                onChange={(capacity) => patch({ mills: replace(plan.mills, i, { capacity }) })}
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove mill ${i + 1}`}
                onClick={() => onPlan(withoutMill(plan, i))}
              >
                Remove mill
              </Button>
            </div>
          ))}
          {plan.lots.map((lot, i) => {
            const edit = (next: Partial<typeof lot>) => patch({ lots: replace(plan.lots, i, next) })
            return (
              <div key={i} className={insetBox({ tone: 'muted' })}>
                <div className={row}>
                  <Field label="Origin road">
                    <RoadSelect
                      ariaLabel={`Origin road for delivery ${i + 1}`}
                      options={scheduled}
                      value={lot.roadId}
                      placeholder="Choose origin"
                      onValueChange={(roadId) => edit({ roadId })}
                    />
                  </Field>
                  <NumberField
                    {...yearField}
                    label="Delivery year"
                    value={lot.year}
                    onChange={(n) => edit({ year: Math.round(n) })}
                  />
                  <Field label="Product">
                    <input
                      className={roadFieldClass}
                      maxLength={80}
                      value={lot.product}
                      onChange={(e) => edit({ product: e.target.value })}
                    />
                  </Field>
                  <OptionalNumberField
                    {...optional}
                    label="Volume (m³)"
                    max={limits.volume}
                    placeholder="Enter volume"
                    value={lot.volume}
                    onChange={(volume) => edit({ volume })}
                  />
                </div>
                <div className={`${row} mt-2`}>
                  {plan.mills.map((mill, j) => (
                    <OptionalNumberField
                      {...optional}
                      key={j}
                      label={`${mill.name || 'Mill ' + (j + 1)} (${plan.currency}/m³)`}
                      placeholder="Excluded"
                      value={lot.rates[j]}
                      onChange={(rate) => edit({ rates: lot.rates.map((v, k) => (j === k ? rate : v)) })}
                    />
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove delivery ${i + 1}`}
                    onClick={() => patch({ lots: plan.lots.filter((_, j) => i !== j) })}
                  >
                    Remove delivery
                  </Button>
                </div>
              </div>
            )
          })}
          <div className="flex flex-wrap gap-2">
            {plan.mills.length < limits.mills && (
              <Button size="sm" variant="outline" onClick={addMill}>
                Add mill
              </Button>
            )}
            {plan.mills.length > 0 && plan.lots.length < limits.lots && (
              <Button size="sm" variant="outline" disabled={!scheduled.length} onClick={addDelivery}>
                Add delivery
              </Button>
            )}
          </div>
        </>
      )}
    </ToolSection>
  )
}
