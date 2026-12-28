// Look for excursions outside both endpoint colours. A lasting swap between
// two different crowns is expected. A frame of bare sky between them is not.
export function transitionScore(a, frame, b, rect, tolerance = 32) {
  if (![frame, b].every((p) => p.width === a.width && p.height === a.height && p.channels >= 3) || a.channels < 3)
    throw new Error('Transition frames need matching RGB dimensions')
  const { width, height } = a
  const left = Math.max(0, Math.floor(rect.x * width)),
    right = Math.min(width, Math.ceil((rect.x + rect.width) * width))
  const top = Math.max(0, Math.floor(rect.y * height)),
    bottom = Math.min(height, Math.ceil((rect.y + rect.height) * height))
  if (!(right > left && bottom > top)) throw new Error('Road view is outside the captured area')
  let count = 0,
    flash = 0,
    change = 0,
    peak = 0
  const cells = Array.from({ length: 16 }, () => ({ pixels: 0, flash: 0 }))
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const cell =
        cells[Math.floor((4 * (y - top)) / (bottom - top)) * 4 + Math.floor((4 * (x - left)) / (right - left))]
      const pixel = y * width + x
      let excursion = 0,
        diff = 0
      for (let k = 0; k < 3; k++) {
        const u = a.data[pixel * a.channels + k],
          v = b.data[pixel * b.channels + k],
          f = frame.data[pixel * frame.channels + k]
        excursion += Math.max(0, Math.min(u, v) - f, f - Math.max(u, v))
        diff += Math.abs(u - v)
      }
      cell.pixels++
      count++
      if (excursion > 3 * tolerance) {
        flash++
        cell.flash++
      }
      peak = Math.max(peak, excursion / 3)
      change += diff / 3
    }
  const shares = cells.map((c) => (c.pixels ? c.flash / c.pixels : 0))
  return {
    flashShare: flash / count,
    peak,
    endpointMae: change / count,
    worstCell: shares.indexOf(Math.max(...shares)),
    cellShare: Math.max(...shares),
  }
}

export function caughtUp(probe, generation, prior) {
  const same = (item) => item.generation === generation
  const sent = probe.sent.filter(same)
  const applied = probe.applied.filter(same)
  return (
    probe.scenes.at(-1)?.region?.generation === generation &&
    probe.now - applied.at(-1)?.time >= 500 &&
    applied.length > prior &&
    sent.length === applied.length &&
    !probe.pending &&
    !probe.errors.length
  )
}

// A worker can acknowledge the light while the canvas still shows an old frame.
// Compare display luma across the whole canvas because exposure affects the whole image.
export function checkExposureFrames({ settled, lab, adjusted, restored }, stops) {
  const mean = ({ width, height, channels, data }) => {
    if (width !== settled.width || height !== settled.height || channels < 3)
      throw new Error('Exposure frames need matching RGB dimensions')
    let sum = 0
    for (let i = 0; i < data.length; i += channels)
      sum += data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
    return sum / (width * height)
  }
  const baseline = mean(settled)
  const preset = mean(lab)
  const manual = mean(adjusted)
  const reset = mean(restored)
  // Allow small changes from moving foliage. The preset must be distinguishable from that drift.
  const signal = (preset - baseline) * Math.sign(stops)
  if (!(signal > Math.abs(reset - baseline))) throw new Error('Tree Lab exposure did not change and reset as expected')
  if (!(manual > Math.max(baseline, preset, reset))) throw new Error('Manual +1 stop did not brighten the view')
  return { baseline, preset, manual, reset }
}

// A stats message describes the frame being submitted. Its completion count
// belongs to earlier work. Drain that work and sample the new pose through
// the same three completions used for exposure comparisons.
export function poseRendered(probe, since) {
  const after = Math.max(since, probe.poseAt ?? 0)
  const samples = probe.stats.filter((s) => s.time >= after && Number.isFinite(s.queue?.completed))
  if (samples.length < 2) return false
  return samples.at(-1).queue.completed - samples[0].queue.completed >= 3
}
