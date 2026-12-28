import { DoorOpen, Snowflake, Spline } from 'lucide-react'
import { doorRows, type DoorRow } from '../doorDraft'
import { floorName } from '../campus'
import { heldOf, removeMany } from '../manyPaths'
import {
  allPaths,
  apart,
  current,
  endsOf,
  metresOf,
  movePoint,
  nearestOn,
  pathLinesNow,
  placeOf,
  pointHeld,
  removePoint,
  removeStretch,
  type PathDesk,
} from '../pathDraft'
import type { PathEdits } from '../pathEditsFile'
import { snowName, snowRoute, snowRoutes, spanLines, spanMetres } from '../snowDraft'
import type { PathPreview, PathTool } from '../state/paths'
import type { Next } from '../PathEditor'
import { distanceText, type XY } from '../walking'
import { textMatches, type Check, type Problem, type SearchItem, type Selection } from './registry'
import type { EditorStep } from './steps'

// The outdoor paths and their doors, for the search, Check the map and the keys. No DOM.

export type PathContext = {
  desk: PathDesk
  preview: Pick<PathPreview, 'apart' | 'wrong'>
  nameOf: (id: string) => string
  tool: PathTool
  act: (act: { edit: (desk: PathDesk) => PathEdits; field?: string }) => void
  choose: (next?: Next) => void
  /** Goes to a step. Without `reveal` a panel that is closed, or taken up by a list, stays so. */
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
  /** Brings places outdoors into view. */
  fit: (places: readonly XY[]) => void
}

const LIMIT = 8
const doorNote = (row: DoorRow, nameOf: PathContext['nameOf']) =>
  [floorName(row.floor), row.path ? nameOf(row.path) : 'No path'].join(' · ')

export function searchPaths(context: PathContext, query: string): SearchItem[] {
  const { desk, nameOf, choose, goTo } = context
  const paths = allPaths(desk)
    .filter((id) => pathLinesNow(desk, id).length && textMatches(nameOf(id) + ' ' + id, query))
    .slice(0, LIMIT)
    .map(
      (id): SearchItem => ({
        id,
        kind: 'Paths',
        name: nameOf(id),
        detail: [id, distanceText(metresOf(desk, pathLinesNow(desk, id))), desk.edits.paths[id]?.closed ? 'Closed' : '']
          .filter(Boolean)
          .join(' · '),
        icon: Spline,
        open: () => {
          goTo('paths')
          choose({ path: id, show: true })
        },
      }),
    )
  const doors = doorRows(desk)
    .filter((row) => textMatches(['door', row.room, row.path && nameOf(row.path)].join(' '), query))
    .slice(0, LIMIT)
    .map(
      (row): SearchItem => ({
        id: row.room,
        kind: 'Doors',
        name: 'Door ' + row.room,
        detail: doorNote(row, nameOf),
        icon: DoorOpen,
        open: () => openDoor(row, context),
      }),
    )
  // A path is found once, under Paths, and its snow clearing is set there.
  const cleared = snowRoutes(desk, nameOf)
    .filter(({ id, name, kind }) => kind !== 'Path' && textMatches([name, id].join(' '), query))
    .slice(0, LIMIT)
    .map(
      (route): SearchItem => ({
        id: route.id,
        kind: 'Snow clearing',
        name: route.name,
        detail: [route.kind, route.id, distanceText(spanMetres(desk, route))].join(' · '),
        icon: Snowflake,
        open: () => {
          goTo('paths')
          choose({ snow: { id: route.id }, show: true })
        },
      }),
    )
  return [...paths, ...doors, ...cleared]
}
function openDoor({ path, to, door }: DoorRow, { choose, goTo }: PathContext, reveal = true) {
  goTo('doors', { reveal })
  // The door itself: its path may be a long one.
  choose({ path, node: to, at: [door], show: true })
}

/** An end this close to another path was probably meant to join it. */
export const NEARLY = 3
/** The ends of paths that stop just short of another path. Yields between ends: each is measured to every stretch. */
export function* nearlyJoined(
  desk: PathDesk,
): Generator<{ path: string; node: string; to: string; metres: number } | undefined> {
  const { edges, nodes } = current(desk)
  const meets = new Map<string, Set<string>>()
  for (const { from, to, sourceRoute, id } of edges)
    for (const node of [from, to]) meets.set(node, (meets.get(node) ?? new Set()).add(sourceRoute ?? id))
  const doors = new Set(doorRows(desk).map((row) => row.to))
  for (const path of allPaths(desk)) {
    if (desk.edits.paths[path]?.closed) continue
    for (const node of new Set(endsOf(desk, path))) {
      yield undefined
      // Joined to something, or where a door comes out.
      if ((meets.get(node)?.size ?? 0) > 1 || doors.has(node)) continue
      const at = placeOf(desk, node)
      if (!at) continue
      let best: { to: string; metres: number } | undefined
      for (const edge of edges) {
        if (!edge.sourceRoute || edge.sourceRoute === path) continue
        const { away } = nearestOn(desk, at, nodes[edge.from].coordinate, nodes[edge.to].coordinate)
        if (away <= NEARLY && (!best || away < best.metres)) best = { to: edge.sourceRoute, metres: away }
      }
      if (best) yield { path, node, ...best }
    }
  }
}

export function pathChecks(context: PathContext): Check[] {
  const { desk, preview, nameOf, choose, goTo } = context
  const at = (step: 'paths' | 'doors', next: Next): Pick<Problem, 'show' | 'open'> => ({
    show: () => {
      goTo(step, { reveal: false })
      choose({ ...next, show: true })
    },
    open: () => {
      goTo(step)
      choose({ ...next, show: true })
    },
  })
  return [
    {
      id: 'paths-wrong',
      title: 'Path changes to fix first',
      explain: 'The paths cannot be saved until these are put right.',
      run: () =>
        preview.wrong.map(({ path, door, snow, message }, i): Problem => {
          const row = door ? doorRows(desk).find((d) => d.room === door) : undefined
          return {
            id: String(i),
            name: path ? nameOf(path) : door ? 'Door ' + door : snow ? snowName(desk, snow, nameOf) : 'Paths',
            message,
            ...(path && pathLinesNow(desk, path).length ? at('paths', { path }) : undefined),
            ...(snow && snowRoute(desk, snow, nameOf) && at('paths', { snow: { id: snow } })),
            ...(row?.path && at('doors', { path: row.path, node: row.to })),
          }
        }),
    },
    {
      id: 'paths-apart',
      title: 'Paths that are cut off',
      explain: 'Nothing leads here from the bus shelter, so directions cannot use them. Move an end onto another path.',
      run: () => preview.apart.map((path): Problem => ({ id: path, name: nameOf(path), ...at('paths', { path }) })),
    },
    {
      id: 'paths-nearly',
      title: 'Path ends that stop short of another path',
      explain:
        'They look joined on the map but are not, so directions go another way round. Drag the end onto the other path, or leave it if there is a gap.',
      run: function* () {
        for (const end of nearlyJoined(desk))
          yield end && {
            id: end.path + '/' + end.node,
            name: nameOf(end.path),
            message:
              (end.metres < 0.1 ? 'Touches ' : 'Ends ' + end.metres.toFixed(1) + ' m from ') +
              nameOf(end.to) +
              ' without joining it',
            ...at('paths', { path: end.path, node: end.node, at: [placeOf(desk, end.node)!] }),
          }
      },
    },
    {
      id: 'doors-loose',
      title: 'Doors without a path',
      explain: 'Directions cannot go in or out here. Choose a point of a path near the door and connect it.',
      run: () =>
        doorRows(desk)
          .filter((row) => !row.path)
          .map(
            (row): Problem => ({
              id: row.room,
              name: 'Door ' + row.room,
              message: row.state === 'off' ? 'Disconnected' : undefined,
              show: () => openDoor(row, context, false),
              open: () => openDoor(row, context),
            }),
          ),
    },
  ]
}

/** The middle of a line, along it. */
export function middleOf(desk: PathDesk, line: readonly XY[]): XY | undefined {
  let left = line.slice(1).reduce((sum, to, i) => sum + apart(desk, line[i], to), 0) / 2
  for (const [i, to] of line.slice(1).entries()) {
    const long = apart(desk, line[i], to)
    if (left <= long && long) {
      const t = left / long
      return [line[i][0] + t * (to[0] - line[i][0]), line[i][1] + t * (to[1] - line[i][1])]
    }
    left -= long
  }
  return line[0]
}

export function pathSelection({ desk, nameOf, tool, act, choose, fit }: PathContext): Selection | undefined {
  const { path, node, edge, many, snow } = tool
  const linesOf = (id: string) => pathLinesNow(desk, id).map((line) => line.map((n) => placeOf(desk, n)!))
  if (snow) {
    const { id, from, to, section } = snow
    const route = id ? snowRoute(desk, id, nameOf) : undefined
    return {
      name: route ? 'Snow clearing of ' + route.name : 'Snow clearing',
      show: route && (() => fit(spanLines(desk, route, { from, to }).flat())),
      // The last thing chosen first: the end of the section, its start, the section, the route.
      clear: () =>
        choose(
          to !== undefined
            ? { snow: { id, section, from } }
            : from !== undefined
              ? { snow: { id, section } }
              : section
                ? { snow: { id } }
                : id
                  ? { snow: {} }
                  : undefined,
        ),
    }
  }
  if (many?.length) {
    const free = many.length - heldOf(desk, many).length
    return {
      name: many.length === 1 ? nameOf(many[0]) : many.length + ' paths',
      show: () => fit(many.flatMap(linesOf).flat()),
      remove: free
        ? () => {
            act({ edit: (now) => removeMany(now, many) })
            choose()
          }
        : undefined,
      clear: () => choose(),
    }
  }
  if (!path || tool.draw || !pathLinesNow(desk, path).length) return undefined
  const stretch = edge ? current(desk).edges.find((e) => e.id === edge) : undefined
  if (node) {
    const at = placeOf(desk, node)
    return {
      name: 'Point of ' + nameOf(path),
      spot: () => at && { at },
      show: () => at && fit([at]),
      remove: pointHeld(desk, path, node)
        ? undefined
        : () => {
            act({ edit: (now) => removePoint(now, path, node) })
            choose({ path })
          },
      nudge: desk.held.nodes.has(node)
        ? undefined
        : (east, north) =>
            act({
              field: 'nudge:' + node,
              edit: (now) => {
                const from = placeOf(now, node)
                const { x_m_per_degree: mx, y_m_per_degree: my } = now.walks.projection
                return from ? movePoint(now, node, [from[0] + east / mx, from[1] + north / my]) : now.edits
              },
            }),
      clear: () => choose({ path }),
    }
  }
  const line = stretch
    ? [placeOf(desk, stretch.from)!, placeOf(desk, stretch.to)!]
    : linesOf(path).sort((a, b) => b.length - a.length)[0]
  const at = middleOf(desk, line)
  return {
    name: stretch ? 'Middle of a stretch of ' + nameOf(path) : 'Middle of ' + nameOf(path),
    spot: () => at && { at },
    show: () => (stretch ? fit(line) : choose({ path, show: true })),
    remove:
      stretch && !desk.held.edges.has(stretch.id)
        ? () => {
            act({ edit: (now) => removeStretch(now, path, stretch.id) })
            choose({ path })
          }
        : undefined,
    clear: () => choose(stretch ? { path } : undefined),
  }
}
