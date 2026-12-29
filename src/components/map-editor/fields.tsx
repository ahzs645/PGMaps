import { createContext, useContext, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { FormField, StyledSelect, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { MapColorPicker } from './color-picker'
import type { MapEditorController } from './use-map-editor'
import { assetURL, id, type Texture } from './document'
import { Materials, Patterns } from './catalog'
export const Swatches = createContext<string[]>([])
export function Color({ label, value, set }: { label: string; value: string; set: (s: string) => void }) {
  const swatches = useContext(Swatches)
  return (
    <div className="lab-color">
      <span>{label}</span>
      <MapColorPicker value={value} onChange={set} title={label} swatches={swatches} />
    </div>
  )
}
export function Slider({
  label,
  value,
  set,
  min = 0,
  max = 100,
  step = 1,
  unit = '',
}: {
  label: string
  value: number
  set: (s: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
}) {
  return (
    <FormField
      label={
        <span className="flex justify-between">
          {label}
          <span className="tabular-nums">
            {value}
            {unit}
          </span>
        </span>
      }
    >
      <input
        type="range"
        className="w-full"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
    </FormField>
  )
}
export function Text({
  label,
  value,
  set,
  placeholder,
  multi = false,
  max = 500,
}: {
  label: string
  value: string
  set: (s: string) => void
  placeholder?: string
  multi?: boolean
  max?: number
}) {
  const props = { value, placeholder: placeholder ?? label, maxLength: max, className: FORM_INPUT_CLASS }
  return (
    <FormField label={label}>
      {multi ? (
        <textarea {...props} rows={4} onChange={(e) => set(e.target.value)} />
      ) : (
        <input {...props} onChange={(e) => set(e.target.value)} />
      )}
    </FormField>
  )
}
export function Choose<T extends string>({
  label,
  value,
  set,
  options,
  empty,
}: {
  label: string
  value: T
  set: (s: T) => void
  options: readonly string[] | Record<string, string[]>
  empty?: string
}) {
  return (
    <FormField label={label}>
      <StyledSelect aria-label={label} value={value} onChange={(e) => set(e.target.value as T)}>
        {empty && <option value="">{empty}</option>}
        {Array.isArray(options)
          ? options.map((s) => <option key={s}>{s}</option>)
          : Object.entries(options).map(([name, v]) => (
              <optgroup label={name} key={name}>
                {v.map((s: string) => (
                  <option key={s}>{s}</option>
                ))}
              </optgroup>
            ))}
      </StyledSelect>
    </FormField>
  )
}
export function Toggle({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) {
  return <ToggleRow active={value} label={label} onClick={() => set(!value)} />
}
export function Action({
  children,
  onClick,
  disabled,
  primary = false,
  title,
}: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  primary?: boolean
  title?: string
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={primary ? 'default' : 'outline'}
      onClick={onClick}
      title={title}
      disabled={disabled}
    >
      {children}
    </Button>
  )
}
export function Surface({ value, set }: { value: Texture; set: (patch: Partial<Texture>) => void }) {
  return (
    <>
      <Choose
        label="Pattern"
        options={Patterns}
        value={value.pattern}
        empty="None"
        set={(pattern) => set({ pattern })}
      />
      <Choose
        label="Material"
        options={Materials}
        value={value.material}
        empty="None"
        set={(material) => set({ material })}
      />
      {(value.material || value.pattern) && (
        <>
          <Toggle label="Auto tint" value={value.auto} set={(auto) => set({ auto })} />
          {!value.auto && <Color label="Texture tint" value={value.tint} set={(tint) => set({ tint })} />}
          <Slider label="Intensity" value={value.intensity} set={(intensity) => set({ intensity })} unit="%" />
          <Slider label="Size" min={4} max={96} value={value.scale} set={(scale) => set({ scale })} />
          {value.pattern && (
            <Slider
              label="Thickness"
              min={0.25}
              max={6}
              step={0.25}
              value={value.thickness}
              set={(thickness) => set({ thickness })}
            />
          )}
        </>
      )}
    </>
  )
}
export async function readImage(file: File) {
  if (file.size > 5 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(file.type))
    throw Error('Choose a PNG, JPG or WebP up to 5 MB.')
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/webp', 0.86)
}
export function Photo({
  ed,
  value,
  set,
  label = 'Image',
}: {
  ed: MapEditorController
  value: string
  set: (v: string) => void
  label?: string
}) {
  const s = ed.doc.studio
  return (
    <div className="space-y-2">
      <FormField label={label}>
        <input
          className="w-full text-xs"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              const url = await readImage(f)
              const asset = { id: id(), name: f.name, url }
              ed.studio((v) => ({ ...v, assets: [...v.assets, asset] }))
              set('asset:' + asset.id)
            } catch {
              ed.notify('Choose a valid PNG, JPG or WebP up to 5 MB.')
            }
          }}
        />
      </FormField>
      <input
        className={FORM_INPUT_CLASS}
        type="url"
        key={value}
        aria-label={label + ' URL'}
        placeholder="Paste an image URL"
        defaultValue={value.startsWith('http') ? value : ''}
        onBlur={(e) => {
          const v = e.target.value.trim()
          if (!v && value.startsWith('asset:')) return
          if (!v || /^https?:\/\/\S+$/i.test(v)) set(v)
          else ed.notify('Use a valid http or https image URL.')
        }}
      />
      {s.assets.length > 0 && (
        <div className="lab-row">
          {s.assets.map((a) => (
            <button key={a.id} title={a.name} onClick={() => set('asset:' + a.id)}>
              <img className="size-10 rounded object-cover" alt={a.name} src={a.url} />
            </button>
          ))}
        </div>
      )}
      {value && (
        <div className="lab-row">
          <img src={assetURL(s, value)} className="size-14 rounded object-cover" alt={label} />
          <Action onClick={() => set('')}>Remove image</Action>
        </div>
      )}
    </div>
  )
}
