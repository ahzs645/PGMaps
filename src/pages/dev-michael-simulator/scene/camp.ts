import * as T from 'three'
import type { StopId } from '../core/trip'
import { clamp, mix } from '../core/route'
import { group } from './shapes'
import { kitchen } from './camp/kitchen'
import { headlamp, supplies } from './camp/supplies'
import { guyLines, shelter } from './camp/shelter'

// The solo rider pitches in the wind before dinner. The last chili waits
// until daylight on the pass. These film cues never gate the player's steps.
const mealTimes: Partial<Record<StopId, number>> = {
  spam: 383,
  frozen: 636,
  rice: 1416,
  epoxy: 1732,
  chili: 2021,
  glow: 2192,
}

function replayPegs(id: StopId, replay: number) {
  if (id === 'canyon') return clamp(Math.ceil(260 - replay), 0, 4)
  if (id === 'basin') return clamp(Math.ceil((999.6 - replay) * 2.5), 0, 4)
  return id === 'epoxy' ? clamp(Math.floor(replay - 1728), 0, 4) : 4
}

export function campSetup(root: T.Group, mower?: T.Group) {
  const camp = group(root, 'Camp')
  const cloth = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide })
  const mat = new T.MeshStandardMaterial({ vertexColors: true })
  const green = shelter(camp, cloth, true).tent
  // Leave enough room for the back-left peg beside Ed's vestibule.
  green.position.set(-3.76, 0, -1.68)
  green.rotation.y = 0.63
  green.scale.setScalar(0.9)
  const { tent: orange, body, fly, bed, ice } = shelter(camp, cloth, false)
  orange.position.set(-0.588, 0, -0.685)
  orange.rotation.y = 0.43
  orange.updateMatrix()
  const pegs = guyLines(orange, mat)
  const glow = new T.MeshBasicMaterial({ vertexColors: true })
  const cooking = kitchen(camp, mat, glow, mower)
  const lamp = headlamp(camp, mat, glow, mower)
  const provisions = supplies(camp, mat)
  const corner = new T.Vector3(1, 0.019, 1.065)
  // Centre of the two peg grips in kneelAtCamp, in the tent's local frame.
  const grip = new T.Vector3(1.294, 0.182, 0.6).applyMatrix4(orange.matrix.clone().invert())
  const pivot = new T.Vector3()
  function update(
    id: StopId,
    count: number,
    order: number[],
    lit: boolean,
    time: number,
    replay: number | undefined,
    mealReady: boolean,
  ) {
    const pitched = count === 4
    const slack = 1 - count / 4
    const gust = 0.75 + 0.54 * Math.sin(time * 5.4) + 0.21 * Math.sin(time * 9.2)
    const windy = id === 'epoxy'
    const loose = windy && count === 0
    // The uncovered inner catches a gust at 28m48s. Let the wind lift it
    // around the near pole in Michael's hands, then settle before peg one.
    const settling = replay === undefined ? 0 : T.MathUtils.smoothstep(replay, 1728, 1729)
    const rise =
      replay === undefined ? 0.76 + gust * 0.15 : T.MathUtils.smoothstep(replay, 1722, 1727.6) * (1 - settling)
    const lift = loose ? rise : 0
    const lean = (loose ? 1 - settling * 0.25 : slack) * gust * (windy ? 0.157 : 0.085)
    body.scale.y = loose ? mix(0.27, 0.76, rise + settling) : 1 - slack * (windy ? 0.32 : 0.6)
    body.position.set(0, corner.y * (1 - body.scale.y), 0)
    body.rotation.set(0.24 * lift, 0.63 * lift, -0.6 * lift, 'YXZ')
    body.updateMatrix()
    body.matrix.elements[4] += order[0] === 0 || order[0] === 3 ? lean : -lean
    body.matrix.elements[6] += order[0] < 2 ? lean : -lean
    if (loose) {
      pivot.copy(corner).applyMatrix4(body.matrix)
      body.position
        .sub(pivot)
        .addScaledVector(grip, 1 - settling)
        .addScaledVector(corner, settling)
      body.matrix.setPosition(body.position)
    }
    fly.visible = pitched
    if (bed) {
      bed.mesh.visible = pitched
      bed.roll.visible = pitched && (id === 'chili' || id === 'glow')
    }
    if (ice) ice.visible = pitched && id === 'glow'
    pegs.forEach((place, i) => place(order.indexOf(i) < count, pitched ? undefined : body.matrix))
    const morning = id === 'playa' || (id === 'rice' && replay !== undefined && replay >= 1442)
    const fire = lit && (id !== 'frozen' || replay === undefined || replay >= 633)
    const ready =
      mealReady &&
      (replay === undefined ||
        (replay >= (mealTimes[id] ?? 0) && !((id === 'spam' && replay >= 396) || (id === 'frozen' && replay >= 650))))
    cooking.update(id, pitched, fire, time, morning, ready)
    lamp(id, replay === undefined || (id === 'rice' ? replay < 1442 : replay < 650))
    provisions(id, pitched, morning)
  }
  return { camp, orange, green, flames: cooking.flames, replayPegs, update }
}
