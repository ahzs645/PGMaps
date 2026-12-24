/** The answer on streams, wetlands and lakes, in words. DOM- and network-free. */
import type { Answer } from './answers'
import { LEAST_OVERLAP_HA } from './auto/published'
import type { ReliefFacts } from './auto/relief'
import { NARROW_M, RESERVES, type WaterBody, type WaterFacts } from './auto/water'
import { ha, joined, measure, sentence, some } from './wording'

const LAW = 'Forest Planning and Practices Regulation, ss. 47 to 51'
const metres = (m: number) => Math.round(m).toLocaleString('en-CA') + ' m'
/** "likely S3 or S4", and what is said where no class can be given. */
export function classText({ class: own, could = [] }: Pick<WaterBody, 'class' | 'could'>) {
  if (!own) return could.length ? 'width not known' : 'too small to have a class'
  return 'likely ' + joinOr([own, ...could].sort())
}
const joinOr = (items: string[]) =>
  items.length < 2 ? items[0] : items.slice(0, -1).join(', ') + ' or ' + items.at(-1)
export const bodyName = ({ name, kind, ha: size }: WaterBody) =>
  name ?? (size === undefined ? `a ${kind}` : `a ${ha(size)} ${kind}`)

/** Where the water leaves the ground: what a planner needs before any hectares of reserve. */
function layout({ split, bodies }: WaterFacts, relief?: ReliefFacts) {
  const on = bodies.some((b) => b.insideM || b.insideHa)
  const said: string[] = []
  if (split?.pieces.length && (split.pieces.length > 1 || on))
    said.push(
      split.pieces.length > 1
        ? `The water splits the block into ${split.pieces.length} pieces: ${some(split.pieces.map(ha), 4)}.`
        : `The water leaves one piece of ${ha(split.pieces[0])}.`,
    )
  if (split && split.narrowHa >= 0.1)
    said.push(`${sentence(ha(split.narrowHa))} of that is in strips narrower than ${NARROW_M} m.`)
  if (relief?.gullies)
    said.push(
      relief.gullyM >= 1
        ? `${metres(relief.gullyM)} of stream runs in a gully up to ${Math.round(relief.deepestM)} m deep and ${Math.round(relief.widestM)} m across.`
        : `The side of a gully ${Math.round(relief.deepestM)} m deep reaches ${ha(relief.gullyHa)} of the block.`,
    )
  return said.length ? said.join(' ') + ' ' : ''
}

export function waterAnswer(water: WaterFacts, gross: number, relief?: ReliefFacts): Omit<Answer, 'topic' | 'from'> {
  const { bodies, reserveHa, mostHa, managementHa, noWidths } = water
  const missed = 'Small streams are often missing from the map, so look for them on the ground.'
  if (!bodies.length)
    return {
      verdict: 'meets',
      words: 'No stream, wetland or lake is mapped on the block, or close enough to keep trees on it.',
      assumes: missed,
      law: LAW,
    }
  const streams = bodies.filter((b) => b.insideM)
  const by = new Map<string, number>()
  for (const b of streams) by.set(classText(b), (by.get(classText(b)) ?? 0) + b.insideM!)
  const total = [...by.values()].reduce((sum, m) => sum + m, 0)
  const inside = [
    ...(streams.length
      ? [
          `${metres(total)} of stream (${by.size === 1 ? [...by.keys()][0] : joined([...by].map(([c, m]) => `${metres(m)} ${c}`))})`,
        ]
      : []),
    ...bodies.flatMap((b) => (b.insideHa ? [`${ha(b.insideHa)} of ${bodyName(b)} (${classText(b)})`] : [])),
  ]
  const beside = bodies
    .filter((b) => !b.insideM && !b.insideHa)
    .map((b) => `${bodyName(b)} ${metres(b.metres)} away (${classText(b)})`)
  const found =
    (inside.length ? `On the block: ${some(inside, 4)}. ` : '') +
    (beside.length ? `${inside.length ? 'Beside it' : 'Near the block'}: ${some(beside, 3)}. ` : '')
  const keeps = reserveHa >= LEAST_OVERLAP_HA
  const mightKeep = mostHa >= Math.max(LEAST_OVERLAP_HA, reserveHa + LEAST_OVERLAP_HA)
  const managed = managementHa >= LEAST_OVERLAP_HA
  const wider = noWidths ? 'depending on how wide the streams are' : 'if a stream is wider than estimated'
  const strips = keeps
    ? `About ${measure(reserveHa, gross)} is likely in a reserve, where the trees stay${mightKeep ? `, and up to ${ha(mostHa)} ${wider}` : ''}.`
    : mightKeep
      ? noWidths
        ? `Up to ${ha(mostHa)} could be in a reserve, ${wider}.`
        : `No reserve is likely, but up to ${ha(mostHa)} would be ${wider}.`
      : 'No reserve reaches the block.'
  const management = managed
    ? ` ${sentence(ha(managementHa))} more is in management zones, where your plan says how much to leave.`
    : ''
  const assumes =
    'Every stream is taken to have fish. ' +
    (noWidths
      ? 'Stream widths could not be read. '
      : 'Widths are worked out from the ground upstream unless a crew measured them. ') +
    'Distances are flat, not along the slope. ' +
    (relief && !relief.lidar
      ? 'No 1 m LiDAR covers this block, so a narrow gully would not show in the ground heights. '
      : '') +
    missed
  const lead = layout(water, relief)
  // What the water does to the block comes first. Each stream is in the table under it.
  const more = lead ? { more: found.trim() } : {}
  const start = lead || found
  const gully = Boolean(relief?.gullies)
  if (!keeps && !mightKeep && !managed && !gully)
    return {
      verdict: 'meets',
      ...more,
      words: start + 'None of them keeps trees on the block.',
      assumes,
      law: LAW,
      water: bodies,
    }
  return {
    verdict: 'settle',
    ...more,
    words: start + strips + management,
    next: gully
      ? 'Set the edge at the top of the gully, then measure the streams in the field.'
      : keeps
        ? 'Measure the streams in the field, or take the likely reserve out now.'
        : mightKeep
          ? 'Measure the streams in the field. A wider one keeps a reserve.'
          : 'Decide what to leave in the management zone.',
    assumes,
    law: LAW,
    ...(keeps ? { closed: [RESERVES] } : {}),
    water: bodies,
  }
}
