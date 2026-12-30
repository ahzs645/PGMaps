import { ArrowLeft, Check, CheckCheck, ChevronLeft, ChevronRight, ClipboardList, Navigation, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField, SelectField } from '@/components/ui/form-field'
import { KeyValueRows, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { ConditionRow, RiskBadge, Trend, type Scene } from './ConditionUI'
import { useLine } from './transmission'
import { locationAt, reading, timeSteps, type Condition } from './scenario'
import type { Plans } from './state/visit'

export type { Plans } from './state/visit'
interface Props {
  scene: Scene
  onHover: (condition: Condition | null) => void
  onClose: () => void
  plans: Plans
  onPlan: (condition: Condition) => void
}

export function PlanDialog({
  condition,
  plans,
  onChange,
  onClose,
}: {
  condition: Condition
  plans: Plans
  onChange: (plans: Plans) => void
  onClose: () => void
}) {
  const plan = plans[condition.id]
  return (
    <DialogShell
      title={plan ? 'Edit mission' : 'New mission'}
      subtitle={condition.action}
      onClose={onClose}
      className="!max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          {plan && (
            <Button
              variant="ghost"
              onClick={() => {
                const next = { ...plans }
                delete next[condition.id]
                onChange(next)
              }}
            >
              Remove
            </Button>
          )}
          <Button type="submit" form="cw-mission">
            {plan ? 'Save changes' : 'Plan mission'}
          </Button>
        </div>
      }
    >
      <form
        id="cw-mission"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          onChange({ ...plans, [condition.id]: { method: String(data.get('method')), time: String(data.get('time')) } })
        }}
      >
        <KeyValueRows
          rows={[
            { label: 'Location', value: condition.site },
            { label: 'Asset', value: condition.asset },
          ]}
        />
        <SelectField label="Inspection method" name="method" defaultValue={plan?.method}>
          <option>Drone survey</option>
          <option>Field inspection</option>
          <option>Satellite review</option>
        </SelectField>
        <FormField label="Start time on August 14 (local)">
          <input
            type="time"
            name="time"
            required
            defaultValue={plan?.time ?? '14:00'}
            className="w-full rounded-md border bg-background p-2 text-sm"
          />
        </FormField>
        <p className="text-xs text-muted-foreground">
          This simulated mission stays on this page until you reload. No crew will be dispatched.
        </p>
      </form>
    </DialogShell>
  )
}

function Overview({ scene, onHover, plans, onPlan }: Props) {
  const { sites: conditions } = useLine()
  const alerts = conditions.filter((c) => !scene.acknowledged.includes(c.id) && reading(c, scene.hour).risk !== 'Low')
  const missions = conditions.filter((c) => plans[c.id] || alerts.includes(c))
  return (
    <>
      <SidebarSection title="Conditions" actions={<span className="cw-count">{conditions.length}</span>}>
        {conditions.map((c) => (
          <ConditionRow key={c.id} condition={c} scene={scene} onHover={onHover} />
        ))}
      </SidebarSection>
      <SidebarSection title="Open alerts" actions={<span className="cw-count">{alerts.length}</span>}>
        {alerts.map((c) => (
          <ResultRow
            key={c.id}
            className="cw-row cw-alert"
            title={c.alert}
            subtitle={`${c.site} · ${c.asset}`}
            dotColor={reading(c, scene.hour).color}
            trailing={<ChevronRight size={16} />}
            onClick={() => scene.onSelect(c)}
          />
        ))}
        {!alerts.length && (
          <p className="cw-empty">
            <CheckCheck size={15} />
            No open alerts at this time
          </p>
        )}
      </SidebarSection>
      <SidebarSection title="Missions" actions={<ClipboardList size={15} />}>
        {missions.map((c) => {
          const plan = plans[c.id]
          return (
            <ResultRow
              key={c.id}
              className="cw-row"
              title={c.action}
              subtitle={plan ? `${plan.method} · ${plan.time}` : `Suggested · ${c.site}`}
              trailing={<span className="cw-btn">{plan ? 'Edit' : 'Plan'}</span>}
              onClick={() => onPlan(c)}
            />
          )
        })}
        {!missions.length && <p className="cw-empty">Select a condition to plan a mission.</p>}
      </SidebarSection>
    </>
  )
}

function Details({ scene, condition, plans, onPlan }: Props & { condition: Condition }) {
  const { hour, onSelect, acknowledged, onAcknowledge } = scene
  const { value, color } = reading(condition, hour)
  const done = acknowledged.includes(condition.id)
  const plan = plans[condition.id]
  const { sites: conditions } = useLine()
  const point = locationAt(condition, hour)
  const index = conditions.indexOf(condition)
  return (
    <>
      <SidebarSection>
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-medium">{condition.name}</h2>
            <p className="text-sm text-muted-foreground">{condition.site}</p>
          </div>
          <RiskBadge condition={condition} hour={hour} />
        </div>
        <div className="cw-metric">
          <div>
            <strong style={{ color: cssPictureColour(color) }}>{value}</strong> {condition.unit}
            <div>{condition.metric}</div>
          </div>
          <span>{timeSteps[hour * 4].label}</span>
        </div>
        <Trend condition={condition} hour={hour} large />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          {['00:00', '06:00', '12:00', '18:00', '00:00'].map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
        <p className="mt-4 text-[13px] leading-relaxed text-neutral-300">{condition.description}</p>
      </SidebarSection>
      <SidebarSection title="Location">
        <KeyValueRows
          className="mb-4"
          rows={[
            { label: 'Asset', value: condition.asset },
            { label: 'Coordinates', value: `${+point[1].toFixed(5)}° N, ${-point[0].toFixed(5)}° W` },
            {
              label: condition.decreasing ? 'High risk at or below' : 'High risk at',
              value: `${condition.high} ${condition.unit}`,
            },
          ]}
        />
        <div className="flex gap-2">
          <button className="cw-btn flex-1" onClick={() => onSelect(condition)}>
            <Navigation size={14} />
            Fly to
          </button>
          <button className="cw-btn flex-1" aria-pressed={done} onClick={() => onAcknowledge(condition)}>
            <Check size={15} />
            {done ? 'Acknowledged' : 'Acknowledge'}
          </button>
        </div>
      </SidebarSection>
      <SidebarSection title="Mission">
        <p className="mb-3 text-sm">{condition.action}</p>
        {plan && (
          <p className="mb-3 text-xs text-muted-foreground">
            {plan.method} · Aug 14, {plan.time}
          </p>
        )}
        <Button className="w-full" onClick={() => onPlan(condition)}>
          <ClipboardList />
          {plan ? 'Edit mission' : 'Create mission'}
        </Button>
      </SidebarSection>
      <div className="flex items-center justify-between p-4">
        <button
          aria-label="Previous condition"
          className="cw-icon-btn"
          onClick={() => onSelect(conditions[(index + conditions.length - 1) % conditions.length])}
        >
          <ChevronLeft size={17} />
        </button>
        <span className="text-xs text-muted-foreground">
          {index + 1} of {conditions.length} conditions
        </span>
        <button
          aria-label="Next condition"
          className="cw-icon-btn"
          onClick={() => onSelect(conditions[(index + 1) % conditions.length])}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </>
  )
}

export function Sidebar(props: Props) {
  const {
    scene: { active, onSelect },
    onClose,
  } = props
  return (
    <MapSidebarShell
      className="cw-glass cw-sidebar"
      key={active?.id ?? 'overview'}
      title={active ? 'Condition details' : 'Overview'}
      titleClassName="text-[17px] font-medium tracking-tight"
      actions={
        <>
          {active && (
            <button className="cw-icon-btn" aria-label="Back to overview" onClick={() => onSelect(null)}>
              <ArrowLeft size={16} />
            </button>
          )}
          <button className="cw-icon-btn" aria-label="Close sidebar" onClick={onClose}>
            <X size={17} />
          </button>
        </>
      }
    >
      {active ? <Details {...props} condition={active} /> : <Overview {...props} />}
    </MapSidebarShell>
  )
}
