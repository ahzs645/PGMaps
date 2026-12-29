import * as T from 'three'
import { clamp, epilogue } from '../core/route'
import { inspectUnderside, workOnMower } from './rider'
import { halfPi } from './shapes'
import type { epilogueGarage } from './station'
import type { Mower } from './vehicle'

const at = new T.Vector3(),
  left = new T.Vector3(),
  right = new T.Vector3()

/** Pose the closing workshop shots after the normal mower update. The map
 * stays on the last known place. All motion here is local to the apron. */
export function garageAction(
  mower: Mower,
  bay: ReturnType<typeof epilogueGarage>,
  replay: number,
  reduceMotion: boolean,
  portrait: boolean,
) {
  const { root, parts, gear } = mower
  const heading = root.rotation.y
  const clock = reduceMotion ? 0 : replay - epilogue.garage
  const motion = Math.sin(clock * 3.4)
  const driving = replay >= epilogue.test
  const open = mower.engine.visible
  const engineCloseup = open && replay < 2426
  // A reverse angle for the workshop close-ups, then a wide shot looking
  // straight through the open bay as the tractor rolls left to right.
  bay.position.copy(root.position)
  bay.rotation.y = heading + (driving || engineCloseup ? halfPi : -halfPi)
  const t = clamp((replay - epilogue.test) / (epilogue.outtake - epilogue.test))
  const travel = driving ? (t * t * (3 - 2 * t) - 0.5) * 4.3 : 0
  root.rotation.set(0, heading, 0, 'YXZ')
  root.translateZ(-travel)
  bay.contactShade.position.x = travel
  bay.workerShade.visible = !driving
  for (const { pivot, wheel, radius } of gear) {
    pivot.position.y = radius
    wheel.rotation.x = -travel / radius
  }

  if (driving) {
    return {
      shot: 'roll',
      angle: bay.rotation.y,
      radius: portrait ? 6.71 : 5.18,
      elevation: 1.42,
      look: 0.96,
      slide: travel * (portrait ? 0.85 : 0.306),
    }
  }

  if (replay < 2422) {
    // He scoots clear of the footboard to speak to the overhead camera.
    const retreat = replay < epilogue.flashback ? clamp((replay - 2391) / 1.3) : clamp((replay - 2407) / 1.22)
    inspectUnderside(parts, retreat, clock)
    bay.workerShade.position.set(-0.117, 0.003, 1.12 + 0.34 * retreat)
    bay.workerShade.scale.set(0.344, 1, 1.335)
    if (replay >= 2409) {
      return {
        shot: 'aside',
        angle: heading - 1.94,
        radius: 0.87,
        elevation: portrait ? 3.74 : 2.68,
        look: 0.32,
        slide: 0.088,
      }
    }
    if (replay < epilogue.flashback) {
      return {
        shot: 'overhead',
        angle: bay.rotation.y,
        radius: 1.12,
        elevation: portrait ? 4.23 : 3.62,
        look: 0.24,
        slide: -0.03,
      }
    }
    return {
      shot: 'under',
      angle: heading - 2.58,
      radius: portrait ? 5.16 : 3.32,
      elevation: 0.52,
      look: 0.41,
      slide: portrait ? 0.57 : 0.46,
    }
  }

  if (replay >= 2426 && replay < 2436) {
    const { pivot, width } = gear.find((tyre) => tyre.rear && tyre.side < 0)!
    pivot.localToWorld(at.set(-0.587, 0, -0.318))
    pivot.localToWorld(left.set(-width * 0.631, 0.018 * motion, -0.038))
    pivot.localToWorld(right.set(-width * 0.56, 0.111, 0.168))
    workOnMower(parts, at, heading - halfPi - 0.59, 'ground', left, right, clock, () => bay.position.y)
    bay.workerShade.position.set(0.211, 0.003, 0.947)
    bay.workerShade.scale.set(0.327, 1, 0.617)
    return {
      shot: 'hub',
      angle: heading - 0.39,
      radius: portrait ? 4.37 : 2.88,
      elevation: 0.73,
      look: 0.55,
      slide: -0.426,
    }
  }

  bay.workerShade.position.set(open ? 0.48 : -0.48, 0.003, open ? -0.787 : 0.787)
  bay.workerShade.scale.set(0.367, 1, 0.387)
  root.localToWorld(at.set(-0.731, 0, -0.48))
  root.localToWorld(left.set(-0.139, open ? 0.865 : 0.957, -0.657))
  root.localToWorld(right.set(-0.092 + 0.018 * motion, (open ? 0.865 : 0.959) + 0.012 * motion, -0.333))
  workOnMower(parts, at, heading - halfPi, 'hood', left, right, clock, () => bay.position.y)
  return {
    shot: open ? 'engine' : 'hood',
    angle: heading + (open ? 1.29 : -3.41),
    radius: portrait ? 4.35 : open ? 2.41 : 3.07,
    elevation: open ? 2.14 : 1.36,
    look: open ? 0.97 : 0.81,
    slide: open ? 0.266 : 0.314,
  }
}
