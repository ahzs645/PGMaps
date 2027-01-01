import { useState } from 'react'
import { asMark, palette, transformMark, type Ink, type Mark } from '@/lib/fieldNotes/markup'

export function useInkEdit(ink: Ink, change: (next: Ink) => void) {
  const [selected, select] = useState(0)
  const index = Math.min(selected, Math.max(0, ink.length - 1))
  const [past, history] = useState<Ink[]>([])
  const [future, forward] = useState<Ink[]>([])
  // Drawing a new stroke or switching attachments starts a new history.
  // The Expo bridge serializes arrays, so reference identity is not stable.
  const [expected, expectInk] = useState<Ink>()
  const valid = expected === ink || (!!expected && JSON.stringify(expected) === JSON.stringify(ink))
  function commit(next: Ink) {
    expectInk(next)
    change(next)
  }
  const current = ink[index] && asMark(ink[index])
  const replace = (next: Ink) => {
    history(valid ? [...past.slice(-19), ink] : [ink])
    forward([])
    commit(next)
  }
  function apply(mark: Mark) {
    if (current) replace(ink.map((m, i) => (i === index ? mark : m)))
  }
  return {
    index,
    select,
    ink,
    current,
    apply,
    remove() {
      replace(ink.filter((_, i) => i !== index))
      select(Math.max(0, index - 1))
    },
    undo:
      valid && past.length
        ? () => {
            history(past.slice(0, -1))
            forward([...future, ink])
            commit(past[past.length - 1])
            select(0)
          }
        : undefined,
    redo:
      valid && future.length
        ? () => {
            forward(future.slice(0, -1))
            history([...past, ink])
            commit(future[future.length - 1])
            select(0)
          }
        : undefined,
  }
}
export type InkEdit = ReturnType<typeof useInkEdit>
const control = {
  border: '1px solid #84969a70',
  font: 'inherit',
  color: 'inherit',
  background: '#8296a11a',
  minHeight: 34,
  padding: '4px 8px',
  borderRadius: 8,
  cursor: 'pointer',
} as const

export function InkControls({ edit: e }: { edit: InkEdit }) {
  const m = e.current
  return (
    <div
      style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', font: '13px system-ui', marginTop: 5 }}
    >
      <button
        type="button"
        style={control}
        disabled={!e.ink.length}
        onClick={() => e.select((e.index + 1) % e.ink.length)}
      >
        {m ? 'Mark ' + (e.index + 1) + ' of ' + e.ink.length + ' · Next' : 'Select mark'}
      </button>
      {m && (
        <>
          <button
            type="button"
            style={control}
            aria-label="Shrink mark"
            onClick={() => e.apply(transformMark(m, 0, 0, 1 / 1.2))}
          >
            −
          </button>
          <button
            type="button"
            style={control}
            aria-label="Enlarge mark"
            onClick={() => e.apply(transformMark(m, 0, 0, 1.2))}
          >
            +
          </button>
          <button type="button" style={control} onClick={e.remove}>
            Delete mark
          </button>
          {m.kind === 'pin' && (
            <input
              aria-label="Edit label"
              maxLength={100}
              style={{ ...control, width: '100%' }}
              defaultValue={m.text}
              key={e.index + '-' + m.text}
              onBlur={(ev) => {
                const text = ev.currentTarget.value.trim()
                if (text && text !== m.text) e.apply({ ...m, text })
                else ev.currentTarget.value = m.text
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter') ev.currentTarget.blur()
              }}
            />
          )}
          <div style={{ display: 'flex', gap: 4 }}>
            {palette.map((p) => (
              <button
                type="button"
                key={p.value}
                aria-label={'Recolour ' + p.label}
                aria-pressed={m.color === p.value}
                style={{ ...control, width: 30, background: p.value, color: 'white', padding: 0 }}
                onClick={() => e.apply({ ...m, color: p.value })}
              >
                {m.color === p.value ? '✓' : ''}
              </button>
            ))}
          </div>
        </>
      )}
      <button type="button" style={control} disabled={!e.undo} onClick={e.undo}>
        Undo edit
      </button>
      <button type="button" style={control} disabled={!e.redo} onClick={e.redo}>
        Redo
      </button>
      <span>{e.ink.length ? 'Touch a mark to select it. Drag to move.' : 'Draw a mark first.'}</span>
    </div>
  )
}
