/** Serialise disk writes. Never base the next edit on one that failed to reach disk. */
export function commitQueue<T>(initial: T, write: (next: T) => Promise<void>, publish: (next: T) => void) {
  let current = initial
  let tail = Promise.resolve()
  return {
    update(edit: (value: T) => T) {
      const saved = tail.then(async () => {
        const next = edit(current)
        await write(next)
        current = next
        publish(next)
      })
      tail = saved.catch(() => {})
      return saved
    },
    flush: () => tail,
  }
}
