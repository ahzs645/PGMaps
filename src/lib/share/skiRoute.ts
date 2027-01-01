/** A ski plan keeps the entire line for library readers, plus the two public
 * place keys or picked points for reopening it on the hill. No local records. */
import { contentHash } from '../library/hash'
import { asRecord, cleanText, MAX_VERTICES, normaliseContent, randomId, validRecordId } from '../library/model'
import { shareFileName, type SharedList } from '../library/share'
import { shareFileText, shareLink, ShareTooLargeError, type ShareEnvelope } from './envelope'

type SkiEnd = string | [number, number]
export interface SharedSkiRoute {
  hill: string
  start: SkiEnd
  finish: SkiEnd
  line: number[]
  list: SharedList
}

type EndPoint = { place: string | null; point: { x: number; z: number }; label: string }
export interface SkiPlanCopy {
  hill: string
  name: string
  start: EndPoint
  finish: EndPoint
  line: ReadonlyArray<readonly number[]>
  directions: string[]
}

// Delta coding keeps even long gondola trips inside the link budget without
// dropping any vertex. Units are millionths of a degree.
export function skiLine(line: SkiPlanCopy['line']) {
  let x = 0,
    y = 0
  return line.flatMap(([lng, lat]) => {
    const nextX = Math.round(lng * 1e6),
      nextY = Math.round(lat * 1e6)
    const delta = [nextX - x, nextY - y]
    x = nextX
    y = nextY
    return delta
  })
}

export function shareSkiRoute(plan: SkiPlanCopy, origin?: string) {
  const end = ({ place, point }: EndPoint): SkiEnd => place ?? [point.x, point.z]
  const data = {
    id: randomId(),
    hill: plan.hill,
    title: `${plan.name}: ${plan.start.label} to ${plan.finish.label}`,
    start: end(plan.start),
    finish: end(plan.finish),
    line: skiLine(plan.line),
    directions: plan.directions,
  }
  const envelope = { v: 1, kind: 'ski-route', data } as const
  readSkiRoute(envelope)
  try {
    return { kind: 'link', link: shareLink(envelope, origin) } as const
  } catch (error) {
    if (!(error instanceof ShareTooLargeError)) throw error
    return { kind: 'file', name: shareFileName(data.title), text: shareFileText(envelope) } as const
  }
}

export function readSkiRoute(envelope: ShareEnvelope): SharedSkiRoute {
  const invalid = () => Error('This shared ski route is incomplete or invalid.')
  const data = asRecord(envelope.data)
  if (
    envelope.kind !== 'ski-route' ||
    !data ||
    !validRecordId(data.id) ||
    typeof data.hill !== 'string' ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(data.hill)
  )
    throw invalid()
  const { id, hill, line, directions } = data
  function end(value: unknown): SkiEnd {
    if (typeof value === 'string' && /^(hill|run|lift):[a-zA-Z0-9:-]{1,128}$/.test(value)) return value
    if (Array.isArray(value) && value.length === 2 && value.every((n) => Number.isFinite(n) && n >= 0 && n < 1e6))
      return [value[0], value[1]]
    throw invalid()
  }
  if (
    !Array.isArray(line) ||
    line.length < 4 ||
    line.length > 2 * MAX_VERTICES ||
    line.length % 2 ||
    !line.every(Number.isSafeInteger) ||
    !Array.isArray(directions) ||
    directions.length > MAX_VERTICES ||
    !directions.every((s) => typeof s === 'string' && s.length <= 512)
  )
    throw invalid()
  let x = 0,
    y = 0
  const coordinates = []
  for (let i = 0; i < line.length; i += 2) {
    x += line[i]
    y += line[i + 1]
    if (Math.abs(x) > 180e6 || Math.abs(y) > 90e6) throw invalid()
    coordinates.push([x / 1e6, y / 1e6])
  }
  const description = 'For planning only. Check access and closures at the hill.'
  const content = normaliseContent({
    kind: 'route',
    title: cleanText(data.title, 120),
    notes: [description, ...directions].join('\n'),
    tags: ['ski', hill],
    geometry: { type: 'LineString', coordinates },
    source: { name: 'Ski hills route planner', attribution: 'Runs and lifts from OpenStreetMap contributors (ODbL)' },
  })
  if (!content?.title) throw invalid()
  return {
    hill,
    start: end(data.start),
    finish: end(data.finish),
    line,
    list: { id, name: content.title, description, items: [{ ...content, hash: contentHash(content) }] },
  }
}
