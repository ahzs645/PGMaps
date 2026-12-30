/** The photos of a walk against each other: how many points each two share, and where the walk does not hold together. */
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { TextButton } from '@/components/ui/text-button'
import { useElementSize } from '@/hooks/useElementSize'
import { useDark } from '../../useDark'
import type { LibraryPhoto } from '../library'
import { breaksIn, pairsOf, SHADES, shadeOf, tooFar } from './matrix'
import { AGREES, middle, pairOf, pointsOff } from './pairs'
import { degrees } from './pointColours'
import type { Pairs } from './usePairs'

/** One hue: the more points, the further from the page's own colour. */
const RAMPS = {
  light: ['#d3e5fa', '#9fc6f3', '#63a1ea', '#257de0', '#154e94'],
  dark: ['#1b3654', '#235288', '#2f74bf', '#5a9fe8', '#a6cdf7'],
}
const OFF = '#f47230'
/** Pixels of the row's and the column's numbers. */
const EDGE = 26

export function MatchMatrix({
  photo,
  rows,
  urls,
  work: { pairs, share, trouble, compare, stop },
  onPair,
}: {
  photo: LibraryPhoto
  /** In the order they were taken. */
  rows: readonly LibraryPhoto[]
  urls: ReadonlyMap<string, string>
  work: Pairs
  /** Shows the points of two photos. */
  onPair: (id: string, other: string) => void
}) {
  const ramp = RAMPS[useDark() ? 'dark' : 'light']
  const box = useRef<HTMLDivElement>(null)
  const space = useElementSize(box, { box: 'content' })
  const cell = Math.max(6, Math.floor((Math.min(space.width, space.height) - EDGE) / Math.max(1, rows.length)))
  const [over, setOver] = useState<readonly [number, number]>()
  const left = useMemo(() => pairsOf(rows, pairs), [rows, pairs])
  const breaks = useMemo(() => breaksIn(rows, pairs), [rows, pairs])
  const cells = useMemo(
    () =>
      rows.flatMap((a, i) =>
        rows.slice(i + 1).map((b, k) => {
          const both = pairOf(pairs, a.id, b.id)
          const off =
            both?.matches.length && a.camera && b.camera ? middle(pointsOff(both, a.camera, b.camera)) : undefined
          return { i, j: i + 1 + k, shared: both?.matches.length, off, far: !both && tooFar(a, b) }
        }),
      ),
    [rows, pairs],
  )
  const at = (event: PointerEvent) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const [j, i] = [event.clientX - rect.left, event.clientY - rect.top].map((v) => Math.floor((v - EDGE) / cell))
    return i >= 0 && j >= 0 && i < rows.length && j < rows.length && i !== j ? ([i, j] as const) : undefined
  }
  const row = rows.findIndex(({ id }) => id === photo.id)
  const known = over && cells.find(({ i, j }) => i === Math.min(...over) && j === Math.max(...over))
  const side = EDGE + rows.length * cell
  const names = (i: number) => rows[i].title ?? rows[i].name
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {share !== undefined ? (
          <>
            <Button size="sm" variant="outline" onClick={stop}>
              Stop
            </Button>
            <span role="status">Comparing… {Math.round(share * 100)}%</span>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={!left.length} onClick={() => void compare(left)}>
            {left.length ? `Compare ${left.length.toLocaleString()} pairs` : 'All compared'}
          </Button>
        )}
        <ul
          className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground"
          aria-label="Points in both"
        >
          <li className="flex items-center gap-1">
            <span className="size-3 rounded-sm border" /> None
          </li>
          {SHADES.map((from, i) => (
            <li key={from} className="flex items-center gap-1 tabular-nums">
              <span className="size-3 rounded-sm" style={{ backgroundColor: ramp[i] }} />
              {SHADES[i + 1] ? `${from}–${SHADES[i + 1] - 1}` : `${from}+`}
            </li>
          ))}
          <li className="flex items-center gap-1">
            <span className="size-2 rounded-full" style={{ backgroundColor: OFF }} /> Cameras disagree
          </li>
        </ul>
      </div>
      {trouble && <p className="text-xs">{trouble}</p>}
      <div className="flex min-h-0 flex-1 flex-wrap gap-3 overflow-auto">
        <div ref={box} className="min-h-60 min-w-60 flex-1">
          {space.width > 0 && (
            <svg
              role="img"
              aria-label={`${rows.length} photos of the walk against each other`}
              data-testid="match-matrix"
              width={side}
              height={side}
              className={over ? 'cursor-pointer' : undefined}
              onPointerMove={(event) => setOver(at(event))}
              onPointerLeave={() => setOver(undefined)}
              onClick={(event) => {
                const one = at(event as unknown as PointerEvent)
                if (one) onPair(rows[one[0]].id, rows[one[1]].id)
              }}
            >
              {rows.map(({ id }, i) =>
                cell >= 16 || i % 5 === 0 ? (
                  <g key={id} className="fill-muted-foreground text-2xs tabular-nums">
                    <text x={EDGE - 5} y={EDGE + (i + 0.5) * cell} textAnchor="end" dominantBaseline="central">
                      {i + 1}
                    </text>
                    <text x={EDGE + (i + 0.5) * cell} y={EDGE - 8} textAnchor="middle">
                      {i + 1}
                    </text>
                  </g>
                ) : null,
              )}
              {cells.flatMap(({ i, j, shared, off, far }) =>
                [
                  [i, j],
                  [j, i],
                ].map(([r, c]) => (
                  <g key={`${r} ${c}`}>
                    <rect
                      x={EDGE + c * cell + 0.5}
                      y={EDGE + r * cell + 0.5}
                      width={cell - 1}
                      height={cell - 1}
                      rx={1.5}
                      fill={shared ? ramp[shadeOf(shared) - 1] : 'transparent'}
                      stroke="currentColor"
                      strokeOpacity={shared === undefined ? (far ? 0.04 : 0.12) : shared ? 0 : 0.3}
                    />
                    {off !== undefined && off > AGREES && (
                      <circle
                        cx={EDGE + (c + 0.5) * cell}
                        cy={EDGE + (r + 0.5) * cell}
                        r={Math.max(1.5, cell / 6)}
                        fill={OFF}
                        className="stroke-background"
                      />
                    )}
                  </g>
                )),
              )}
              {rows.map(({ id }, i) => (
                <rect
                  key={id}
                  x={EDGE + i * cell + 0.5}
                  y={EDGE + i * cell + 0.5}
                  width={cell - 1}
                  height={cell - 1}
                  rx={1.5}
                  className="fill-muted"
                />
              ))}
              {row >= 0 && (
                <rect
                  x={EDGE}
                  y={EDGE + row * cell}
                  width={rows.length * cell}
                  height={cell}
                  fill="none"
                  className="stroke-foreground"
                  strokeWidth={1.5}
                />
              )}
              {over && (
                <rect
                  x={EDGE + over[1] * cell}
                  y={EDGE + over[0] * cell}
                  width={cell}
                  height={cell}
                  fill="none"
                  className="stroke-foreground"
                  strokeWidth={2}
                />
              )}
            </svg>
          )}
        </div>
        <div className="w-52 shrink-0 space-y-2 text-xs">
          {over ? (
            <>
              {over.map((i) => (
                <figure key={i}>
                  {urls.has(rows[i].id) && (
                    <img src={urls.get(rows[i].id)} alt="" className="h-28 w-full rounded bg-muted object-contain" />
                  )}
                  <figcaption className="truncate">
                    {i + 1}. {names(i)}
                  </figcaption>
                </figure>
              ))}
              <p>
                {known?.shared === undefined
                  ? known?.far
                    ? 'Too far apart to compare.'
                    : 'Not compared yet. Click to compare the two.'
                  : known.shared
                    ? `${known.shared} points in both${known.off === undefined ? '' : `, off by ${degrees(known.off)} in the middle`}. Click to see them.`
                    : 'Nothing in both.'}
              </p>
            </>
          ) : (
            <>
              <p>
                Each square is two photos of the walk, by the order they were taken. Its colour says how many points
                they share. The outlined row is the open photo.
              </p>
              {!!breaks.length && (
                <div className="space-y-1">
                  <p className="font-medium">Where the walk breaks off</p>
                  <ul className="max-h-40 space-y-1 overflow-y-auto">
                    {breaks.map((i) => (
                      <li key={i}>
                        <TextButton onClick={() => onPair(rows[i].id, rows[i + 1].id)}>
                          Between {i + 1} and {i + 2}
                        </TextButton>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
