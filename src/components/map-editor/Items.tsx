import { StyledSelect } from '@/components/ui/styled-select'
import { useState } from 'react'
import { Trash2, Copy, LocateFixed } from 'lucide-react'
import { type MapEditorController } from './use-map-editor'
import {
  type Preset,
  type Item,
  kind,
  nameOf,
  markerStyle,
  areaStyle,
  pathStyle,
  id,
  newArticle,
  featureNames,
} from './document'
import { Action, Text, Toggle } from './fields'
import { centerOf } from './geometry'

export function Details({ ed, item }: { ed: MapEditorController; item: Item }) {
  const s = ed.doc.studio
  return (
    <>
      <Text label="Label" value={item.label} set={(label) => ed.update(item, { label })} />
      <Text
        label="Classic note"
        multi
        max={500000}
        value={item.note}
        set={(note) => ed.update(item, { note })}
        placeholder="Add a note or Markdown…"
      />
      <Toggle label="Pin in map index" value={item.pinned} set={(pinned) => ed.update(item, { pinned })} />
      <div className="lab-row">
        <Action
          onClick={() => {
            ed.studio((v) => ({
              ...v,
              articles: [...v.articles, newArticle({ title: nameOf(item), body: item.note, links: ed.selection })],
            }))
            ed.navigate('story')
            ed.go(s.articles.length, false)
          }}
        >
          Create linked article
        </Action>
        <Action onClick={() => ed.remove()}>
          <Trash2 size={15} />
          Delete {ed.selection.length > 1 ? ed.selection.length : kind(item).slice(0, -1)}
        </Action>
      </div>
    </>
  )
}
export function Styles({ ed, k }: { ed: MapEditorController; k: Preset['kind'] }) {
  const [name, setName] = useState('')
  const item = ed.selected && kind(ed.selected) === k ? ed.selected : null
  const styles = ed.doc.studio.styles.filter((v) => v.kind === k)
  function save(existing?: Preset) {
    const common = { id: existing?.id ?? id(), name: name.trim() || existing?.name || 'Style ' + (styles.length + 1) }
    const preset: Preset =
      k === 'markers'
        ? { ...common, kind: k, style: markerStyle.parse(item ?? ed.marker) }
        : k === 'areas'
          ? { ...common, kind: k, style: areaStyle.parse(item ?? ed.area) }
          : { ...common, kind: k, style: pathStyle.parse(item ?? ed.path) }
    ed.studio((v) => ({
      ...v,
      styles: existing ? v.styles.map((p) => (p.id === existing.id ? preset : p)) : [...v.styles, preset],
    }))
    setName('')
  }
  function apply(p: Preset) {
    if (p.kind === 'markers') ed.setMarker(p.style)
    if (p.kind === 'paths') ed.setPath(p.style)
    if (p.kind === 'areas') ed.setArea(p.style)
    if (!item) return
    if (p.kind === 'areas') {
      const look: Partial<typeof p.style> = { ...p.style }
      delete look.type
      ed.update(item, { ...look, styleId: p.id }, true)
    } else ed.update(item, { ...p.style, styleId: p.id }, true)
  }
  return (
    <details className="lab-group">
      <summary>Reusable styles · {styles.length}</summary>
      <div className="lab-stack">
        <Text label="Style name" value={name} set={setName} />
        <Action onClick={() => save()}>Save current style</Action>
        {styles.map((p) => (
          <div className="lab-row" key={p.id}>
            <Action onClick={() => apply(p)}>{p.name}</Action>
            <Action onClick={() => save(p)}>Update</Action>
            <Action
              title="Remove preset"
              onClick={() =>
                ed.studio((v) => ({
                  ...v,
                  styles: v.styles.filter((q) => q.id !== p.id),
                  [k]: v[k].map((q) => (q.styleId === p.id ? { ...q, styleId: undefined } : q)),
                }))
              }
            >
              <Trash2 size={15} />
            </Action>
          </div>
        ))}
        <p className="lab-hint">
          Choose a style to apply it to selected {k} or to new ones. Shift-click to select several. Updating a preset
          keeps existing features intact.
        </p>
      </div>
    </details>
  )
}
export function Index({ ed }: { ed: MapEditorController }) {
  const [find, setFind] = useState('')
  const [filter, set] = useState('')
  const list = ed.items
    .filter(
      (i) =>
        (!filter || i.type === filter || i.styleId === filter) &&
        (nameOf(i) + ' ' + i.note).toLowerCase().includes(find.toLowerCase()),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
  return (
    <div className="lab-stack">
      <Text label="Find on this map" value={find} set={setFind} placeholder="Search names and notes…" />
      <StyledSelect
        aria-label="Filter by style"
        className="lab-select"
        value={filter}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">All elements ({ed.items.length})</option>
        {[...new Set(ed.items.map((i) => i.type))].map((v) => (
          <option key={v} value={v}>
            {featureNames[v]}
          </option>
        ))}
        {ed.doc.studio.styles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </StyledSelect>
      {list.map((i) => {
        const [x, y] = centerOf(i)
        return (
          <div key={i.id} className="lab-item">
            {!ed.preview && (
              <input
                type="checkbox"
                aria-label={'Include ' + nameOf(i)}
                checked={ed.selection.includes(i.id)}
                onChange={() => ed.select(i, true)}
              />
            )}
            <button
              className="min-w-0 flex-1 text-left"
              onClick={() => {
                ed.select(i)
                ed.focus([i.id])
              }}
            >
              <strong className="block truncate">
                {i.pinned ? '★ ' : ''}
                {nameOf(i)}
              </strong>
              <span className="lab-hint">
                {featureNames[i.type]} · {y.toFixed(4)}, {x.toFixed(4)}
              </span>
            </button>
            <a
              className="text-xs text-primary underline"
              href={'https://www.openstreetmap.org/directions?to=' + y + '%2C' + x}
              target="_blank"
              rel="noreferrer"
            >
              Directions
            </a>
          </div>
        )
      })}
      {!list.length && <p className="lab-hint">No matching elements</p>}
      {ed.selection.length > 0 && !ed.preview && (
        <div className="lab-row">
          <Action onClick={() => ed.focus(ed.selection)}>
            <LocateFixed />
            Fit
          </Action>
          {ed.selected && <Action onClick={() => ed.editSelection()}>Edit selection</Action>}
          <Action onClick={() => ed.remove()}>Delete selected</Action>
        </div>
      )}
      {!ed.preview && ed.selected && (
        <Action
          onClick={() => {
            const src = ed.selected!
            const k = kind(src)
            const copy = { ...src, id: id(), label: nameOf(src) + ' copy' }
            ed.studio((v) => ({ ...v, [k]: [...v[k], copy] }))
            ed.setSelection([copy.id])
          }}
        >
          <Copy />
          Duplicate first
        </Action>
      )}
    </div>
  )
}
