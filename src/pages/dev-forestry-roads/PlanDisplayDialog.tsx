/**
 * The plan display editor (`docs/forestry-road-design/plan-display.md`): the project's display
 * classes and named configurations, each component's look per class and state, the plan's shading,
 * its labels and its code lines. Every change is handed to the page as one edit of
 * `project.planDisplay`; nothing here changes a road, a section or a figure.
 */
import { useMemo, useRef, useState, type DragEvent } from 'react'
import { COLOR_RAMPS, COLOR_RAMP_KIND_LABELS } from '@pgmaps/geo-toolkit/scales/colorRamps'
import { Button } from '@/components/ui/button'
import { ColorField } from '@/components/ui/color-field'
import { DialogShell } from '@/components/ui/dialog-shell'
import { CheckboxField } from '@/components/ui/form-field'
import { RampField } from '@/components/ui/ramp-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SymbolField } from '@/components/ui/symbol-style-fields'
import { TabBar } from '@/components/ui/tab-bar'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import type { SymbolStyle, SymbolStyleDefaults } from '@/lib/mapSheet/symbolStyle'
import { Field, NumberField, RoadSelect, roadFieldClass } from './Controls'
import {
  assignToClass,
  BUILT_IN_CONFIGURATION_ID,
  DEFAULT_BAND_WIDTH_MM,
  DEFAULT_PLAN_ATTRIBUTE,
  generateIntervals,
  moveClass,
  PLAN_ATTRIBUTE_INFO,
  PLAN_ATTRIBUTES,
  PLAN_BAND_WIDTH_LIMITS,
  PLAN_COMPONENT_INFO,
  PLAN_COMPONENTS,
  PLAN_DISPLAY_LIMITS,
  PLAN_DISPLAY_STATE_LABELS,
  PLAN_DISPLAY_STATES,
  PLAN_LABEL_SIZE_LIMITS,
  PLAN_SHADING_MODES,
  resolveComponent,
  resolveShading,
  UNKNOWN_SHADING_COLOR,
  uniqueName,
  withClassStyle,
  withComponentStyle,
  withConfiguration,
  withoutClass,
  withoutConfiguration,
  configurationById,
  resolveLabels,
  withLabelFormat,
  type PlanAttribute,
  type PlanComponent,
  type PlanComponentStyle,
  type PlanDisplayConfiguration,
  type PlanDisplaySettings,
  type PlanDisplayState,
  type PlanInterval,
  type PlanLabelBackground,
  type PlanLabelSettings,
  type PlanShading,
  type PlanShadingMode,
} from './planDisplay'
import { PLAN_DISPLAY_FILE_MAX_BYTES, planDisplayFile, readPlanDisplayFile } from './planDisplayFile'
import { drawnLook, type PlanLookKind } from './planDisplayLook'
import {
  availableCodes,
  CODE_LINE_PALETTE,
  CODE_PAIR_PALETTE,
  MATERIAL_PALETTE,
  materialLayers,
  roadDisplayGeometry,
} from './planDisplayFeatures'
import { distinctRoadColors } from './roadColors'
import type { RoadAnalysis, RoadProject } from './types'

type Tab = 'classes' | 'linework' | 'shading' | 'labels' | 'codes'
const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'classes', label: 'Classes' },
  { value: 'linework', label: 'Linework' },
  { value: 'shading', label: 'Shading' },
  { value: 'labels', label: 'Labels' },
  { value: 'codes', label: 'Code lines' },
]

const RAMP_OPTIONS = COLOR_RAMPS.map((ramp) => ({
  id: ramp.id,
  label: ramp.label,
  colors: ramp.colors,
  group: COLOR_RAMP_KIND_LABELS[ramp.kind],
}))

/** A look without its on/off switch, as the plan draws it for a kind of component (`drawnLook`). */
const lookOnly = (style: PlanComponentStyle | undefined, kind: PlanLookKind): SymbolStyle => {
  if (!style) return {}
  const rest = { ...style }
  delete rest.visible
  return drawnLook(rest, kind)
}

const defaultsOf = (label: string, style: SymbolStyle, fallbackColor: string): SymbolStyleDefaults => ({
  label,
  color: style.color ?? fallbackColor,
  pattern: 'solid',
  dash: style.dash ?? 'solid',
  width: style.width ?? 0.75,
  opacity: style.opacity ?? 1,
})

const newId = () => globalThis.crypto.randomUUID()

export interface PlanDisplayDialogProps {
  project: RoadProject
  analyses: ReadonlyMap<string, RoadAnalysis>
  /** The road being designed: its sections offer the codes and materials. */
  activeAlignmentId: string
  /** One edit of `project.planDisplay`, named for the undo history. */
  onChange: (next: PlanDisplaySettings, label: string) => void
  onClose: () => void
  portalContainer?: HTMLElement | null
}

export function PlanDisplayDialog({
  project,
  analyses,
  activeAlignmentId,
  onChange,
  onClose,
  portalContainer,
}: PlanDisplayDialogProps) {
  const settings = project.planDisplay
  const configurations = settings?.configurations ?? []
  const classes = settings?.classes ?? []
  const [tab, setTab] = useState<Tab>('linework')
  const [editingId, setEditingId] = useState<string>(
    settings?.activeId ?? configurations[0]?.id ?? BUILT_IN_CONFIGURATION_ID,
  )
  const configuration = configurationById(settings, editingId)
  const builtIn = configuration.id === BUILT_IN_CONFIGURATION_ID
  const activeId = settings?.activeId ?? BUILT_IN_CONFIGURATION_ID

  const active = project.alignments.find((road) => road.id === activeAlignmentId) ?? project.alignments[0]
  const activeAnalysis = active ? analyses.get(active.id) : undefined
  const codes = useMemo(
    () =>
      active && activeAnalysis ? availableCodes(roadDisplayGeometry(activeAnalysis, active.template).points()) : [],
    [active, activeAnalysis],
  )
  const materials = useMemo(
    () => (active && activeAnalysis ? materialLayers(activeAnalysis, active.template) : []),
    [active, activeAnalysis],
  )

  const commit = (next: PlanDisplaySettings, label: string) => onChange(next, label)
  const setConfiguration = (next: PlanDisplayConfiguration, label: string) =>
    commit(withConfiguration(settings, next), label)

  const names = configurations.map((c) => c.name)
  const createConfiguration = (from?: PlanDisplayConfiguration) => {
    if (configurations.length >= PLAN_DISPLAY_LIMITS.configurations) return
    const id = newId()
    const base = from && from.id !== BUILT_IN_CONFIGURATION_ID ? from : { id, name: '' }
    const name = uniqueName(names, from ? `${from.name} copy` : 'Plan display')
    const made: PlanDisplayConfiguration = { ...structuredClone(base), id, name }
    commit({ ...withConfiguration(settings, made), activeId: id }, from ? 'Duplicate plan display' : 'New plan display')
    setEditingId(id)
  }

  // Configurations move between projects as a file; roads do not, so classes travel by name.
  const fileInput = useRef<HTMLInputElement>(null)
  const [fileMessage, setFileMessage] = useState<{ error: boolean; text: string } | null>(null)
  const importFile = async (file: File) => {
    try {
      if (file.size > PLAN_DISPLAY_FILE_MAX_BYTES) throw Error('A plan display file is at most 1 MB.')
      let data: unknown
      try {
        data = JSON.parse(await file.text())
      } catch {
        throw Error('This is not a plan display file.')
      }
      const read = readPlanDisplayFile(
        data,
        settings,
        project.alignments.map((a) => a.id),
        newId,
      )
      commit(read.settings, 'Import plan display')
      const first = read.settings.configurations?.find((c) => c.name === read.added[0])
      if (first) setEditingId(first.id)
      setFileMessage({
        error: false,
        text: [`Added ${read.added.map((n) => `“${n}”`).join(', ')}.`, ...read.notes].join(' '),
      })
    } catch (e) {
      setFileMessage({ error: true, text: e instanceof Error ? e.message : String(e) })
    }
  }

  const configurationOptions = [
    { value: BUILT_IN_CONFIGURATION_ID, label: 'PGMaps default' },
    ...configurations.map((c) => ({ value: c.id, label: c.name })),
  ]

  return (
    <DialogShell
      title="Plan display"
      subtitle="How the plan draws each road: classes, linework, shading and labels. Drawing only; no figure changes."
      size="lg"
      portalContainer={portalContainer}
      onClose={onClose}
      contentProps={{ 'data-testid': 'road-plan-display' }}
      toolbar={
        <div className="grid gap-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <Field label="Configuration">
                <RoadSelect
                  ariaLabel="Configuration to edit"
                  value={configuration.id}
                  onValueChange={setEditingId}
                  options={configurationOptions}
                />
              </Field>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => createConfiguration()}
              disabled={configurations.length >= PLAN_DISPLAY_LIMITS.configurations}
            >
              New
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => createConfiguration(configuration)}
              disabled={configurations.length >= PLAN_DISPLAY_LIMITS.configurations}
            >
              Duplicate
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={builtIn}
              onClick={() => {
                commit(withoutConfiguration(settings, configuration.id), 'Delete plan display')
                setEditingId(settings?.activeId === configuration.id ? BUILT_IN_CONFIGURATION_ID : activeId)
              }}
            >
              Delete
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!configurations.length}
              title="Save this project’s configurations as a file another project can import"
              onClick={() =>
                downloadText(
                  JSON.stringify(planDisplayFile(settings), null, 2),
                  'plan-display.json',
                  'application/json',
                )
              }
            >
              Export
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={configurations.length >= PLAN_DISPLAY_LIMITS.configurations}
              title="Add the configurations in a plan display file"
              onClick={() => fileInput.current?.click()}
            >
              Import
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Plan display file"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void importFile(file)
              }}
            />
          </div>
          {fileMessage && (
            <p
              role={fileMessage.error ? 'alert' : 'status'}
              className={fileMessage.error ? 'text-xs text-danger' : 'text-xs text-muted-foreground'}
            >
              {fileMessage.text}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {!builtIn && (
              <label className="flex min-w-48 flex-1 items-center gap-2">
                Name
                <input
                  key={configuration.id}
                  className={roadFieldClass}
                  aria-label="Configuration name"
                  defaultValue={configuration.name}
                  maxLength={PLAN_DISPLAY_LIMITS.name}
                  onBlur={(event) => {
                    const name = event.target.value.trim()
                    if (name && name !== configuration.name)
                      setConfiguration(
                        {
                          ...configuration,
                          name: uniqueName(
                            names.filter((n) => n !== configuration.name),
                            name,
                          ),
                        },
                        'Rename plan display',
                      )
                    else event.target.value = configuration.name
                  }}
                  onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                />
              </label>
            )}
            <CheckboxField
              label="Draw the plan with this configuration"
              checked={activeId === configuration.id}
              disabled={builtIn}
              onCheckedChange={(on) => {
                const rest = { ...(settings ?? {}) }
                delete rest.activeId
                commit(on && !builtIn ? { ...rest, activeId: configuration.id } : rest, 'Change the plan display drawn')
              }}
            />
          </div>
          <TabBar
            value={tab}
            options={TABS}
            onChange={setTab}
            label="Plan display sections"
            idPrefix="road-plan-display"
            stretch
          />
        </div>
      }
    >
      <div className="grid gap-3 text-xs">
        {builtIn && tab !== 'classes' && (
          <p className="rounded-md border border-border bg-muted/40 p-2 text-muted-foreground">
            PGMaps’ own look cannot be changed. Choose <strong>New</strong> or <strong>Duplicate</strong> to make a
            configuration of your own; the plan then draws it.
          </p>
        )}
        {tab === 'classes' && <ClassesTab project={project} settings={settings} onChange={commit} />}
        {tab === 'linework' && (
          <LineworkTab
            configuration={configuration}
            classes={classes}
            disabled={builtIn}
            onChange={(next) => setConfiguration(next, 'Change plan linework')}
          />
        )}
        {tab === 'shading' && (
          <ShadingTab
            configuration={configuration}
            codes={codes}
            materials={materials}
            disabled={builtIn}
            onChange={(next) => setConfiguration(next, 'Change plan shading')}
          />
        )}
        {tab === 'labels' && (
          <LabelsTab
            configuration={configuration}
            classes={classes}
            disabled={builtIn}
            onChange={(next) => setConfiguration(next, 'Change plan labels')}
          />
        )}
        {tab === 'codes' && (
          <CodeLinesTab
            configuration={configuration}
            codes={codes}
            disabled={builtIn}
            onChange={(next) => setConfiguration(next, 'Change plan code lines')}
          />
        )}
        <p className="text-2xs text-muted-foreground">
          Lines draw their colour, line style, width (in points, or metres on the ground) and marks; areas their colour,
          opacity and pattern, on the plan and on plot-book sheets. An area’s outline, and marks or a width on the
          ground for station ticks, culverts and the shading switch, are not drawn and not kept.
        </p>
      </div>
    </DialogShell>
  )
}

// ---- Classes ------------------------------------------------------------------------------------

function ClassesTab({
  project,
  settings,
  onChange,
}: {
  project: RoadProject
  settings: PlanDisplaySettings | undefined
  onChange: (next: PlanDisplaySettings, label: string) => void
}) {
  const classes = settings?.classes ?? []
  const colors = useMemo(() => distinctRoadColors(project.alignments), [project.alignments])
  const [chosen, setChosen] = useState<string[]>([])
  const [target, setTarget] = useState<string>('')
  const roads = project.alignments.filter((road) => road.id !== project.designPlaceholderId)
  const classOfRoad = (id: string) => classes.find((c) => c.alignmentIds.includes(id))?.id ?? ''
  const move = (ids: readonly string[], classId: string) =>
    onChange(
      assignToClass(settings, ids, classId || null),
      ids.length > 1 ? 'Move roads to a class' : 'Move a road to a class',
    )
  const drop = (classId: string) => (event: DragEvent) => {
    event.preventDefault()
    const ids = event.dataTransfer.getData('text/plain').split('\n').filter(Boolean)
    if (ids.length) move(ids, classId)
  }
  const classOptions = [{ value: '', label: 'No class' }, ...classes.map((c) => ({ value: c.id, label: c.name }))]
  return (
    <div className="grid gap-3">
      <section className="grid gap-1.5" aria-label="Display classes">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">Classes, first drawn on top</h3>
          <Button
            size="sm"
            variant="outline"
            disabled={classes.length >= PLAN_DISPLAY_LIMITS.classes}
            onClick={() =>
              onChange(
                {
                  ...(settings ?? {}),
                  classes: [
                    ...classes,
                    {
                      id: newId(),
                      name: uniqueName(
                        classes.map((c) => c.name),
                        'Class',
                      ),
                      alignmentIds: [],
                    },
                  ],
                },
                'Add a display class',
              )
            }
          >
            Add class
          </Button>
        </div>
        {!classes.length && (
          <p className="text-muted-foreground">
            No classes yet. A class groups roads so a configuration can give them their own look, as RoadEng’s display
            classes do. Roads in no class take the configuration’s look.
          </p>
        )}
        {classes.map((item, index) => (
          <div
            key={item.id}
            className="flex items-center gap-2 rounded-md border border-border p-1.5"
            data-plan-display-class={item.name}
            onDragOver={(event) => event.preventDefault()}
            onDrop={drop(item.id)}
          >
            <input
              key={`${item.id}-${item.name}`}
              className={roadFieldClass}
              aria-label={`Name of class ${item.name}`}
              defaultValue={item.name}
              maxLength={PLAN_DISPLAY_LIMITS.name}
              onBlur={(event) => {
                const name = event.target.value.trim()
                if (!name || name === item.name) {
                  event.target.value = item.name
                  return
                }
                onChange(
                  {
                    ...(settings ?? {}),
                    classes: classes.map((c) =>
                      c.id === item.id
                        ? {
                            ...c,
                            name: uniqueName(
                              classes.filter((o) => o.id !== c.id).map((o) => o.name),
                              name,
                            ),
                          }
                        : c,
                    ),
                  },
                  'Rename a display class',
                )
              }}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            />
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {item.alignmentIds.length} road{item.alignmentIds.length === 1 ? '' : 's'}
            </span>
            <TextButton
              tone="muted"
              disabled={index === 0}
              aria-label={`Draw ${item.name} higher`}
              onClick={() => onChange(moveClass(settings, item.id, -1), 'Reorder display classes')}
            >
              Up
            </TextButton>
            <TextButton
              tone="muted"
              disabled={index === classes.length - 1}
              aria-label={`Draw ${item.name} lower`}
              onClick={() => onChange(moveClass(settings, item.id, 1), 'Reorder display classes')}
            >
              Down
            </TextButton>
            <TextButton
              tone="muted"
              aria-label={`Delete class ${item.name}`}
              onClick={() => onChange(withoutClass(settings, item.id), 'Delete a display class')}
            >
              Delete
            </TextButton>
          </div>
        ))}
      </section>
      <section className="grid gap-1.5" aria-label="Roads and their classes">
        <h3 className="font-medium">Roads</h3>
        <p className="text-muted-foreground">
          Choose each road’s class, tick several and move them together, or drag roads onto a class above.
        </p>
        {classes.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-40 flex-1">
              <Field label="Move the ticked roads to">
                <RoadSelect
                  ariaLabel="Class for the ticked roads"
                  value={target}
                  onValueChange={setTarget}
                  options={classOptions}
                />
              </Field>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!chosen.length}
              onClick={() => {
                move(chosen, target)
                setChosen([])
              }}
            >
              Move {chosen.length || ''}
            </Button>
          </div>
        )}
        <div className="grid gap-1">
          {roads.map((road) => (
            <div
              key={road.id}
              className="flex items-center gap-2 rounded-md border border-border/60 px-1.5 py-1"
              draggable={classes.length > 0}
              onDragStart={(event) =>
                event.dataTransfer.setData('text/plain', (chosen.includes(road.id) ? chosen : [road.id]).join('\n'))
              }
              data-plan-display-road={road.name}
            >
              <input
                type="checkbox"
                aria-label={`Tick ${road.name}`}
                checked={chosen.includes(road.id)}
                onChange={(event) =>
                  setChosen((list) => (event.target.checked ? [...list, road.id] : list.filter((id) => id !== road.id)))
                }
              />
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors.get(road.id) }} />
              <span className="min-w-0 flex-1 truncate">{road.name}</span>
              <div className="w-40 shrink-0">
                <RoadSelect
                  ariaLabel={`Class of ${road.name}`}
                  value={classOfRoad(road.id)}
                  onValueChange={(classId) => move([road.id], classId)}
                  options={classOptions}
                  disabled={!classes.length}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

// ---- Linework -----------------------------------------------------------------------------------

function LineworkTab({
  configuration,
  classes,
  disabled,
  onChange,
}: {
  configuration: PlanDisplayConfiguration
  classes: PlanDisplaySettings['classes']
  disabled: boolean
  onChange: (next: PlanDisplayConfiguration) => void
}) {
  const [scope, setScope] = useState<string>('')
  const [state, setState] = useState<PlanDisplayState>('selected')
  const classId = scope || null
  const scopeName = classId ? (classes?.find((c) => c.id === classId)?.name ?? 'Class') : 'All roads'
  const own = (component: PlanComponent) =>
    (classId ? configuration.classStyles?.[classId] : configuration.styles)?.[state]?.[component]
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1">
          <Field label="Looks for">
            <RoadSelect
              ariaLabel="Looks for"
              value={scope}
              onValueChange={setScope}
              options={[
                { value: '', label: 'All roads (the configuration)' },
                ...(classes ?? []).map((c) => ({ value: c.id, label: `Class: ${c.name}` })),
              ]}
            />
          </Field>
        </div>
        <SegmentedControl
          label="Road state"
          value={state}
          onChange={setState}
          options={PLAN_DISPLAY_STATES.map((value) => ({ value, label: PLAN_DISPLAY_STATE_LABELS[value] }))}
        />
      </div>
      <p className="text-muted-foreground">
        The selected road is the one being designed; other roads are every other design road. A look left unset is
        inherited: PGMaps’ own, then the configuration’s, then the class’s.
      </p>
      <div
        className="grid gap-1"
        role="list"
        aria-label={`Linework for ${scopeName}, ${PLAN_DISPLAY_STATE_LABELS[state]}`}
      >
        {PLAN_COMPONENTS.map((component) => {
          const info = PLAN_COMPONENT_INFO[component]
          const mine = own(component)
          const inherited = resolveComponent(
            withComponentStyle(configuration, classId, state, component, undefined),
            classId ?? undefined,
            component,
            state,
          )
          const set = (style: PlanComponentStyle | undefined) =>
            onChange(withComponentStyle(configuration, classId, state, component, style))
          const visible = mine?.visible ?? inherited.visible
          const fallbackColor = component === 'centreline' ? '#64748b' : '#78716c'
          return (
            <div
              key={component}
              role="listitem"
              className="flex items-center gap-2 rounded-md border border-border/60 px-1.5 py-1"
              data-plan-component={component}
              data-set-here={mine ? 'true' : undefined}
            >
              <input
                type="checkbox"
                aria-label={`Draw ${info.label}`}
                disabled={disabled}
                checked={visible}
                onChange={(event) => set({ ...(mine ?? {}), visible: event.target.checked })}
              />
              <span className="min-w-0 flex-1" title={info.description}>
                {info.label}
                {mine && <span className="ml-1 text-2xs text-sky-700 dark:text-sky-300">set here</span>}
                {component === 'centreline' && state === 'nonSelected' && !inherited.style.color && !mine?.color && (
                  <span className="ml-1 text-2xs text-muted-foreground">each road’s own colour</span>
                )}
              </span>
              <SymbolField
                shape={info.shape}
                groundWidth={info.look === 'line'}
                label={`Look of ${info.label}, ${PLAN_DISPLAY_STATE_LABELS[state].toLowerCase()}, ${scopeName}`}
                defaults={defaultsOf(info.label, lookOnly(inherited.style, info.look), fallbackColor)}
                value={lookOnly(mine, info.look)}
                disabled={disabled}
                onChange={(style) => {
                  const look = drawnLook(style, info.look)
                  set(mine?.visible !== undefined ? { ...look, visible: mine.visible } : look)
                }}
              />
              <TextButton tone="muted" disabled={disabled || !mine} onClick={() => set(undefined)}>
                Inherit
              </TextButton>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---- Shading ------------------------------------------------------------------------------------

function ShadingTab({
  configuration,
  codes,
  materials,
  disabled,
  onChange,
}: {
  configuration: PlanDisplayConfiguration
  codes: readonly string[]
  materials: readonly { id: string; name: string }[]
  disabled: boolean
  onChange: (next: PlanDisplayConfiguration) => void
}) {
  const shading = resolveShading(configuration)
  const set = (patch: Partial<PlanShading>) => onChange({ ...configuration, shading: { ...shading, ...patch } })
  const [range, setRange] = useState({
    min: -6,
    max: 9,
    count: 10,
    colors: ['#ffff00', '#000000'] as readonly string[],
    ramp: '',
  })
  const [rangeError, setRangeError] = useState('')
  const attribute = shading.attribute ?? DEFAULT_PLAN_ATTRIBUTE
  const intervals = shading.intervals ?? []
  const setIntervals = (next: PlanInterval[]) => set({ intervals: next })
  return (
    <div className="grid gap-3">
      <Field label="Shading">
        <RoadSelect
          ariaLabel="Shading mode"
          value={shading.mode}
          disabled={disabled}
          onValueChange={(mode) => set({ mode: mode as PlanShadingMode })}
          options={PLAN_SHADING_MODES.map((m) => ({ value: m.value, label: m.label }))}
        />
      </Field>
      <p className="text-muted-foreground">{PLAN_SHADING_MODES.find((m) => m.value === shading.mode)?.description}</p>
      {shading.mode === 'cut-fill' && (
        <Field label="Compare the design with">
          <RoadSelect
            ariaLabel="Cut and fill basis"
            value={shading.basis ?? 'ground'}
            disabled={disabled}
            onValueChange={(basis) => set({ basis: basis as 'ground' | 'prepared' })}
            options={[
              { value: 'ground', label: 'The original ground' },
              { value: 'prepared', label: 'The ground after site preparation' },
            ]}
          />
        </Field>
      )}
      {(shading.mode === 'cut-fill' || shading.mode === 'dominant') && (
        <p className="text-muted-foreground">Cut and fill take their colours from Linework (Cut, Fill).</p>
      )}
      {shading.mode === 'material' && (
        <div className="grid gap-1" aria-label="Material layers">
          {!materials.length && (
            <p className="text-muted-foreground">The selected road has no calculated sections yet.</p>
          )}
          {materials.map((layer, index) => {
            const look = shading.materials?.find((m) => m.layer === layer.id)
            const others = (shading.materials ?? []).filter((m) => m.layer !== layer.id)
            const put = (next: { style?: SymbolStyle; visible?: boolean }) => {
              const entry = { layer: layer.id, ...(look ?? {}), ...next }
              const keep = (entry.style && Object.keys(entry.style).length) || entry.visible === false
              set({ materials: keep ? [...others, entry] : others })
            }
            return (
              <div
                key={layer.id}
                className="flex items-center gap-2 rounded-md border border-border/60 px-1.5 py-1"
                data-plan-material={layer.id}
              >
                <input
                  type="checkbox"
                  aria-label={`Draw ${layer.name}`}
                  disabled={disabled}
                  checked={look?.visible !== false}
                  onChange={(event) => put({ visible: event.target.checked ? undefined : false })}
                />
                <span className="flex-1">{layer.name}</span>
                <SymbolField
                  shape="area"
                  label={`Look of ${layer.name}`}
                  disabled={disabled}
                  defaults={defaultsOf(
                    layer.name,
                    { opacity: 0.45 },
                    MATERIAL_PALETTE[index % MATERIAL_PALETTE.length],
                  )}
                  value={drawnLook(look?.style, 'area')}
                  onChange={(style) => put({ style: drawnLook(style, 'area') })}
                />
              </div>
            )
          })}
        </div>
      )}
      {shading.mode === 'code-pair' && (
        <div className="grid gap-1.5">
          {(shading.pairs ?? []).map((pair, index) => {
            const replace = (next: typeof pair | null) =>
              set({ pairs: (shading.pairs ?? []).flatMap((p, i) => (i === index ? (next ? [next] : []) : [p])) })
            const codeOptions = [...new Set([...codes, pair.from, pair.to])].map((code) => ({
              value: code,
              label: code,
            }))
            return (
              <div key={index} className="flex items-center gap-2" data-plan-code-pair={index}>
                <RoadSelect
                  ariaLabel={`Pair ${index + 1} from`}
                  value={pair.from}
                  options={codeOptions}
                  disabled={disabled}
                  onValueChange={(from) => replace({ ...pair, from })}
                />
                <span>to</span>
                <RoadSelect
                  ariaLabel={`Pair ${index + 1} to`}
                  value={pair.to}
                  options={codeOptions}
                  disabled={disabled}
                  onValueChange={(to) => replace({ ...pair, to })}
                />
                <SymbolField
                  shape="area"
                  label={`Look of pair ${pair.from} to ${pair.to}`}
                  disabled={disabled}
                  defaults={defaultsOf(
                    `${pair.from} – ${pair.to}`,
                    { opacity: 0.45 },
                    CODE_PAIR_PALETTE[index % CODE_PAIR_PALETTE.length],
                  )}
                  value={drawnLook(pair.style, 'area')}
                  onChange={(style) => {
                    const look = drawnLook(style, 'area')
                    replace(Object.keys(look).length ? { ...pair, style: look } : { from: pair.from, to: pair.to })
                  }}
                />
                <TextButton tone="muted" disabled={disabled} onClick={() => replace(null)}>
                  Remove
                </TextButton>
              </div>
            )
          })}
          <div>
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || codes.length < 2 || (shading.pairs?.length ?? 0) >= PLAN_DISPLAY_LIMITS.pairs}
              onClick={() => {
                const from = codes.find((c) => c.startsWith('left-') && c.includes('edge')) ?? codes[0]
                const to = codes.find((c) => c.startsWith('right-') && c.includes('edge')) ?? codes[codes.length - 1]
                set({ pairs: [...(shading.pairs ?? []), { from, to }] })
              }}
            >
              Add a pair
            </Button>
          </div>
          <p className="text-muted-foreground">
            A pair fills between two section codes, station to station, wherever both sections have both codes.
          </p>
        </div>
      )}
      {shading.mode === 'attribute' && (
        <div className="grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Field">
              <RoadSelect
                ariaLabel="Attribute field"
                value={attribute}
                disabled={disabled}
                onValueChange={(value) => set({ attribute: value as PlanAttribute })}
                options={PLAN_ATTRIBUTES.map((a) => ({
                  value: a,
                  label: `${PLAN_ATTRIBUTE_INFO[a].label} (${PLAN_ATTRIBUTE_INFO[a].unit})`,
                }))}
              />
            </Field>
            <Field label="Drawn as">
              <SegmentedControl
                label="Attribute drawn as"
                value={shading.display ?? 'band'}
                onChange={(display) => set({ display })}
                options={[
                  { value: 'band', label: 'Band', disabled },
                  { value: 'zones', label: 'Section zones', disabled },
                ]}
              />
            </Field>
          </div>
          <p className="text-muted-foreground">
            {PLAN_ATTRIBUTE_INFO[attribute].description} Each station’s value holds for half an interval either side;
            values are never interpolated.
          </p>
          {(shading.display ?? 'band') === 'band' && (
            <NumberField
              label="Band width (mm on paper)"
              value={shading.bandWidthMm ?? DEFAULT_BAND_WIDTH_MM}
              min={PLAN_BAND_WIDTH_LIMITS.min}
              max={PLAN_BAND_WIDTH_LIMITS.max}
              step={PLAN_BAND_WIDTH_LIMITS.step}
              precision={1}
              updateOn="commit"
              disabled={disabled}
              onChange={(bandWidthMm) => set({ bandWidthMm })}
            />
          )}
          <fieldset className="grid gap-2 rounded-md border border-border p-2" disabled={disabled}>
            <legend className="px-1 font-medium">Generate intervals</legend>
            <div className="grid grid-cols-3 gap-2">
              <NumberField
                label="From"
                value={range.min}
                min={-100000}
                max={100000}
                step={0.5}
                precision={3}
                updateOn="commit"
                onChange={(min) => setRange({ ...range, min })}
              />
              <NumberField
                label="To"
                value={range.max}
                min={-100000}
                max={100000}
                step={0.5}
                precision={3}
                updateOn="commit"
                onChange={(max) => setRange({ ...range, max })}
              />
              <NumberField
                label="Intervals"
                value={range.count}
                min={1}
                max={PLAN_DISPLAY_LIMITS.intervals}
                step={1}
                precision={0}
                updateOn="commit"
                onChange={(count) => setRange({ ...range, count })}
              />
            </div>
            <Field label="Colour ramp">
              <RampField
                label="Interval colour ramp"
                value={range.ramp || 'custom-two'}
                ramps={[
                  { id: 'custom-two', label: 'Yellow to black (RoadEng)', colors: ['#ffff00', '#000000'] },
                  ...RAMP_OPTIONS,
                ]}
                onChange={(ramp, colors) => setRange({ ...range, ramp, colors })}
              />
            </Field>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  try {
                    setIntervals(generateIntervals(range.min, range.max, range.count, range.colors))
                    setRangeError('')
                  } catch (cause) {
                    setRangeError(cause instanceof Error ? cause.message : String(cause))
                  }
                }}
              >
                Generate
              </Button>
              {rangeError && <span className="text-destructive">{rangeError}</span>}
            </div>
          </fieldset>
          <div className="grid gap-1" aria-label="Intervals" data-plan-intervals={intervals.length}>
            {intervals.map((interval, index) => (
              <div key={index} className="grid grid-cols-[1fr_1fr_auto_auto] items-end gap-2">
                <NumberField
                  label={`Interval ${index + 1} from`}
                  hideLabel={index > 0}
                  value={interval.min}
                  min={-100000}
                  max={interval.max}
                  step={0.5}
                  precision={4}
                  updateOn="commit"
                  disabled={disabled}
                  onChange={(min) => setIntervals(intervals.map((v, i) => (i === index ? { ...v, min } : v)))}
                />
                <NumberField
                  label={`Interval ${index + 1} to`}
                  hideLabel={index > 0}
                  value={interval.max}
                  min={interval.min}
                  max={100000}
                  step={0.5}
                  precision={4}
                  updateOn="commit"
                  disabled={disabled}
                  onChange={(max) => setIntervals(intervals.map((v, i) => (i === index ? { ...v, max } : v)))}
                />
                <ColorField
                  label={`Interval ${index + 1} colour`}
                  value={interval.color}
                  presetDisplay="picker"
                  disabled={disabled}
                  onChange={(color) =>
                    color && setIntervals(intervals.map((v, i) => (i === index ? { ...v, color } : v)))
                  }
                />
                <TextButton
                  tone="muted"
                  disabled={disabled}
                  onClick={() => setIntervals(intervals.filter((_, i) => i !== index))}
                >
                  Remove
                </TextButton>
              </div>
            ))}
            {!intervals.length && <p className="text-muted-foreground">No intervals yet: generate them above.</p>}
          </div>
          <div className="flex items-center justify-between gap-2">
            No value (no terrain, a tangent’s radius)
            <ColorField
              label="Colour of a missing value"
              value={shading.unknownColor ?? UNKNOWN_SHADING_COLOR}
              resettable={shading.unknownColor !== undefined}
              presetDisplay="picker"
              disabled={disabled}
              onChange={(color) => set({ unknownColor: color && color !== UNKNOWN_SHADING_COLOR ? color : undefined })}
            />
          </div>
        </div>
      )}
      <p className="text-muted-foreground">
        Material, code-pair and attribute shading are drawn where Linework’s “Material, code pair and attribute shading”
        is on for the road’s class and state; its opacity applies to them.
      </p>
    </div>
  )
}

// ---- Labels -------------------------------------------------------------------------------------

function LabelsTab({
  configuration,
  classes,
  disabled,
  onChange,
}: {
  configuration: PlanDisplayConfiguration
  classes: PlanDisplaySettings['classes']
  disabled: boolean
  onChange: (next: PlanDisplayConfiguration) => void
}) {
  const [scope, setScope] = useState<string>('')
  const classId = scope && (classes ?? []).some((c) => c.id === scope) ? scope : null
  // The format set at this scope, and what it shows: inherited values filled in.
  const labels = (classId ? configuration.classStyles?.[classId]?.labelFormat : configuration.labels) ?? {}
  const shown = resolveLabels(configuration, classId ?? undefined)
  const set = (patch: Partial<PlanLabelSettings>) =>
    onChange(withLabelFormat(configuration, classId, { ...labels, ...patch }))
  return (
    <div className="grid gap-3">
      {(classes ?? []).length > 0 && (
        <Field label="Labels for">
          <RoadSelect
            ariaLabel="Labels for"
            value={classId ?? ''}
            onValueChange={setScope}
            options={[
              { value: '', label: 'All roads (the configuration)' },
              ...(classes ?? []).map((c) => ({ value: c.id, label: `Class: ${c.name}` })),
            ]}
          />
        </Field>
      )}
      <p className="text-muted-foreground">
        {classId
          ? 'This class’s own label format. A value left as the configuration’s follows it.'
          : 'The label format for every road; a class can switch its roads’ labels off or give them a format of its own.'}
      </p>
      <div className="grid gap-1">
        <CheckboxField
          label="Stations"
          checked={shown.stations}
          disabled={disabled}
          onCheckedChange={(stations) => set({ stations })}
        />
        <CheckboxField
          label="Curves (radius and curve points)"
          checked={shown.curves}
          disabled={disabled}
          onCheckedChange={(curves) => set({ curves })}
        />
        <CheckboxField
          label="Culvert names"
          checked={shown.culverts}
          disabled={disabled}
          onCheckedChange={(culverts) => set({ culverts })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Text size (pt)"
          value={shown.sizePt}
          min={PLAN_LABEL_SIZE_LIMITS.min}
          max={PLAN_LABEL_SIZE_LIMITS.max}
          step={PLAN_LABEL_SIZE_LIMITS.step}
          precision={1}
          updateOn="commit"
          disabled={disabled}
          onChange={(sizePt) => set({ sizePt })}
        />
        <Field label="Background">
          <RoadSelect
            ariaLabel="Label background"
            value={shown.background}
            disabled={disabled}
            onValueChange={(background) => set({ background: background as PlanLabelBackground })}
            options={[
              { value: 'box', label: 'Pale box' },
              { value: 'halo', label: 'Halo' },
              { value: 'none', label: 'None' },
            ]}
          />
        </Field>
      </div>
      <div className="flex items-center justify-between gap-2">
        Text colour
        <ColorField
          label="Label text colour"
          value={labels.color ?? (classId ? configuration.labels?.color : undefined) ?? null}
          resettable={labels.color !== undefined}
          unsetTitle={classId ? 'The configuration’s colour' : 'Each label’s own colour'}
          presetDisplay="picker"
          disabled={disabled}
          onChange={(color) => set({ color: color ?? undefined })}
        />
      </div>
      {(classes ?? []).length > 0 && (
        <section className="grid gap-1" aria-label="Labels by class">
          <h3 className="font-medium">Labels by class</h3>
          {(classes ?? []).map((item) => {
            const classStyle = configuration.classStyles?.[item.id]
            return (
              <CheckboxField
                key={item.id}
                label={item.name}
                checked={classStyle?.labels !== false}
                disabled={disabled}
                onCheckedChange={(on) => {
                  const rest = { ...(classStyle ?? {}) }
                  delete rest.labels
                  onChange(withClassStyle(configuration, item.id, on ? rest : { ...rest, labels: false }))
                }}
              />
            )
          })}
        </section>
      )}
    </div>
  )
}

// ---- Code lines ---------------------------------------------------------------------------------

function CodeLinesTab({
  configuration,
  codes,
  disabled,
  onChange,
}: {
  configuration: PlanDisplayConfiguration
  codes: readonly string[]
  disabled: boolean
  onChange: (next: PlanDisplayConfiguration) => void
}) {
  const lines = configuration.codeLines ?? []
  const setLines = (next: NonNullable<PlanDisplayConfiguration['codeLines']>) => {
    const rest = { ...configuration }
    delete rest.codeLines
    onChange(next.length ? { ...rest, codeLines: next } : rest)
  }
  const unused = codes.filter((code) => !lines.some((line) => line.code === code))
  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground">
        A section code drawn as a line along the selected road, broken where a section does not have it. The codes are
        those of the selected road’s sections.
      </p>
      {lines.map((entry, index) => {
        const replace = (next: typeof entry | null) =>
          setLines(lines.flatMap((l, i) => (i === index ? (next ? [next] : []) : [l])))
        const options = [...new Set([entry.code, ...unused])].map((code) => ({ value: code, label: code }))
        return (
          <div key={index} className="flex items-center gap-2" data-plan-code-line={entry.code}>
            <div className="flex-1">
              <RoadSelect
                ariaLabel={`Code line ${index + 1}`}
                value={entry.code}
                options={options}
                disabled={disabled}
                onValueChange={(code) => replace({ ...entry, code })}
              />
            </div>
            <SymbolField
              shape="line"
              label={`Look of code line ${entry.code}`}
              disabled={disabled}
              groundWidth
              defaults={defaultsOf(entry.code, { width: 1 }, CODE_LINE_PALETTE[index % CODE_LINE_PALETTE.length])}
              value={drawnLook(entry.style, 'line')}
              onChange={(style) => {
                const look = drawnLook(style, 'line')
                replace(Object.keys(look).length ? { ...entry, style: look } : { code: entry.code })
              }}
            />
            <TextButton tone="muted" disabled={disabled} onClick={() => replace(null)}>
              Remove
            </TextButton>
          </div>
        )
      })}
      <div>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || !unused.length || lines.length >= PLAN_DISPLAY_LIMITS.codeLines}
          onClick={() => setLines([...lines, { code: unused[0] }])}
        >
          Add a code line
        </Button>
      </div>
      {!codes.length && <p className="text-muted-foreground">The selected road has no calculated sections yet.</p>}
    </div>
  )
}
