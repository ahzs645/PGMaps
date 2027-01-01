import { createElement } from 'react'
import type { IconNode, LucideIcon } from 'lucide-react'
// From its own file: PGMaps Field's bundler would take the whole library with it from the package's index.
import createLucideIcon from 'lucide-react/dist/esm/createLucideIcon.js'
import Artwork, { __iconNode as artwork } from 'lucide-react/dist/esm/icons/palette.js'
import Banknote, { __iconNode as banknote } from 'lucide-react/dist/esm/icons/banknote.js'
import Bell, { __iconNode as bell } from 'lucide-react/dist/esm/icons/bell-ring.js'
import Coffee, { __iconNode as coffee } from 'lucide-react/dist/esm/icons/coffee.js'
import Extinguisher, { __iconNode as extinguisher } from 'lucide-react/dist/esm/icons/fire-extinguisher.js'
import Fireplace, { __iconNode as fireplace } from 'lucide-react/dist/esm/icons/flame-kindling.js'
import Flag, { __iconNode as flag } from 'lucide-react/dist/esm/icons/flag.js'
import FirstAid, { __iconNode as firstAid } from 'lucide-react/dist/esm/icons/briefcase-medical.js'
import Heart, { __iconNode as heart } from 'lucide-react/dist/esm/icons/heart-pulse.js'
import Lock, { __iconNode as lock } from 'lucide-react/dist/esm/icons/lock-keyhole.js'
import LogOut, { __iconNode as logOut } from 'lucide-react/dist/esm/icons/log-out.js'
import Mailbox, { __iconNode as mailbox } from 'lucide-react/dist/esm/icons/mailbox.js'
import Note, { __iconNode as note } from 'lucide-react/dist/esm/icons/sticky-note.js'
import Card, { __iconNode as card } from 'lucide-react/dist/esm/icons/credit-card.js'
import Phone, { __iconNode as phone } from 'lucide-react/dist/esm/icons/phone.js'
import Pill, { __iconNode as pill } from 'lucide-react/dist/esm/icons/pill.js'
import RoadSign, { __iconNode as roadSign } from 'lucide-react/dist/esm/icons/octagon-alert.js'
import Sign, { __iconNode as sign } from 'lucide-react/dist/esm/icons/milestone.js'
import Signpost, { __iconNode as signpost } from 'lucide-react/dist/esm/icons/signpost.js'
import Toilet, { __iconNode as toilet } from 'lucide-react/dist/esm/icons/toilet.js'
import Users, { __iconNode as users } from 'lucide-react/dist/esm/icons/users.js'
import Vending, { __iconNode as vending } from 'lucide-react/dist/esm/icons/cup-soda.js'
import Water, { __iconNode as water } from 'lucide-react/dist/esm/icons/glass-water.js'
import Counter, { __iconNode as counter } from 'lucide-react/dist/esm/icons/hand-coins.js'
import Refuge, { __iconNode as refuge } from 'lucide-react/dist/esm/icons/shield-check.js'
import Chair, { __iconNode as chair } from 'lucide-react/dist/esm/icons/armchair.js'
import Bandage, { __iconNode as bandage } from 'lucide-react/dist/esm/icons/bandage.js'
import Eye, { __iconNode as eye } from 'lucide-react/dist/esm/icons/eye.js'
import Accessible, { __iconNode as accessible } from 'lucide-react/dist/esm/icons/accessibility.js'
import Car, { __iconNode as car } from 'lucide-react/dist/esm/icons/car.js'
import Charger, { __iconNode as charger } from 'lucide-react/dist/esm/icons/plug-zap.js'
import Bike, { __iconNode as bike } from 'lucide-react/dist/esm/icons/bike.js'
import Bus, { __iconNode as bus } from 'lucide-react/dist/esm/icons/bus.js'
import Ramp, { __iconNode as ramp } from 'lucide-react/dist/esm/icons/triangle-right.js'
import Ear, { __iconNode as ear } from 'lucide-react/dist/esm/icons/ear.js'
import Moon, { __iconNode as moon } from 'lucide-react/dist/esm/icons/moon.js'
import Recycle, { __iconNode as recycle } from 'lucide-react/dist/esm/icons/recycle.js'
import Wrench, { __iconNode as wrench } from 'lucide-react/dist/esm/icons/wrench.js'
import Shower, { __iconNode as shower } from 'lucide-react/dist/esm/icons/shower-head.js'
import Building, { __iconNode as building } from 'lucide-react/dist/esm/icons/building-2.js'
import Path, { __iconNode as path } from 'lucide-react/dist/esm/icons/route.js'
import TreeFarm, { __iconNode as treeFarm } from 'lucide-react/dist/esm/icons/tree-pine.js'
import Garden, { __iconNode as garden } from 'lucide-react/dist/esm/icons/flower-2.js'
import Baby, { __iconNode as baby } from 'lucide-react/dist/esm/icons/baby.js'
import Printer, { __iconNode as printer } from 'lucide-react/dist/esm/icons/printer.js'
import Monitor, { __iconNode as monitor } from 'lucide-react/dist/esm/icons/monitor.js'
import Scan, { __iconNode as scan } from 'lucide-react/dist/esm/icons/scan-barcode.js'
import Books, { __iconNode as books } from 'lucide-react/dist/esm/icons/library.js'
import type { MarkKind } from './campusMarks'

/** Letters without Lucide's own ring or square round them: the badge they stand in is one already. */
const lot: IconNode = [['path', { d: 'M8 21V3h5.5a5 5 0 0 1 0 10H8', key: 'p' }]]
const info: IconNode = [
  ['path', { d: 'M12 20v-9', key: 'stem' }],
  ['path', { d: 'M12 4.5h.01', key: 'dot' }],
]
/** An arched footbridge: its rail, its deck and four posts between them. */
const bridge: IconNode = [
  ['path', { d: 'M3 12q9-8 18 0', key: 'rail' }],
  ['path', { d: 'M3 18q9-8 18 0', key: 'deck' }],
  ['path', { d: 'M3 12v6M9 8.5v6M15 8.5v6M21 12v6', key: 'posts' }],
]
/** A fire hydrant from the front: its nut, bonnet, barrel, foot, side caps and the large outlet. */
const hydrant: IconNode = [
  ['path', { d: 'M12 2.5v2', key: 'nut' }],
  ['path', { d: 'M7.5 9.5a4.5 5 0 0 1 9 0', key: 'bonnet' }],
  ['path', { d: 'M6 9.5h12M8 9.5v11.5M16 9.5v11.5M5.5 21h13', key: 'barrel' }],
  ['path', { d: 'M8 13H4.5M4.5 11.5v3M16 13h3.5M19.5 11.5v3', key: 'caps' }],
  ['circle', { cx: '12', cy: '14.5', r: '1.75', key: 'outlet' }],
]
/** A speed bump from the side, on its road. */
const bump: IconNode = [
  ['path', { d: 'M2 17h3c3 0 3.5-6 7-6s4 6 7 6h3', key: 'hump' }],
  ['path', { d: 'M9 6.5V3.5M12 6.5v-3M15 6.5v-3', key: 'bars' }],
  ['path', { d: 'M2 21h20', key: 'road' }],
]
const Lot = createLucideIcon('parking', lot)
const Info = createLucideIcon('information', info)
const Bridge = createLucideIcon('bridge', bridge)
const Hydrant = createLucideIcon('hydrant', hydrant)
const Bump = createLucideIcon('speed-bump', bump)

/** The same icon for the page and, as its shapes, for the map's canvas. */
const icons: Record<MarkKind, [LucideIcon, IconNode]> = {
  'emergency-exit': [LogOut, logOut],
  aed: [Heart, heart],
  naloxone: [Pill, pill],
  'first-aid': [FirstAid, firstAid],
  'fire-extinguisher': [Extinguisher, extinguisher],
  'fire-alarm': [Bell, bell],
  'emergency-phone': [Phone, phone],
  'assembly-point': [Users, users],
  'refuge-area': [Refuge, refuge],
  'evacuation-chair': [Chair, chair],
  'bleeding-control': [Bandage, bandage],
  hydrant: [Hydrant, hydrant],
  eyewash: [Eye, eye],
  information: [Info, info],
  'bank-machine': [Banknote, banknote],
  'pay-station': [Card, card],
  mailbox: [Mailbox, mailbox],
  'service-window': [Counter, counter],
  food: [Coffee, coffee],
  vending: [Vending, vending],
  water: [Water, water],
  washroom: [Toilet, toilet],
  lockers: [Lock, lock],
  directory: [Signpost, signpost],
  sign: [Sign, sign],
  'road-sign': [RoadSign, roadSign],
  'accessible-parking': [Accessible, accessible],
  'pregnancy-parking': [Baby, baby],
  'visitor-parking': [Car, car],
  'car-charger': [Charger, charger],
  'bike-rack': [Bike, bike],
  'bus-stop': [Bus, bus],
  'bike-shelter': [Bike, bike],
  'bike-lockers': [Bike, bike],
  'bike-repair': [Wrench, wrench],
  shower: [Shower, shower],
  'parking-lot': [Lot, lot],
  'campus-building': [Building, building],
  path: [Path, path],
  bridge: [Bridge, bridge],
  garden: [Garden, garden],
  'tree-farm': [TreeFarm, treeFarm],
  ramp: [Ramp, ramp],
  'hearing-help': [Ear, ear],
  'quiet-space': [Moon, moon],
  printer: [Printer, printer],
  computers: [Monitor, monitor],
  'self-checkout': [Scan, scan],
  collection: [Books, books],
  recycling: [Recycle, recycle],
  'notice-board': [Note, note],
  fireplace: [Fireplace, fireplace],
  flagpole: [Flag, flag],
  'speed-bump': [Bump, bump],
  artwork: [Artwork, artwork],
}
export const iconOfMark = (kind: MarkKind): LucideIcon => icons[kind][0]
export const MarkIcon = ({ kind }: { kind: MarkKind }) =>
  createElement(icons[kind][0], { className: 'size-4 shrink-0', 'aria-hidden': true })

/** The icon's shapes, in a box of 24. */
export const markShapes = (kind: MarkKind): IconNode => icons[kind][1]

/** Lucide draws in a box of 24 with these few shapes. */
export function shapePath(node: IconNode) {
  const all = new Path2D()
  for (const [tag, a] of node) {
    const n = (key: string) => Number(a[key] ?? 0)
    const shape = new Path2D(tag === 'path' ? a.d : undefined)
    if (tag === 'circle') shape.arc(n('cx'), n('cy'), n('r'), 0, 2 * Math.PI)
    else if (tag === 'ellipse') shape.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, 2 * Math.PI)
    else if (tag === 'rect') shape.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'))
    else if (tag === 'line') {
      shape.moveTo(n('x1'), n('y1'))
      shape.lineTo(n('x2'), n('y2'))
    } else if (tag === 'polyline' || tag === 'polygon') {
      const v = a.points
        .trim()
        .split(/[\s,]+/)
        .map(Number)
      for (let i = 0; i < v.length; i += 2) shape.lineTo(v[i], v[i + 1])
      if (tag === 'polygon') shape.closePath()
    }
    all.addPath(shape)
  }
  return all
}
const paths = new Map<MarkKind, Path2D>()
export function markPath(kind: MarkKind) {
  let path = paths.get(kind)
  if (!path) paths.set(kind, (path = shapePath(icons[kind][1])))
  return path
}
