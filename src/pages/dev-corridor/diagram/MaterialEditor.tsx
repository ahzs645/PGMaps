import { useState } from 'react'
import { FileImage, Plus, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToggleRow } from '@/components/ui/toggle-row'
import { FileButton, NameField, Hint, images, Section, Swatch } from './Fields'
import { MAX_MATERIALS, type Item, type Surface } from './model'
import { nextId } from './items'
import { assignMaterial, createMaterial, editSurface, linked, surfaceFor, usedMaterials, withPart } from './materials'
import type { Diagram } from './useDiagram'

export function MaterialControls({ d, i: source }: { d: Diagram; i: Item }) {
  const { p, ids } = d
  const [slot, select] = useState('')
  const keys = Object.keys(p.assets).filter((id) => p.assets[id].startsWith('data:image/'))
  const parts = source.asset && d.picked.length === 1 ? d.assets.media.get(source.asset)?.parts : undefined
  const part = parts?.find((entry) => entry.id === slot)
  const state = part ? source.parts?.[part.id] : undefined
  const material = linked(p, source, part)
  const used = usedMaterials(p)
  const unused = p.materials.length - used.size
  const i = { ...source, ...surfaceFor(p, source, part) }
  const set = (values: Partial<Surface>, merge?: string) =>
    d.change((old) => editSurface(old, ids, values, part), merge && [merge, source.id, part?.id].join('-'))
  function assign(id?: string) {
    d.change((old) => assignMaterial(old, ids, id, part))
  }
  function create() {
    const id = nextId()
    d.change((old) => createMaterial(old, ids, id, part))
  }
  return (
    <Section
      title="Surface"
      after={
        <Button size="xs" variant="ghost" disabled={p.materials.length >= MAX_MATERIALS} onClick={create}>
          <Plus /> New material
        </Button>
      }
    >
      {parts && (
        <>
          <StyledSelect aria-label="Material layer" value={slot} onValueChange={select}>
            <option value="">Whole model</option>
            {parts.map((v, index) => (
              <option key={v.id} value={v.id}>
                {index + 1} · {v.name}
                {source.parts?.[v.id]?.hidden ? ' (hidden)' : ''}
              </option>
            ))}
          </StyledSelect>
          {part ? (
            <div className="sd-pair">
              <ToggleRow
                label="Visible"
                active={!state?.hidden}
                onClick={() => d.modify({ parts: withPart(source, part, { hidden: !state?.hidden }).parts })}
              />
              <Button
                variant="outline"
                size="xs"
                disabled={!state}
                onClick={() => {
                  const next = { ...source.parts }
                  delete next[part.id]
                  d.modify({ parts: next })
                }}
              >
                Reset surface
              </Button>
            </div>
          ) : (
            <Hint>
              The whole model tints its original surfaces. Choose a material layer to change or hide it separately.
            </Hint>
          )}
        </>
      )}
      <StyledSelect
        aria-label="Scene material"
        value={material?.id ?? ''}
        onValueChange={(key) => assign(key || undefined)}
      >
        <option value="">Local material</option>
        {p.materials.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name}
          </option>
        ))}
      </StyledSelect>
      {material && (
        <>
          <div className="sd-row">
            <NameField
              label="Material name"
              name={material.name}
              others={p.materials.map((m) => m.name)}
              change={(name) =>
                d.patch({ materials: p.materials.map((m) => (m.id === material.id ? { ...m, name } : m)) })
              }
            />
            <Button size="xs" variant="outline" onClick={() => assign()}>
              <Unlink /> Unlink
            </Button>
          </div>
          <Hint>Surface edits affect all objects linked to this material. Unlink to keep an independent copy.</Hint>
        </>
      )}
      {unused > 0 && (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => d.patch({ materials: p.materials.filter((m) => used.has(m.id)) })}
        >
          Purge unused materials ({unused})
        </Button>
      )}
      <Swatch label="Colour" value={i.colour} onChange={(colour) => set({ colour }, 'object-colour')} />
      <NumericRangeField
        label="Opacity"
        min={0}
        max={1}
        step={0.01}
        value={i.opacity}
        display={Math.round(i.opacity * 100) + '%'}
        onChange={(opacity) => set({ opacity }, 'object-opacity')}
      />
      {i.kind !== 'text' && (
        <>
          <div className="sd-toggles">
            {(
              [
                ['edge', 'Edges'],
                ['cast', 'Cast shadow'],
                ['receive', 'Receive shadow'],
                ['front', 'Front only'],
              ] as const
            ).map(([key, name]) => (
              <ToggleRow key={key} label={name} active={i[key]} onClick={() => d.modify({ [key]: !i[key] })} />
            ))}
          </div>
          {i.kind !== 'line' && (
            <>
              <FileButton accept={images} choose={(f) => d.importFile(f, 'texture', part)}>
                <FileImage /> {i.texture ? 'Replace texture' : 'Add texture'}
              </FileButton>
              {keys.length > 0 && (
                <StyledSelect
                  aria-label="Texture"
                  value={i.texture ?? 'original'}
                  onValueChange={(key) => set({ texture: key === 'original' ? undefined : key })}
                >
                  <option value="original">Original surface</option>
                  {keys.map((key, index) => (
                    <option value={key} key={key}>
                      {d.p.items.find((it) => it.asset === key)?.name ?? 'Image ' + (index + 1)}
                    </option>
                  ))}
                </StyledSelect>
              )}
              {(i.texture || i.kind === 'image') && (
                <StyledSelect
                  aria-label="UV mapping"
                  value={i.uv}
                  onValueChange={(uv) => set({ uv: uv as Item['uv'] })}
                >
                  <option value="default">Default UV</option>
                  <option value="stretch">Stretch</option>
                  <option value="repeat">Repeat</option>
                  <option value="fit">Fit</option>
                </StyledSelect>
              )}
              <StyledSelect
                aria-label="Mask"
                value={i.mask}
                onValueChange={(mask) => set({ mask: mask as Item['mask'] })}
              >
                <option value="none">No mask</option>
                <option value="split">Split</option>
                <option value="strip">Film strip</option>
                <option value="circle">Circle</option>
                <option value="rectangle">Rectangle</option>
                <option value="star">Star</option>
                <option value="image">Image mask</option>
              </StyledSelect>
              {i.mask === 'image' && (
                <FileButton accept={images} choose={(f) => d.importFile(f, 'maskImage', part)}>
                  {i.maskImage ? 'Replace mask' : 'Choose mask image'}
                </FileButton>
              )}
              {i.mask !== 'none' && (
                <>
                  <ToggleRow label="Reverse mask" active={i.invert} onClick={() => set({ invert: !i.invert })} />
                  {(
                    [
                      ['size', 'Size', 0.1, 5, 0.05],
                      ['rotation', 'Rotation', -360, 360, 1],
                      ['dx', 'Position X', -1, 1, 0.01],
                      ['dy', 'Position Y', -1, 1, 0.01],
                      ['blur', 'Feather', 0, 1, 0.01],
                      ['spread', 'Expansion', -1, 1, 0.01],
                    ] as const
                  ).map(([key, label, min, max, step]) => (
                    <NumericRangeField
                      key={key}
                      label={label}
                      min={min}
                      max={max}
                      step={step}
                      value={i[key]}
                      onChange={(v) => set({ [key]: v }, 'mask-' + key)}
                    />
                  ))}
                </>
              )}
            </>
          )}
        </>
      )}
    </Section>
  )
}
