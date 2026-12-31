import { useState } from 'react'
import {
  Box,
  Circle,
  Cone,
  Copy,
  Cylinder,
  Drone,
  Construction,
  FileImage,
  Import,
  Locate,
  MapPin,
  MousePointer2,
  Move,
  Pentagon,
  Plus,
  Pyramid,
  RotateCw,
  Scale3D,
  Spline,
  Sun,
  Trash2,
  TreePine,
  Truck,
  Type,
  UtilityPole,
  Wind,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, NumberField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { Diagram, Tool } from './useDiagram'
import { NameField, FileButton, Hint, images, Section } from './Fields'
import { fromUnits, inUnits, type Item, type Kind } from './model'
import { isSymbol, itemNames, resize, symbolGroups } from './items'
import { symbolPaths } from './symbolPaths'
import { MaterialControls } from './MaterialEditor'
import { inUse } from './state/project'

const gestures: { value: Tool; label: string; icon: LucideIcon }[] = [
  { value: 'select', label: 'Select', icon: MousePointer2 },
  { value: 'multi', label: 'Select multiple', icon: Plus },
  { value: 'move', label: 'Move', icon: Move },
  { value: 'rotate', label: 'Rotate', icon: RotateCw },
  { value: 'scale', label: 'Scale', icon: Scale3D },
  { value: 'line', label: 'Draw line', icon: Spline },
  { value: 'area', label: 'Draw area', icon: Pentagon },
]
const icons: Partial<Record<Kind, LucideIcon>> = {
  pin: MapPin,
  sun: Sun,
  circle: Locate,
  tree: TreePine,
  text: Type,
  box: Box,
  cylinder: Cylinder,
  sphere: Circle,
  pyramid: Pyramid,
  cone: Cone,
  tower: UtilityPole,
  turbine: Wind,
  truck: Truck,
  pickup: Truck,
  drone: Drone,
  excavator: Construction,
}
function ToolBar({ d }: { d: Diagram }) {
  const tips: Record<Tool, string> = {
    hide: 'Click a building or tree to hide it.',
    select: 'Click an object to edit it. Shift-click to add to the selection.',
    multi: 'Click objects to include or remove them. Press Esc to clear.',
    move: 'Drag the selection or click the ground to move it. Hold Ctrl or ⌘ while dragging to duplicate.',
    rotate: 'Drag left or right to turn. Hold Ctrl or ⌘ to rotate a copy.',
    scale: 'Drag up or right to enlarge the selection.',
    line: 'Click the site to place vertices. Finish with Enter or a double-click.',
    area: 'Click the first vertex again to close the area, or press Enter.',
  }
  return (
    <Section
      title="Tools"
      after={
        <Button variant="ghost" size="xs" onClick={() => d.panelAt('layers')}>
          Layers
        </Button>
      }
    >
      <SegmentedControl
        label="Editing tools"
        size="sm"
        value={d.tool}
        options={gestures.map((o) => ({
          ...o,
          iconOnly: true,
          title: o.label,
          disabled: !!(!d.item && ['move', 'rotate', 'scale'].includes(o.value)),
        }))}
        onChange={(tool) => d.mode(tool)}
      />
      <Hint>{tips[d.tool]}</Hint>
      {d.drawing && (
        <div className="sd-pair">
          <Button size="sm" disabled={!d.canFinish} onClick={d.finish}>
            Finish
          </Button>
          <Button size="sm" variant="outline" onClick={() => d.mode('select')}>
            Cancel
          </Button>
        </div>
      )}
    </Section>
  )
}
function Properties({ d, i }: { d: Diagram; i: Item }) {
  const { p } = d
  const multi = d.picked.length > 1
  const set = d.modify
  const text = i.kind === 'text'
  return (
    <>
      <Section
        title={multi ? d.picked.length + ' selected' : itemNames[i.kind]}
        after={
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              d.select(null)
              d.mode('select')
            }}
          >
            <X /> Deselect
          </Button>
        }
      >
        {!multi && (
          <NameField label={text ? 'Text note' : 'Object name'} name={i.name} change={(name) => set({ name })} />
        )}
        <div className="sd-pair">
          <Button size="sm" variant="outline" onClick={d.duplicate}>
            <Copy /> Duplicate
          </Button>
          <Button size="sm" variant="outline" onClick={d.remove}>
            <Trash2 /> Delete
          </Button>
        </div>
        <StyledSelect aria-label="Object layer" value={i.group} onValueChange={(group) => set({ group })}>
          {p.groups.map((g) => (
            <option key={g.id} value={g.id} disabled={g.locked || !g.visible}>
              {g.name}
            </option>
          ))}
        </StyledSelect>
        {!multi && (
          <>
            <div className="sd-three">
              {(
                [
                  ['x', 'East'],
                  ['z', 'South'],
                  ['y', 'Lift'],
                ] as const
              ).map(([key, label]) => (
                <NumberField
                  key={key}
                  label={label + ' (' + p.units + ')'}
                  min={inUnits(-10000, p.units)}
                  max={inUnits(10000, p.units)}
                  step={0.1}
                  precision={2}
                  value={inUnits(i[key], p.units)}
                  onValueChange={(v) => set({ [key]: fromUnits(v, p.units) }, 'item-' + key)}
                />
              ))}
            </div>
            <div className={text ? '' : 'sd-three'}>
              {(
                [
                  ['w', i.kind === 'turbine' ? 'Rotor Ø' : 'Width'],
                  ['h', text ? 'Text size' : i.kind === 'turbine' ? 'Tip height' : 'Height'],
                  ['d', 'Depth'],
                ] as const
              ).map(([key, label]) =>
                text && key !== 'h' ? null : (
                  <NumberField
                    key={key}
                    label={label + ' (' + p.units + ')'}
                    min={inUnits(0.01, p.units)}
                    max={inUnits(5000, p.units)}
                    step={0.1}
                    value={inUnits(i[key], p.units)}
                    precision={2}
                    onValueChange={(v) => set(resize(i, key, fromUnits(v, p.units)), 'item-' + key)}
                  />
                ),
              )}
            </div>
            {i.kind === 'turbine' && (
              <Hint>
                {i.h > i.w
                  ? 'Hub ' +
                    Number(inUnits(i.h - i.w / 2, p.units).toFixed(2)) +
                    ' ' +
                    p.units +
                    ' · Schematic blades, tower and housing.'
                  : 'For blade clearance, set the tip height above the rotor diameter. This shape is stretched.'}
              </Hint>
            )}
            {text ? (
              <ToggleRow label="Always face camera" active={i.facing} onClick={() => set({ facing: !i.facing })} />
            ) : (
              <ToggleRow label="Lock proportions" active={i.locked} onClick={() => set({ locked: !i.locked })} />
            )}
          </>
        )}
        {(!text || !i.facing) && (
          <NumericRangeField
            label="Rotation"
            unit="°"
            value={i.angle}
            min={-360}
            max={360}
            step={1}
            onChange={(angle) => set({ angle }, 'item-angle')}
          />
        )}
        {!text && (
          <ToggleRow label="Show name on diagram" active={!!i.caption} onClick={() => set({ caption: !i.caption })} />
        )}
        <ToggleRow label="List in notes" active={i.note} onClick={() => set({ note: !i.note })} />
        {i.points && (
          <>
            {i.kind === 'area' && (
              <ToggleRow label="Fill area" active={i.fill} onClick={() => set({ fill: !i.fill })} />
            )}
            <div className="sd-pair">
              <NumberField
                label="Dash"
                unit="m"
                value={i.dash}
                min={0}
                max={200}
                onValueChange={(dash) => set({ dash }, 'dash')}
              />
              <NumberField
                label="Gap"
                unit="m"
                value={i.gap}
                min={0}
                max={200}
                onValueChange={(gap) => set({ gap }, 'gap')}
              />
            </div>
          </>
        )}
      </Section>
      <MaterialControls d={d} i={i} />
      {!text && (
        <Section title="Motion">
          <StyledSelect
            aria-label="Animation type"
            value={i.motion}
            onValueChange={(v) => {
              set({ motion: v as Item['motion'] })
              d.move(v !== 'still')
            }}
          >
            <option value="still">Still</option>
            <option value="wipe">Directional wipe</option>
            <option value="expand">Expand</option>
            <option value="draw">Path draw</option>
            <option value="spin">Spin</option>
          </StyledSelect>
          <NumericRangeField
            label="Speed"
            min={0.1}
            max={10}
            step={0.1}
            value={i.speed}
            unit="×"
            onChange={(speed) => set({ speed }, 'motion-speed')}
          />
          <ToggleRow label="Animate scene" active={d.animate} onClick={() => d.move(!d.animate)} />
        </Section>
      )}
    </>
  )
}
function Mark({ kind }: { kind: Kind }) {
  const faces = symbolPaths(kind)
  const Icon = icons[kind] ?? Box
  return faces ? (
    <svg aria-hidden="true" viewBox="-0.55 -0.55 1.1 1.1" fill="currentColor">
      {faces.map((face, i) => (
        <path key={i} fillRule="evenodd" d={face.map((ring) => 'M' + ring.join('L') + 'Z').join('')} />
      ))}
    </svg>
  ) : (
    <Icon />
  )
}
function Library({ d }: { d: Diagram }) {
  const [query, search] = useState('')
  const [replace, setReplace] = useState(false)
  const { collection: tab, setCollection: setTab } = d
  const media = Array.from(d.assets.media)
  const canReplace = d.picked.length === 1 && isSymbol(d.picked[0].kind)
  return (
    <>
      <SegmentedControl
        label="Object library"
        value={tab}
        options={[
          { value: 'symbols', label: 'Add objects' },
          { value: 'import', label: 'Import' },
        ]}
        onChange={setTab}
      />
      {tab === 'symbols' ? (
        <>
          <input
            className={FORM_INPUT_CLASS}
            aria-label="Find a symbol"
            placeholder="Find a symbol or shape"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {canReplace && (
            <ToggleRow label="Replace selected symbol" active={replace} onClick={() => setReplace(!replace)} />
          )}
          {symbolGroups.map((group) => {
            const shown = group.kinds.filter((k) =>
              (group.name + ' ' + itemNames[k]).toLowerCase().includes(query.trim().toLowerCase()),
            )
            return shown.length ? (
              <Section key={group.name} title={group.name}>
                <div className="sd-pair">
                  {shown.map((k) => (
                    <Button
                      size="sm"
                      key={k}
                      variant="outline"
                      title={itemNames[k]}
                      onClick={() => d.insert(k, replace && canReplace)}
                    >
                      <Mark kind={k} />
                      <span className="truncate">{itemNames[k]}</span>
                    </Button>
                  ))}
                </div>
              </Section>
            ) : null
          })}
          <Hint>Corridor vehicles are illustrative. They stay out of 3D model exports.</Hint>
        </>
      ) : (
        <Section title="Local files">
          <FileButton accept=".glb,.gltf" choose={(f) => d.importFile(f, 'object')} disabled={d.busy}>
            <Import /> Import 3D model
          </FileButton>
          <FileButton accept={images} choose={(f) => d.importFile(f, 'object')} disabled={d.busy}>
            <FileImage /> Import image
          </FileButton>
          <Hint>
            Self-contained GLB or glTF, PNG, WebP, JPEG up to 10 MB. SVG up to 1 MB. Models over 100,000 triangles start
            with shadows off.
          </Hint>
          {media.map(([id, entry], index) => (
            <Button variant="outline" size="sm" key={id} onClick={() => d.attach(id, 'object')}>
              <Plus /> {entry.model ? 'Model' : 'Image'} {index + 1} ·{' '}
              {entry.triangles
                ? entry.triangles.toLocaleString() + ' triangles'
                : entry.size[0] + ' × ' + entry.size[2]}
            </Button>
          ))}
          {media.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => d.change(inUse)}>
              Remove unused media
            </Button>
          )}
        </Section>
      )}
    </>
  )
}
export function ObjectEditor({ d }: { d: Diagram }) {
  return (
    <>
      <ToolBar d={d} />
      {d.item && <Properties d={d} i={d.item} />}
      <Library d={d} />
    </>
  )
}
