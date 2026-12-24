/** Group names that say no more than the word legend does. */
const PLAIN = /^(map |active )?layers$/i

/**
 * A legend's title, and whether its groups carry headings of their own. Headings tell groups apart, so a
 * lone group has none: "Legend" over "Layers" is two titles for one list. Its name becomes the legend's
 * title where that says more ("Well orientation").
 */
export function legendHeading(title: string, groups: readonly string[]): { title: string; grouped: boolean } {
  if (groups.length !== 1) return { title, grouped: true }
  return { title: !groups[0] || PLAIN.test(groups[0]) ? title : groups[0], grouped: false }
}
