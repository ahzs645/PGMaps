import { ChevronRight, MapPin } from 'lucide-react'
import { useState, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ColorField } from '@/components/ui/color-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { layerNames, distanceText, type Layer, type Style } from './model'
import { colours, type Ink } from './palettes'
import { minutes, clockText } from './sun'
import type { Diagram } from './useDiagram'

export function Section({ title, after, children }: { title: string; after?: ReactNode; children: ReactNode }) {
  return (
    <section className="sd-section">
      <div className="sd-row">
        <h3>{title}</h3>
        {after}
      </div>
      {children}
    </section>
  )
}
export function Hint({ children }: { children: ReactNode }) {
  return <p className="sd-hint">{children}</p>
}

export function FileButton({
  accept,
  choose,
  children,
  disabled = false,
}: {
  accept: string
  choose: (file: File) => void
  children: ReactNode
  disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={ref}
        hidden
        type="file"
        accept={accept}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) choose(file)
        }}
      />
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => ref.current?.click()}>
        {children}
      </Button>
    </>
  )
}
export const images = '.png,.jpeg,.jpg,.webp,.svg'
export function Swatch({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="sd-swatch">
      <span>{label}</span>
      <ColorField
        label={label + ' color'}
        value={value}
        resettable={false}
        presetDisplay="picker"
        onChange={(v) => {
          if (v) onChange(v)
        }}
      />
    </div>
  )
}
export function Inks({ d, keys }: { d: Diagram; keys: Ink[] }) {
  return (
    <div className="sd-inks">
      {keys.map((k) => (
        <Swatch
          key={k}
          label={colours[k]}
          value={d.p.style.ink[k]}
          onChange={(value) => d.style({ ink: { ...d.p.style.ink, [k]: value } }, 'ink-' + k)}
        />
      ))}
    </div>
  )
}

type Numbers = { [K in keyof Style]: Style[K] extends number ? K : never }[keyof Style]
type Tuning = [Numbers, string, number, number, number, string?]
export function Range({ d, field: [key, label, min, max, step, unit] }: { d: Diagram; field: Tuning }) {
  const value = d.p.style[key]
  const display =
    unit === '%'
      ? Math.round(value * 100) + '%'
      : unit === 'm'
        ? distanceText(value, d.p.units)
        : Number(value.toFixed(2)) + (unit ?? '')
  return (
    <NumericRangeField
      label={label}
      min={min}
      max={max}
      step={step}
      display={display}
      value={value}
      onChange={(v) => d.style({ [key]: v }, key)}
    />
  )
}
export function Ranges({ d, fields }: { d: Diagram; fields: Tuning[] }) {
  return (
    <>
      {fields.map((field) => (
        <Range key={field[0]} d={d} field={field} />
      ))}
    </>
  )
}
export function Layers({ d, keys }: { d: Diagram; keys: Layer[] }) {
  return (
    <div className="sd-toggles">
      {keys.map((key) => (
        <ToggleRow key={key} label={layerNames[key]} active={d.p.style.show[key]} onClick={() => d.toggle(key)} />
      ))}
    </div>
  )
}
export function Radius({ d }: { d: Diagram }) {
  return (
    <NumericRangeField
      label="Diagram radius"
      value={d.p.radius}
      min={25}
      max={1200}
      step={25}
      display={distanceText(d.p.radius, d.p.units)}
      onChange={(radius) => d.patch({ radius }, 'radius')}
    />
  )
}
export function DateTime({ d }: { d: Diagram }) {
  return (
    <div className="sd-date">
      <label>
        Date
        <input
          className={FORM_INPUT_CLASS}
          type="date"
          min="1900-01-01"
          max="2100-12-31"
          value={d.clock.date}
          onChange={(e) => {
            if (e.target.validity.valid && e.target.value) d.time({ date: e.target.value })
          }}
        />
      </label>
      <label>
        Local time
        <input
          className={FORM_INPUT_CLASS}
          type="time"
          value={clockText(d.clock.minute)}
          onChange={(e) => {
            if (e.target.value) d.time({ minute: minutes(e.target.value) })
          }}
        />
      </label>
    </div>
  )
}

export function NameField({
  name,
  label,
  change,
  others = [],
}: {
  name: string
  label: string
  change: (name: string) => void
  others?: string[]
}) {
  const [text, setText] = useState(name)
  const [previous, save] = useState(name)
  if (previous !== name) {
    save(name)
    setText(name)
  }
  const conflict = others.includes(text.trim()) && text.trim() !== name
  return (
    <>
      <input
        aria-label={label}
        className={FORM_INPUT_CLASS}
        value={text}
        maxLength={100}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const trimmed = text.trim()
          if (trimmed && !conflict && trimmed !== name) change(trimmed)
          else setText(name)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      {conflict && <Hint>That name is already in use.</Hint>}
    </>
  )
}
export function LocationButton({ d }: { d: Diagram }) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="sd-location"
      aria-label="Change location"
      onClick={() => d.dialog('location')}
    >
      <MapPin />
      <span>{d.p.site.name}</span>
      <ChevronRight />
    </Button>
  )
}
export function StyleButton({ d }: { d: Diagram }) {
  return (
    <Button size="xs" variant="ghost" onClick={() => d.dialog('styles')}>
      All 27 <ChevronRight />
    </Button>
  )
}
export function ContextStats({ d }: { d: Diagram }) {
  const { data } = d.source
  if (d.p.site.source === 'blank')
    return <Hint>Blank site · Add objects or change location to draw the surroundings.</Hint>
  if (d.source.loading) return <Hint>Reading the site…</Hint>
  const buildings = data.buildings.filter((b) => !d.p.changes[b.id]?.hidden)
  const trees = data.trees.filter((t) => !d.p.hideTrees.includes(t.id))
  return (
    <div className="sd-counts">
      <span>
        <strong>{buildings.length.toLocaleString()}</strong> buildings
      </span>
      <span>
        <strong>{trees.length.toLocaleString()}</strong> trees
      </span>
      <span>
        <strong>{data.roads.length.toLocaleString()}</strong> road segments
      </span>
    </div>
  )
}
