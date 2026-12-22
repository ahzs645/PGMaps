import type { TimelineSpec } from './catalogue'
import { clamp, mix, smooth, type Kit } from './kit'
import type { Variant } from './variants/base'

/** Sideways wheel travel that makes one step, px. */
const WHEEL_STEP = 24
const KEYS: Record<string, (variant: Variant, shift: boolean) => void> = {
  ArrowLeft: (v, shift) => (shift && v.grow ? v.grow(-1) : v.step(-1)),
  ArrowRight: (v, shift) => (shift && v.grow ? v.grow(1) : v.step(1)),
  ArrowUp: (v) => (v.rise ? v.rise(1) : v.step(1)),
  ArrowDown: (v) => (v.rise ? v.rise(-1) : v.step(-1)),
  PageUp: (v) => v.jump(1),
  PageDown: (v) => v.jump(-1),
  Home: (v) => v.end(-1),
  End: (v) => v.end(1),
}

/** What works a scrubber: a person's pointer, wheel and keys, or the demo's drawn pointer. No React. */
export class Hand {
  /** The demo's time, ms; null while a person has it. */
  private demo: number | null = null
  private demoPressed = false
  private wheeled = 0
  private lastX = 0

  constructor(
    private readonly kit: Kit,
    private readonly spec: TimelineSpec,
    private readonly variant: Variant,
  ) {
    kit.resetRoll()
    Object.assign(kit.pointer, { over: false, down: false, v: 0 })
  }

  press(x: number, y: number, touch: boolean) {
    this.stopDemo()
    this.down(x, y, touch)
  }
  move(x: number, y: number, touch: boolean) {
    this.stopDemo()
    if (!this.kit.pointer.down) this.kit.pointer.over = !touch
    this.to(x, y)
  }
  lift(x: number, y: number, touch: boolean) {
    this.release()
    this.kit.pointer.over = !touch && x >= 0 && y >= 0 && x <= this.kit.width && y <= this.kit.height
  }
  leave() {
    if (!this.kit.pointer.down) this.kit.pointer.over = false
  }
  /** True when the key was the scrubber's. */
  key(key: string, shift: boolean) {
    const { variant } = this
    const move = KEYS[key]
    if (move) move(variant, shift)
    else if (key === ' ' && variant.toggle) variant.toggle()
    else if (!variant.letter?.(key.toLowerCase())) return false
    this.stopDemo()
    return true
  }
  wheel(by: number) {
    this.stopDemo()
    this.wheeled += by
    while (Math.abs(this.wheeled) >= WHEEL_STEP) {
      this.variant.step(Math.sign(this.wheeled))
      this.wheeled -= Math.sign(this.wheeled) * WHEEL_STEP
    }
  }

  playDemo() {
    this.stopDemo()
    this.demo = 0
  }
  stopDemo() {
    if (this.demo === null) return
    this.demo = null
    this.demoPressed = false
    this.release()
    this.kit.pointer.over = false
  }
  /** Before each frame. Gives where the demo's pointer is, or null when there is none. */
  tick(dt: number) {
    const drawn = this.demo === null ? null : this.playOn(dt)
    const { pointer } = this.kit
    pointer.v += ((pointer.x - this.lastX) / dt - pointer.v) * (1 - Math.exp(-dt / 45))
    this.lastX = pointer.x
    return drawn
  }

  private playOn(dt: number) {
    const { kit, spec, variant } = this
    this.demo! += dt
    const time = this.demo!
    const at = spec.demo.findIndex((_, i) => i < spec.demo.length - 1 && time < spec.demo[i + 1][0])
    if (at < 0) {
      this.stopDemo()
      return null
    }
    const [from, to] = [spec.demo[at], spec.demo[at + 1]]
    const u = (time - from[0]) / (to[0] - from[0])
    const eased = from[3] && to[3] ? u * 0.6 + smooth(u) * 0.4 : smooth(u)
    const x = mix(from[1], to[1], eased) * kit.width
    const along = mix(from[2], to[2], eased)
    const y = spec.vertical ? along * kit.height : clamp(variant.demoY + along, 4, kit.height - 4)
    const pressed = !!from[3]
    if (pressed && !this.demoPressed) this.down(x, y, false)
    else if (!pressed && this.demoPressed) this.release()
    else {
      kit.pointer.over = true
      this.to(x, y)
    }
    this.demoPressed = pressed
    return { x, y, pressed }
  }

  private down(x: number, y: number, touch: boolean) {
    this.lastX = x
    Object.assign(this.kit.pointer, { x, y, x0: x, y0: y, v: 0, down: true, over: true, touch, moved: false })
    this.variant.down()
  }
  private to(x: number, y: number) {
    const { pointer } = this.kit
    const dx = x - pointer.x
    pointer.x = x
    pointer.y = y
    if (!pointer.down) return
    if (Math.hypot(x - pointer.x0, y - pointer.y0) > 3) pointer.moved = true
    this.variant.drag(dx)
  }
  private release() {
    const { pointer } = this.kit
    if (!pointer.down) return
    this.variant.up()
    pointer.down = false
    if (pointer.touch) pointer.over = false
  }
}
