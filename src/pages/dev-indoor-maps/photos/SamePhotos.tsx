/**
 * What was here already of the photos that were just added. The same file is never added again, and is only told of.
 * Of the same picture in another size or format a person says which file stays: for all at once, and for any of them
 * another way.
 */
import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { stateOf, states, type LibraryPhoto } from './library'
import { larger, type Copy, type Keep } from './samePicture'
import type { Known } from './usePhotoLibrary'

/** The files that were left out are only shown, so a folder of hundreds has some of them. */
const SHOWN = 48
/** So much longer along a side, a file is worth having in place of the other. */
const LARGER = 1.1
const KEEPS: { value: Keep; label: string }[] = [
  { value: 'here', label: 'The one here' },
  { value: 'new', label: 'The new one' },
  { value: 'both', label: 'Both' },
]

export function SamePhotos({
  known: { here, copies },
  photos,
  urls,
  onSettle,
  onOpen,
  onClose,
}: {
  known: Known
  photos: readonly LibraryPhoto[]
  urls: ReadonlyMap<string, string>
  onSettle: (choices: (Copy & { keep: Keep })[]) => void
  onOpen: (id: string) => void
  /** All stay. */
  onClose: () => void
}) {
  const byId = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos])
  const pairs = useMemo(
    () =>
      copies.flatMap((copy) => {
        const [fresh, was] = [byId.get(copy.id), byId.get(copy.of)]
        return fresh && was ? [{ copy, fresh, was, times: larger(was, fresh) }] : []
      }),
    [copies, byId],
  )
  const [said, setSaid] = useState<ReadonlyMap<string, Keep>>(new Map())
  const keepOf = (id: string) => said.get(id) ?? 'here'
  const all = (keep: (pair: (typeof pairs)[number]) => Keep) =>
    setSaid(new Map(pairs.map((pair) => [pair.copy.id, keep(pair)])))
  const largest = ({ times }: { times: number }): Keep => (times >= LARGER ? 'new' : 'here')
  const every = (keep: (pair: (typeof pairs)[number]) => Keep) =>
    pairs.every((pair) => keepOf(pair.copy.id) === keep(pair))
  const [taken, left] = (['new', 'here'] as const).map(
    (keep) => pairs.filter(({ copy }) => keepOf(copy.id) === keep).length,
  )
  const both = pairs.length - taken - left
  const many = (count: number, one: string, more: string) => (count === 1 ? one : `${count.toLocaleString()} ${more}`)
  const leaves = [
    left && `${left.toLocaleString()} new ${left === 1 ? 'file goes' : 'files go'}`,
    taken && `${taken.toLocaleString()} ${taken === 1 ? 'takes' : 'take'} the place of the old file`,
    both && `${both.toLocaleString()} ${both === 1 ? 'stays' : 'stay'} beside it`,
  ].filter(Boolean)
  const face = (photo: LibraryPhoto, about: string, stays: boolean) => (
    <span className={cn('flex min-w-0 flex-1 items-center gap-2', !stays && 'opacity-45')}>
      <button
        type="button"
        aria-label={`Open ${photo.name}`}
        title="Open it. All stay as they are."
        className="h-16 w-20 shrink-0 overflow-hidden rounded border bg-muted hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onOpen(photo.id)}
      >
        {urls.has(photo.id) && (
          <img src={urls.get(photo.id)} alt="" loading="lazy" className="size-full object-cover" />
        )}
      </button>
      <span className="min-w-0 text-xs">
        <span className={cn('block truncate', !stays && 'line-through')} title={photo.name}>
          {photo.name}
        </span>
        <span className="block tabular-nums text-muted-foreground">
          {photo.width && photo.height ? `${photo.width} × ${photo.height}` : 'Size not known'}
        </span>
        <span className="block truncate text-muted-foreground">{about}</span>
      </span>
    </span>
  )
  return (
    <DialogShell
      title="Already in the library"
      subtitle={[
        pairs.length &&
          many(
            pairs.length,
            'One new photo is the same picture as one here, in another size or format',
            'new photos are the same picture as one here, in another size or format',
          ),
        here.length && many(here.length, 'one file was here already', 'files were here already'),
      ]
        .filter(Boolean)
        .join(', and ')
        .replace(/^./, (first) => first.toUpperCase())}
      onClose={onClose}
      contentProps={{ 'data-testid': 'same-photos' }}
      toolbar={
        pairs.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">For all {pairs.length.toLocaleString()}, keep</span>
            {[...KEEPS.slice(0, 2), { value: undefined, label: 'The larger one' }, KEEPS[2]].map(({ value, label }) => {
              const rule = value ? () => value : largest
              const on = every(rule)
              return (
                <Button
                  key={label}
                  size="sm"
                  variant={on ? 'default' : 'outline'}
                  aria-pressed={on}
                  onClick={() => all(rule)}
                >
                  {label}
                </Button>
              )
            })}
          </div>
        )
      }
      footer={
        pairs.length ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <p role="status" className="mr-auto text-xs text-muted-foreground">
              {leaves.join(', ')}. The place and notes of the photo here stay with it.
            </p>
            <Button variant="outline" onClick={onClose}>
              Keep them all
            </Button>
            <Button onClick={() => onSettle(pairs.map(({ copy }) => ({ ...copy, keep: keepOf(copy.id) })))}>
              Done
            </Button>
          </div>
        ) : (
          <div className="flex w-full justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        {!!pairs.length && (
          <ul className="divide-y rounded-md border" aria-label="New files of a picture that was here">
            {pairs.map(({ copy, fresh, was, times }) => {
              const keep = keepOf(copy.id)
              return (
                <li
                  key={copy.id}
                  // Hundreds of rows: those out of sight are not drawn.
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 p-2 [contain-intrinsic-size:auto_5rem] [content-visibility:auto]"
                >
                  {face(
                    fresh,
                    `New${times >= LARGER ? `, ${times.toFixed(1)} times as large` : times <= 1 / LARGER ? ', smaller' : ''}`,
                    keep !== 'here',
                  )}
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  {face(was, `Here: ${states[stateOf(was)].toLowerCase()}`, keep !== 'new')}
                  <SegmentedControl<Keep>
                    label={`Which to keep of ${fresh.name}`}
                    size="sm"
                    value={keep}
                    options={KEEPS}
                    onChange={(next) => setSaid(new Map(said).set(copy.id, next))}
                  />
                </li>
              )
            })}
          </ul>
        )}
        {!!here.length && (
          <section className="space-y-1.5">
            <h3 className="text-sm font-medium">
              {here.length === 1 ? 'The same file' : `The same files (${here.length.toLocaleString()})`}
            </h3>
            <p className="text-xs text-muted-foreground">
              {here.length === 1 ? 'It was' : 'They were'} not added again. There is nothing to do.
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {here.slice(0, SHOWN).map((id) => {
                const photo = byId.get(id)
                return (
                  photo && (
                    <li key={id} className="w-20">
                      <button
                        type="button"
                        title={`Open ${photo.title ?? photo.name}`}
                        className="block h-14 w-full overflow-hidden rounded border bg-muted hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => onOpen(id)}
                      >
                        {urls.has(id) && (
                          <img src={urls.get(id)} alt="" loading="lazy" className="size-full object-cover" />
                        )}
                      </button>
                      <span className="block truncate text-2xs text-muted-foreground">{photo.name}</span>
                    </li>
                  )
                )
              })}
            </ul>
            {here.length > SHOWN && (
              <p className="text-xs text-muted-foreground">And {(here.length - SHOWN).toLocaleString()} more.</p>
            )}
          </section>
        )}
      </div>
    </DialogShell>
  )
}
