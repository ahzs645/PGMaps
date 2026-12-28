// This is invoked inside the isolated, release-pinned import page. Keep
// positions and glyph metrics in the atlas, independent of browser code.
export function prepareLettering(survey) {
  const Survey = survey.constructor
  const round = (v) => Math.round(v * 10000) / 10000
  const center = (r) => [(r.box[0] + r.box[2]) / 2, (r.box[1] + r.box[3]) / 2]
  const records = new Map()
  for (const item of survey.items) {
    const f = item.f,
      run = item.runs?.[0]
    if (!run || f.kind === 'event' || f.type === 'journey') continue
    const display = item.runs
      .filter((r) => !r.gloss)
      .map((r) => r.chars.map((c) => c.c).join(''))
      .join('\n')
    const layout = { display, mark: item.settle?.mark.f.id }
    records.set(f.id, layout)
    if (item.dropped) continue
    if (item.alongSrc) {
      const src = item.alongSrc
      const path = Survey.alongPath(src, 1)
      const choices = [...survey.atChoice].flatMap(([n, places]) => (places.has(item) ? [[n, places.get(item)]] : []))
      if (choices.length) layout.choices = Object.fromEntries(choices)
      if (src.river) {
        survey.junctionArcs(src, path.pts, path.L)
        layout.junctions = src.jp ?? []
      }
      layout.smoothPath = src.smooth || undefined
      // Save the unfiltered centreline. Smoothing at import scale flattens bends at full zoom.
      layout.along = src.o.pts.map(([x, y]) => [round(x), round(y)])
      const metrics = survey.measurer.advances(run.spec, display, 1)
      layout.advances = metrics.ws.map(round)
      layout.centers = metrics.xs.map((x, i) => round(x + metrics.ws[i] / 2 - metrics.total / 2))
      if (item.gloss && [...survey.glossOn.values()].some((on) => on.has(item))) {
        const { spec, text, k } = item.gloss
        const alt = survey.measurer.advances(spec, text, k)
        layout.translation = {
          centers: alt.xs.map((x, i) => round(x + alt.ws[i] / 2 - alt.total / 2)),
          advances: alt.ws.map(round),
        }
      }
      continue
    }
    // Large regional lettering keeps its original individual centres even
    // after each letter reaches its screen cap.
    if (Survey.perGlyph(item) && f.kind === 'label' && run.chars.length > 1) {
      layout.extent = [round(run.box[2] - run.box[0]), round(run.box[3] - run.box[1])]
      const widths = survey.measurer.advances(run.spec, display, 1).ws
      layout.glyphs = run.chars.map(({ x, y, cos, sin }, i) => [
        round(x + (run.cap * (cos * widths[i] + sin)) / 2),
        round(y + (run.cap * (sin * widths[i] - cos)) / 2),
        round(Math.atan2(sin, cos)),
      ])
    }
    if (item.settle && ['bridge', 'ford'].includes(item.settle.mark.f.symbol)) continue
    if (item.settle) {
      const [x, y] = item.settle.mark.f.at
      layout.town = Array.from({ length: 55 }, (_, i) => {
        const z = 2 ** (i / 8),
          scale = survey.settleScale(item, z)
        const move = survey.settleMoves(item, z, scale)[0]
        const p = Survey.runMove(run, move, scale)
        return [(p.x - x) * z, (p.y - y) * z, run.cap * scale * z, item.settle.theta + Math.atan2(p.s, p.c)].map(round)
      })
    } else if (f.kind === 'place') {
      const offsets = {}
      for (const [n, order] of survey.decisions) {
        if (!order.has(item)) continue
        const z = 2 ** ((n + 0.5) / 4)
        const alt = survey.runsAt(item, z)[0]?.[0]
        if (!alt) continue
        offsets[n] = center(alt).map((p, i) => round((p - f.at[i]) / run.cap))
      }
      layout.offsets = offsets
    } else {
      const shifts = [...survey.baseShift].flatMap(([n, m]) => (m.has(item) ? [[n, m.get(item).map(round)]] : []))
      if (shifts.length) layout.shifts = Object.fromEntries(shifts)
      if (f.kind === 'area') layout.at = run.anchor
    }
  }
  return records
}
