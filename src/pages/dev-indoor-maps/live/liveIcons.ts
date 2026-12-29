/** The live view's icons as shapes for the map's canvas, in a box of 24. Lucide's, as the rest of the page. */
import type { IconNode } from 'lucide-react'
import { __iconNode as brush } from 'lucide-react/dist/esm/icons/brush.js'
import { __iconNode as camera } from 'lucide-react/dist/esm/icons/cctv.js'
import { __iconNode as extinguisher } from 'lucide-react/dist/esm/icons/fire-extinguisher.js'
import { __iconNode as firstAid } from 'lucide-react/dist/esm/icons/briefcase-medical.js'
import { __iconNode as bell } from 'lucide-react/dist/esm/icons/bell-ring.js'
import { __iconNode as droplet } from 'lucide-react/dist/esm/icons/droplets.js'
import { __iconNode as door } from 'lucide-react/dist/esm/icons/door-open.js'
import { __iconNode as flame } from 'lucide-react/dist/esm/icons/flame.js'
import { __iconNode as heart } from 'lucide-react/dist/esm/icons/heart-pulse.js'
import { __iconNode as person } from 'lucide-react/dist/esm/icons/user-round.js'
import { __iconNode as pill } from 'lucide-react/dist/esm/icons/pill.js'
import { __iconNode as way } from 'lucide-react/dist/esm/icons/log-out.js'
import { __iconNode as screen } from 'lucide-react/dist/esm/icons/monitor.js'
import { __iconNode as sensor } from 'lucide-react/dist/esm/icons/thermometer.js'
import { __iconNode as shield } from 'lucide-react/dist/esm/icons/shield.js'
import { __iconNode as wifi } from 'lucide-react/dist/esm/icons/wifi.js'
import { __iconNode as wrench } from 'lucide-react/dist/esm/icons/wrench.js'
import { shapePath } from '../campusMarkIcons'

const nodes = {
  alarm: bell,
  brush,
  camera,
  door,
  exit: way,
  extinguisher,
  'first-aid': firstAid,
  flame,
  aed: heart,
  naloxone: pill,
  person,
  screen,
  sensor,
  shield,
  standpipe: droplet,
  'access-point': wifi,
  wrench,
} satisfies Record<string, IconNode>
export type LiveIcon = keyof typeof nodes

const paths = new Map<LiveIcon, Path2D>()
export function livePath(icon: LiveIcon) {
  let path = paths.get(icon)
  if (!path) paths.set(icon, (path = shapePath(nodes[icon])))
  return path
}
