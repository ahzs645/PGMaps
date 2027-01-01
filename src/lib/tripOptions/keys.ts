/** An id from a title that no one in `taken` has: `harbour-hotel`, then `harbour-hotel-2`. */
export function newKey(title: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  const base =
    title
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'item'
  let key = base
  for (let count = 2; used.has(key); count++) key = `${base}-${count}`
  return key
}
