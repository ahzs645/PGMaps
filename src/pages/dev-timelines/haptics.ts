/**
 * A tick you feel at each step of a drag.
 *
 * Android has a call for it. Safari on an iPhone has none: the one tick a page can cause is a native switch
 * being flipped. Flipping it from a script stopped working in iOS 26.5, but a finger that slides across the
 * switch's middle still ticks, once a crossing (WebKit's `CheckboxSwitch.cpp`, "pointer tracking"). So an
 * unseen switch lies over the scrubber, and each step moves it so that the finger's next move crosses the
 * middle. The idea is from github.com/ilyassesalama/vibration (MIT).
 */

/** How this device ticks: its motor, or an iPhone's switch. Null when it has neither. */
export function hapticWay(): 'motor' | 'switch' | null {
  if (!window.matchMedia('(hover: none) and (pointer: coarse)').matches) return null
  if ('vibrate' in navigator) return 'motor'
  return 'switch' in HTMLInputElement.prototype ? 'switch' : null
}

export interface Haptics {
  tick: (strong: boolean) => void
  stop: () => void
}

export function startHaptics(over: HTMLElement): Haptics | null {
  const way = hapticWay()
  if (way === 'switch') return new DragSwitch(over)
  return way && { tick: (strong) => void navigator.vibrate(strong ? 16 : 8), stop: () => void navigator.vibrate(0) }
}

/** Wide enough that no drag reaches its ends, px. */
const WIDTH = 4000
/** WebKit follows a finger over a switch only once it has been down for 200 ms. */
const FOLLOWED_MS = 250

class DragSwitch implements Haptics {
  private readonly input = document.createElement('input')
  private readonly events = new AbortController()
  private finger: number | null = null
  private since = 0
  private x = 0
  /** Which side of the middle the finger is kept on: 0 left, 1 right. */
  private side = 0
  private owed = false
  private back = 0

  constructor(private readonly over: HTMLElement) {
    const { input } = this
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.setAttribute('aria-hidden', 'true')
    input.tabIndex = -1
    input.style.cssText =
      `appearance:none;-webkit-appearance:none;position:absolute;top:0;left:0;width:${WIDTH}px;height:100%;margin:0;padding:0;` +
      'border:0;opacity:0;touch-action:none;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none'
    over.append(input)
    const listen = (type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel', run: (event: TouchEvent) => void) =>
      input.addEventListener(type, run, { passive: true, signal: this.events.signal })
    listen('touchstart', (event) => {
      if (event.targetTouches.length > 1) return
      const [touch] = event.changedTouches
      this.finger = touch.identifier
      this.since = event.timeStamp
      this.x = touch.clientX
      this.side = +input.checked
      this.owed = false
      this.place()
    })
    listen('touchmove', (event) => {
      const touch = [...event.changedTouches].find(({ identifier }) => identifier === this.finger)
      if (!touch) return
      this.x = touch.clientX
      if (this.owed && event.timeStamp - this.since > FOLLOWED_MS) {
        this.owed = false
        this.side = 1 - this.side
      }
      // Safari looks where the switch is once these listeners are done.
      this.place()
    })
    const lift = (event: TouchEvent) => {
      if ([...event.touches].some(({ identifier }) => identifier === this.finger)) return
      this.finger = null
      if (event.timeStamp - this.since < FOLLOWED_MS) return
      // Hidden, the switch is let go without a last flip. A short tap is left to flip it, and so ticks.
      input.style.display = 'none'
      this.back = window.setTimeout(() => (input.style.display = ''), 50)
    }
    listen('touchend', lift)
    listen('touchcancel', lift)
  }

  tick() {
    // The first steps of a drag come before Safari follows the finger; they are not saved up.
    if (this.finger !== null && performance.now() - this.since > FOLLOWED_MS) this.owed = true
  }
  stop() {
    window.clearTimeout(this.back)
    this.events.abort()
    this.input.remove()
  }

  /** Under the finger, a quarter or three quarters of the way along. */
  private place() {
    const at = this.x - this.over.getBoundingClientRect().left
    this.input.style.left = `${at - WIDTH * (this.side ? 0.75 : 0.25)}px`
  }
}
