/**
 * A link belongs to one set of maps. Send camera changes directly so a gesture
 * never needs a React render. Applying a camera may emit more move events.
 */
export function createCameraLink<T>() {
  const listeners = new Set<(camera: T) => void>()
  let last: T | undefined
  let applying = false

  return {
    connect(receive: (camera: T) => void) {
      listeners.add(receive)
      if (last !== undefined) receive(last)
      return {
        move(camera: T) {
          if (applying || !listeners.has(receive)) return
          last = camera
          applying = true
          try {
            for (const other of listeners) if (other !== receive) other(camera)
          } finally {
            applying = false
          }
        },
        disconnect() {
          listeners.delete(receive)
          if (!listeners.size) last = undefined
        },
      }
    },
  }
}
