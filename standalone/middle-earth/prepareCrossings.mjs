// Runs synchronously inside the offline catalog browser. Keep the survey's
// collision decisions and drawing measurements, never its image objects.
export function prepareCrossings(geography, landmarks) {
  const survey = geography.constructor
  const round = (x) => Math.round(x * 1000) / 1000
  geography.loadLandmarks()
  // The pinned SVG variants are already in the catalog. Mark all as
  // available together so placement cannot depend on SVG decode order.
  for (const lm of geography.lms) lm.img = true
  geography.lmShown.clear()
  geography.lmOff.clear()
  geography.lmSorted = undefined
  for (const item of landmarks) {
    const lm = geography.lms.find(({ l }) => l.id === item.id)
    const offsets = {}
    for (let step = -7; step <= 27; step++) {
      const z = 2 ** ((step + 0.5) / 4)
      const frame = geography.landmarkFrame(item.id, z)
      if (frame) offsets[step] = frame.off.map(round)
    }
    // When a landmark moves into a crowded town the survey can postpone
    // the entire drawing or offset it by a few screen pixels.
    const symbol = lm.place?.f.symbol
    const upright = ['city', 'town', 'village', 'hamlet', 'hall', 'fortress', 'tower', 'ruin', 'harbour'].includes(
      symbol,
    )
    const fade = lm.l.fade ?? 1.35
    const start = lm.zShow ?? geography.lmEntryZ(lm)
    item.at = lm.at
    item.place = lm.place?.f.id
    item.name = survey.landmarkName(lm)
    item.presentation = {
      offsets,
      upright,
      start: lm.l.zMin === undefined ? start * fade : Math.max(start, lm.l.zMin * fade),
      covers: geography.items.filter((i) => i.landmark === lm || i.under === lm).map((i) => i.f.id),
    }
  }

  const result = new Map()
  // Resolve the two ends of each caption's movement. The camera controls
  // the blend between the original engraved angle and an upright caption.
  const beside = Object.create(geography)
  const above = Object.create(geography)
  beside.settleT = () => 0
  above.settleT = () => 1
  for (const mark of geography.items) {
    const f = mark.f
    if (f.kind !== 'place') continue
    const broken = /bridge/i.test(f.name ?? '') && (f.symbol === 'ruin' || /broken/i.test(f.name))
    if (!broken && f.symbol !== 'bridge' && f.symbol !== 'ford') continue
    const river = geography.riverFor(mark)
    const anchor = (river && geography.roadCross(mark, river)) || f.at
    const location = river && geography.riverAt(river, ...anchor, 1)
    const name = geography.items.find((i) => i.settle?.mark === mark)
    const samples = []
    const positions = []
    for (let i = 0; i <= 106; i++) {
      const z = 2 ** (i / 16)
      const width = river ? geography.riverAt(river, ...anchor, z).w * z : 0
      const open = river ? survey.riverShape(river.f, z).open : 0
      samples.push([round(width), round(open)])
      if (!name) continue
      const position = (placement) => {
        const scale = placement.settleScale(name, z)
        const [target] = placement.settleMoves(name, z, scale)
        const { x, y } = survey.runMove(name.runs[0], target, scale)
        return [round((x - f.at[0]) * z), round((y - f.at[1]) * z), round(name.runs[0].cap * scale * z)]
      }
      positions.push([...position(beside), ...position(above)])
    }
    geography.detailFade(mark, 1)
    result.set(f.id, {
      at: location?.at ?? f.at,
      angle: location?.ang ?? 0,
      broken,
      unit: mark.u * (f.scale ?? 1),
      limit: survey.scale(mark, 96) * 96,
      samples,
      caption: name && {
        id: name.f.id,
        angle: name.settle.theta,
        awkward: name.settle.awk && mark.base,
        fade: Number.isFinite(mark.detailZ) ? mark.detailZ : undefined,
        positions,
      },
    })
  }
  return result
}
