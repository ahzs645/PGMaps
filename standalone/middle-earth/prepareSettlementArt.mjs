// Runs in the isolated importer. Record the engraved strokes in sheet
// coordinates, leaving their pixel widths and visibility to the renderer.
export function prepareSettlementArt(geography, terrain, { hill, hillSites, random }) {
  const records = new Map()
  const number = (v) => Math.round(10000 * v) / 10000
  class Pen {
    path = ''
    circles = []
    moveTo(x, y) {
      this.path += 'M' + [x, y].map(number).join(' ')
    }
    lineTo(x, y) {
      this.path += 'L' + [x, y].map(number).join(' ')
    }
    bezierCurveTo(...points) {
      this.path += 'C' + points.map(number).join(' ')
    }
    quadraticCurveTo(...points) {
      this.path += 'Q' + points.map(number).join(' ')
    }
    closePath() {
      this.path += 'Z'
    }
    arc(x, y, radius, from, to) {
      // Round hedge marks and the crown above the Hill are complete
      // circles. The windows finish in a semicircle above a short sill.
      if (to - from === 2 * Math.PI) this.circles.push([number(x), number(y), number(radius)])
      else if (from === Math.PI && to === 0)
        this.path += 'A' + [radius, radius, 0, 0, 1, x + radius, y].map(number).join(' ')
      else throw Error('Unexpected arc in settlement engraving')
    }
  }
  const Path = globalThis.Path2D
  try {
    globalThis.Path2D = Pen
    for (const item of geography.items) {
      const { id, type } = item.f
      if (type !== 'outline' || !/-(hedgerow|garden)-/.test(id)) continue
      const art = { kind: id.includes('-garden-') ? 'garden' : 'hedge', points: [] }
      const brush = {
        globalAlpha: 1,
        save() {},
        restore() {},
        stroke(pen) {
          art.path = pen.path
        },
        fill(pen) {
          art.points = pen.circles.map(([x, y]) => [x, y])
        },
      }
      geography.drawArea(brush, item, 1, 1, 96)
      if (!art.path) throw Error('Missing settlement linework for ' + id)
      records.set(id, { settlement: art })
    }
    // The close-up silhouette belongs to the clearing. It stays at its
    // surveyed size when the Bag End landmark above it stops growing.
    const clearings = geography.items.filter(({ f }) => f.kind === 'area' && f.type === 'clearing')
    for (const { x, y, w, z0, z1 } of hillSites) {
      const clearing = clearings[terrain.clearings.findIndex((area) => area.ix.inside(x, y))]
      if (!clearing) throw Error('Missing clearing for the Hill')
      const { ink, line, lw } = hill(x, y, w / 1.25, random('map-hill'))
      records.set(clearing.f.id, {
        settlement: { kind: 'hill', path: line.path, fill: ink.path, crowns: ink.circles, width: lw, z0, z1 },
      })
    }
  } finally {
    globalThis.Path2D = Path
  }
  return records
}
