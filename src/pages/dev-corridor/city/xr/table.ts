import { MathUtils, Matrix4, Quaternion, Vector3, type Vector3Like, type QuaternionLike } from 'three'
import type { XY } from '../sceneData'

type Tracked = { position: Vector3Like; orientation: QuaternionLike }
type Hand = { gamepad?: { axes: readonly number[] } }

function stick(value: number | undefined) {
  if (!value || !Number.isFinite(value)) return 0
  const amount = MathUtils.clamp((Math.abs(value) - 0.18) / 0.82, 0, 1)
  return Math.sign(value) * amount * amount
}

/** A 1.35 m model, placed once in the viewer's local room. Subsequent head motion belongs
 * to the two eye cameras. Only the sticks, grip or a reference-space reset move the model. */
export function tabletop(at: XY, ground: (point: XY) => number, side: number, bearing: number) {
  const pivot = new Vector3(at[0], ground(at), at[1])
  const anchor = new Vector3()
  const forward = new Vector3(),
    rotation = new Quaternion(),
    size = new Vector3()
  const ray = new Vector3(),
    direction = new Vector3(),
    offset = new Vector3()
  const matrix = new Matrix4(),
    inverse = new Matrix4()
  const startBearing = MathUtils.degToRad(bearing)
  let metres = 1.35,
    yaw = 0,
    previous: number | null = null,
    placed = false

  function update(now: number, viewer: Tracked, inputs: Iterable<Hand>) {
    const fresh = !placed
    if (fresh) {
      const { x, y, z, w } = viewer.orientation
      forward.set(0, 0, -1).applyQuaternion(rotation.set(x, y, z, w))
      forward.y = 0
      if (forward.lengthSq() < 0.001) forward.set(0, 0, -1)
      forward.normalize()
      anchor.copy(viewer.position).addScaledVector(forward, 1.04)
      anchor.y -= 0.58
      yaw = Math.atan2(-forward.x, -forward.z) + startBearing
      placed = true
    }
    const seconds = previous === null ? 0 : MathUtils.clamp((now - previous) / 1000, 0, 0.05)
    previous = now
    let spin = 0,
      zoom = 0
    for (const { gamepad } of inputs) {
      if (!gamepad) continue
      const { axes } = gamepad
      const i = axes.length >= 4 ? 2 : 0
      const x = stick(axes[i]),
        y = stick(axes[i + 1])
      if (Math.abs(x) > Math.abs(spin)) spin = x
      if (Math.abs(y) > Math.abs(zoom)) zoom = y
    }
    yaw -= spin * seconds * 1.3
    metres = MathUtils.clamp(metres * Math.exp(-zoom * seconds * 1.2), 0.55, 5.4)
    // Translate the pivot after applying yaw and uniform scale so it stays fixed in the room.
    matrix.makeRotationY(yaw).scale(size.setScalar(metres / side))
    matrix.setPosition(offset.copy(pivot).applyMatrix4(matrix).negate().add(anchor))
    inverse.copy(matrix).invert()
    return fresh
  }

  /** Aim through the inverse table transform, refining against the city's terrain. */
  function aim(pose: Tracked): XY | null {
    const { x, y, z, w } = pose.orientation
    ray.copy(pose.position).applyMatrix4(inverse)
    direction
      .set(0, 0, -1)
      .applyQuaternion(rotation.set(x, y, z, w))
      .transformDirection(inverse)
    if (direction.y > -0.05) return null
    let elevation = pivot.y
    const point: XY = [0, 0]
    for (let i = 0; i < 5; i++) {
      const along = (elevation - ray.y) / direction.y
      if (along <= 0) return null
      point[0] = ray.x + along * direction.x
      point[1] = ray.z + along * direction.z
      const height = ground(point)
      if (Math.abs(height - elevation) < 0.5) {
        return Math.max(Math.abs(point[0]), Math.abs(point[1])) <= side / 2 ? point : null
      }
      elevation = height
    }
    return null
  }
  return {
    anchor,
    forward,
    matrix,
    aim,
    update,
    distance: (viewer: Tracked) => Math.max(1, (ray.copy(viewer.position).distanceTo(anchor) * side) / metres),
    pause() {
      previous = null
    },
    reset() {
      placed = false
      previous = null
      metres = 1.35
    },
  }
}
