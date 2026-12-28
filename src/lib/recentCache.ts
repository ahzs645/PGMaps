/**
 * A cache that keeps only the entries used most recently. For values worth keeping while they are
 * in use but too large to keep for every key ever asked (the illustrated map's land, filtered once
 * for each island and lake size a slider passes through, is megabytes a key). The entry just read
 * or written is never the one let go, so a caller that hands the same object to a map layer keeps
 * handing the same object while its choice stands.
 *
 * No DOM and no network.
 */
export class RecentCache<K, V> {
  readonly #entries = new Map<K, V>()

  constructor(readonly limit: number) {
    if (!(limit >= 1)) throw Error('A recent cache keeps at least one entry.')
  }

  get size() {
    return this.#entries.size
  }

  get(key: K): V | undefined {
    if (!this.#entries.has(key)) return undefined
    const value = this.#entries.get(key)!
    // Map keeps insertion order: moving the entry to the end marks it used last.
    this.#entries.delete(key)
    this.#entries.set(key, value)
    return value
  }

  set(key: K, value: V): this {
    this.#entries.delete(key)
    this.#entries.set(key, value)
    while (this.#entries.size > this.limit) this.#entries.delete(this.#entries.keys().next().value!)
    return this
  }
}
