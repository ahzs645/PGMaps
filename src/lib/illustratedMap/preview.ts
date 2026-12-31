/**
 * Batch identical-width hatch strokes for browser previews. Each subpath keeps
 * its exact coordinates and round caps. Canonical SVG exports retain one path
 * per stroke so illustration editors can select them individually.
 */
export function buildPreviewSvg(svg: string): string {
  return svg.replace(
    // The continuous field and page 8's patch field write their strokes the same way.
    /(<g data-generator="(?:contour-hatch-v3|patch-hatch-v\d+)"[^>]*>)([\s\S]*?)(<\/g>)/g,
    (whole, opening: string, body: string, closing: string) => {
      // A stroke opacity inherited from the group would change where strokes cross once they are
      // one path (they no longer darken each other); a style attribute could carry one. Leave those.
      if (/\s(?:stroke-opacity|style)=/.test(opening)) return whole
      const strokes = /<path d="([^"]*)" stroke-width="([^"]*)"\/>/g
      // Unknown per-stroke styles may affect compositing or ordering. Leave
      // those groups intact rather than changing their rendering semantics.
      if (body.replace(strokes, '').trim()) return whole
      const widths = new Map<string, string[]>()
      for (const match of body.matchAll(strokes)) {
        const paths = widths.get(match[2]) ?? []
        paths.push(match[1])
        widths.set(match[2], paths)
      }
      return (
        opening +
        [...widths].map(([width, paths]) => `<path d="${paths.join(' ')}" stroke-width="${width}"/>`).join('') +
        closing
      )
    },
  )
}
