import { useState } from 'react'
import { moveVertex, deleteVertex } from '../../routeTools/edit'
import { STRAIGHT_LEG_LABEL } from '../../routeTools/snapping'
import type { LngLat } from '../../routeTools/geometry'
import { editAgainst, splitDraft } from '../trailEdits'
import { restrictedReturn } from '../trailItems'
import { itemLabel, type LibraryItem, type LibraryContent } from '../model'
import type { LibraryStore } from '../store'
import type { DraftKind } from '../trailDraft'
import type { UI } from './HikeTools'

export function TrailEditor({
  ui,
  store,
  points,
  kind,
  name,
  notes,
  original,
  change,
  number,
  run,
}: {
  ui: UI
  store: LibraryStore
  points: LngLat[]
  kind: DraftKind
  name: string
  notes: string
  original?: LibraryContent
  change(next: LngLat[]): void
  number: string
  run(job: () => Promise<string | void>): Promise<void>
}) {
  const { Group, Text, Map, Action, Field } = ui
  const [expanded, expand] = useState(false)
  const [refs, load] = useState<LibraryItem[]>([])
  const [ref, choose] = useState<LibraryItem>()
  const [filter, search] = useState('')
  const [zoom, setZoom] = useState(1)
  const [previous, undo] = useState<LngLat[]>()
  const [active, select] = useState<number>()
  const [message, report] = useState('')
  const index = number ? Number(number) - 1 : active != null && points[active] ? active : points.length - 1
  const filtered = refs.filter((p) => p.title.toLowerCase().includes(filter.toLowerCase()))
  function edit(next: LngLat[], i: number) {
    undo(points)
    change(next)
    select(i)
    report('')
  }
  function applyReference(mode: 'join' | 'snap' | 'leg') {
    if (!ref) return
    try {
      const next = editAgainst(points, ref, mode, index, kind)
      edit(next, index + next.length - points.length)
      report('Updated using ' + itemLabel(ref) + '. Review the path before saving.')
    } catch (e) {
      report((e as Error).message)
    }
  }
  if (!expanded)
    return (
      <Group title="Manual editing">
        <Action
          go={() => {
            expand(true)
            void run(async () => {
              const { items } = await store.records()
              load(items.filter((i) => i.geometry?.type === 'LineString' && !restrictedReturn(i)))
            })
          }}
        >
          Drag, snap, split or join
        </Action>
      </Group>
    )
  return (
    <Group title="Edit route points">
      <Text>
        Drag a point on the overview or select its number in the coordinate editor. Changes affect this draft.
      </Text>
      <Map points={points} selected={index} zoom={zoom} move={(i, p) => edit(moveVertex(points, i, p), i)} />
      <Text>{'Point ' + (index + 1) + ' of ' + points.length + ' · straight legs · ' + STRAIGHT_LEG_LABEL}</Text>
      <Action go={() => setZoom(zoom === 1 ? 4 : zoom === 4 ? 16 : 1)}>{'Zoom · ' + zoom + '×'}</Action>
      <Action
        go={
          points.length > 2 && points[index]
            ? () => edit(deleteVertex(points, index), Math.max(0, index - 1))
            : undefined
        }
      >
        Delete point
      </Action>
      <Action
        go={
          previous
            ? () => {
                change(previous)
                undo(undefined)
                report('')
              }
            : undefined
        }
      >
        Undo edit
      </Action>
      <Action
        go={
          kind === 'Path' && index > 0 && index < points.length - 1 && name.trim()
            ? () => void run(() => splitDraft(store, points, index, name, notes, original))
            : undefined
        }
      >
        Save split at selected point
      </Action>
      <Text>Split a named Path at an interior point. To snap or join, choose an unrestricted saved line.</Text>
      <Field label="Find saved line" value={filter} set={search} />
      {filtered.slice(0, 5).map((p) => (
        <Action key={p.id} active={p.id === ref?.id} go={() => choose(p)}>
          {itemLabel(p)}
        </Action>
      ))}
      {!filtered.length ? <Text>No matching lines. Save a hike or import a path first.</Text> : null}
      {ref ? (
        <>
          <Text>{'Using ' + itemLabel(ref) + ' · 50 m snap limit'}</Text>
          <Action go={() => applyReference('snap')}>Snap point</Action>
          <Action go={index > 0 ? () => applyReference('leg') : undefined}>Follow trail from previous point</Action>
          <Action go={kind === 'Path' ? () => applyReference('join') : undefined}>Join saved line at end</Action>
        </>
      ) : null}
      {message ? <Text>{message}</Text> : null}
      <Action go={() => expand(false)}>Close point editor</Action>
    </Group>
  )
}
