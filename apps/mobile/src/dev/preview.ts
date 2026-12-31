// HMR also runs before React mounts. Let the stock loader handle that case.
const listeners = new Set<() => void>()
let started = false
let show: ReturnType<typeof setTimeout> | undefined
let clear: ReturnType<typeof setTimeout> | undefined
function publish(active: boolean) {
  if (active === started) return
  started = active
  for (const listener of listeners) listener()
}
export const previewing = () => started
export function subscribePreview(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function beginPreview() {
  if (!listeners.size) return false
  clearTimeout(clear)
  if (!started && !show)
    show = setTimeout(() => {
      show = undefined
      publish(true)
    }, 220)
  clear = setTimeout(endPreview, 15000)
  return true
}
export function endPreview() {
  clearTimeout(show)
  clearTimeout(clear)
  show = undefined
  publish(false)
}
