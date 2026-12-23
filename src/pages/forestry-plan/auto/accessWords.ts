/** The way in and the haul, in plain words, for the plan and its report. DOM- and network-free. */
import { roadCostText } from '@/lib/forestry/planRoad'
import { joined, sentence } from '../wording'
import type { Structure } from '@/lib/forestry/bridges'
import { LOADED_T, type AccessFacts, type MillHaul, type RoadTouch } from './access'
import type { Connection, Link } from './connect'

/** "120 m", "3.7 km". */
export const distance = (metres: number) =>
  metres < 1000 ? `${Math.round(metres)} m` : `${Number((metres / 1000).toFixed(1)).toLocaleString('en-CA')} km`

const KINDS = {
  highway: 'highway',
  public: 'public road',
  fsr: 'forest service road',
  resource: 'resource road',
  ferry: 'ferry',
}
export const roadName = (road: RoadTouch) =>
  road.name ?? `an unnamed ${['rough', 'loose'].includes(road.surface) ? road.surface + ' ' : ''}${KINDS[road.kind]}`

const heldAs = ({ tenure }: RoadTouch) =>
  tenure
    ? `, on record as ${tenure.kind === 'fsr' ? 'forest service road' : 'road permit'} ${tenure.file}${tenure.active ? '' : ', no longer active'}`
    : ''
function crosses({ crosses: c }: RoadTouch) {
  if (!c) return ''
  const over = [
    ...c.water,
    ...(c.streams ? [c.streams === 1 ? 'one mapped stream' : c.streams + ' mapped streams'] : []),
  ]
  return over.length ? ` The straight line crosses ${joined(over)}.` : ' The straight line crosses no mapped water.'
}

/** What the block meets, and what else is close enough to matter. */
export function wayIn(access: AccessFacts, link?: Link): string[] {
  const { road, fsr, across, shorter, apart, grownIn } = access
  const said: string[] = []
  if (link?.own) {
    said.push(
      `By the road you chose for it, ${distance(link.own.metres)} long${link.own.cost ? ', ' + roadCostText(link.own.cost) : ''}.`,
    )
    if (road?.metres)
      said.push(`The nearest mapped road is ${roadName(road)}, ${distance(road.metres)} away${heldAs(road)}.`)
    return said
  }
  if (road)
    said.push(
      road.metres === 0
        ? `A mapped road already reaches it: ${roadName(road)}${heldAs(road)}.`
        : `${sentence(distance(road.metres))} from ${roadName(road)}${heldAs(road)}.${crosses(road)}`,
    )
  else said.push('No mapped road within 40 km joins a highway, so the way out is not known.')
  if (link?.through)
    said.push(
      link.metres
        ? `It is only ${distance(link.metres)} from ${link.through}, so one road can serve both.`
        : `It touches ${link.through}, so one road can serve both.`,
    )
  if (across)
    said.push(
      `${sentence(roadName(across))} is closer, ${distance(across.metres)}, but across ${joined(across.crosses?.water ?? ['water'])}.`,
    )
  if (shorter)
    said.push(
      `Building ${distance(shorter.road.metres)} to ${roadName(shorter.road)} instead would shorten the haul to ${shorter.mill} by about ${shorter.saves} km.${crosses(shorter.road)}`,
    )
  if (apart)
    said.push(
      `${sentence(roadName(apart))} is closer, ${distance(apart.metres)}, but the map does not join it to a highway.`,
    )
  if (grownIn)
    said.push(
      `${sentence(roadName(grownIn))} is closer, ${distance(grownIn.metres)}, but mapped as grown in. It may be cheaper to reopen.`,
    )
  if (fsr) said.push(`The nearest named forest service road is ${roadName(fsr)}, ${distance(fsr.metres)} away.`)
  return said
}

export const millName = (m: MillHaul) => `${m.company}, ${m.town}`
export const haulLength = (m: MillHaul) => `${Math.round(m.km)} km, ${Math.round(m.pavedKm)} km of it paved`
export const haulRoute = (m: MillHaul) =>
  `Loaded trucks leave to the ${m.heading}` +
  (m.via.length ? `, then ${m.via.join(', ')}` : '') +
  (m.ferry ? ', with a ferry crossing' : '') +
  '.'

const bridgeName = ({ name, culvert, road }: Structure) =>
  `the ${name} ${culvert ? 'culvert' : 'bridge'}${road ? ' on ' + roadTitle(road) : ''}`
/** The register prints some road names in capitals. */
const roadTitle = (road: string) =>
  road === road.toUpperCase() && !/\d/.test(road)
    ? road.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase()).replace(/\bFsr\b/, 'FSR') // prettier-ignore
    : road
const carries = ({ tonnes, closed, inspected }: Structure) =>
  (closed
    ? 'is recorded as closed'
    : tonnes === undefined
      ? 'has no load limit on record'
      : `is rated for ${tonnes} t`) + (inspected ? ` (inspected ${inspected})` : '')
/** The load limits on the way to a mill, or nothing where the way was read before they were. */
export function bridgesText({ bridges }: MillHaul): string | undefined {
  if (!bridges) return
  const { count, weak } = bridges
  if (!count) return 'No ministry bridge or large culvert is on record along it.'
  if (!weak.length)
    return count === 1
      ? 'The one ministry bridge or large culvert along it is rated for a loaded highway truck.'
      : `All ${count} ministry bridges and large culverts along it are rated for a loaded highway truck.`
  const shown = weak.slice(0, 3)
  const more = weak.length - shown.length
  return (
    `${sentence(joined(shown.map((b) => `${bridgeName(b)} ${carries(b)}`)))}.` +
    (more ? ` ${more} more may not carry a loaded truck.` : '') +
    ` A loaded highway truck can weigh ${LOADED_T} t.`
  )
}
/** Beside a mill further off, so the ways can be told apart. */
export const weakest = ({ bridges }: MillHaul) =>
  bridges?.weak.length ? ', past a bridge that may not carry a loaded truck' : ''

const weakAhead = (mills: MillHaul[]) =>
  mills[0]?.bridges?.weak.length
    ? ['Load limits, with the district: a way round, lighter loads or work on the bridge.']
    : []
/** What has to be arranged before wood moves on these roads. */
/** `own` when the block has a road of its own designed, so what the straight line meets no longer counts. */
export function toArrange({ road, mills }: AccessFacts, own?: Link['own']): string[] {
  if (own)
    return [
      'Authority to build the new road, usually a road permit.',
      'A crossing for each stream the road meets, sized on the ground.',
      'Use and upkeep of the road it joins, with whoever holds it.',
      ...weakAhead(mills),
    ]
  if (!road) return ['Find the way out on the ground or from the district before planning the haul.']
  const said: string[] = []
  if (road.metres > 0) said.push('Authority to build the new road, usually a road permit.')
  if (road.crosses?.streams || road.crosses?.water.length)
    said.push('A crossing for each stream the road meets, sized on the ground.')
  if (road.tenure?.kind === 'permit')
    said.push(
      road.tenure.active
        ? `Use and upkeep of the road, with the holder of road permit ${road.tenure.file}.`
        : `Who looks after the road now. Road permit ${road.tenure.file} is no longer active.`,
    )
  else if (road.tenure === null && ['resource', 'fsr'].includes(road.kind))
    said.push('Who looks after the road. No forest tenure is on record where the block meets it.')
  if (road.tenure?.kind === 'fsr' || mills[0]?.via.some((name) => /\bFSR\b/.test(name)))
    said.push('A road use permit to haul on the forest service road (Forest and Range Practices Act, s. 22.1).')
  said.push(...weakAhead(mills))
  if (road.surface === 'rough') said.push('A look at the road’s condition. The road atlas lists it as rough.')
  return said
}

/** One line for each block, in the order the road reaches them. */
export const linkText = (l: Link) =>
  (l.own
    ? `by the road you chose, ${distance(l.own.metres)}${l.own.cost ? ', ' + roadCostText(l.own.cost) : ''}`
    : l.through
      ? l.metres
        ? `${distance(l.metres)} on from ${l.through}`
        : `beside ${l.through}`
      : l.metres
        ? `${distance(l.metres)} from ${roadName(l.road!)}`
        : `on ${roadName(l.road!)}`) +
  (l.neededBy ? `. Build it by ${l.neededBy.year}, when ${l.neededBy.for} beyond it is cut` : '')
export function connectionText({ metres, apart, designed, links, unknown }: Connection) {
  const shared = links.some((l) => l.through)
  return (
    (metres
      ? `About ${distance(metres)} of new road between the blocks and the mapped roads, in straight lines.` +
        (shared && apart - metres >= 100 ? ` Building to each block on its own would take ${distance(apart)}.` : '')
      : designed
        ? 'No other new road is needed to reach the blocks.'
        : 'Mapped roads already reach every block.') +
    (designed ? ` The roads you chose come to ${distance(designed)}.` : '') +
    (unknown.length ? ` Not worked out for ${joined(unknown)}.` : '')
  )
}
