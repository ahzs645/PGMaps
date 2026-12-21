// Called in the offline importer after the survey has solved its network.
// Save the final weight at each rendered vertex. Reconstructing it from the
// original river length would lose the tributary inflows and taper at forks.
export function prepareRivers(survey) {
  const channels = new Map()
  for (const [item, water] of survey.riverNet()) {
    const { pts, we, bulge } = survey.lineGeo(item)
    if (pts.length < 2 || we?.length !== pts.length) throw Error('Missing channel profile for ' + item.f.id)
    channels.set(item.f.id, {
      profile: Array.from(we, (w) => Math.round(w * 10000)),
      drowned: water.drowned || undefined,
      forkStart: water.preds.length > 1 || undefined,
      forkEnd: water.succs.length > 1 || undefined,
      lakes: water.lakes.length ? water.lakes.map((lake) => lake.f.id) : undefined,
      bulge: bulge && Array.from(bulge, (w) => Math.round(w * 10000)),
      islands: water.eyots.length
        ? water.eyots.map(({ fr, side, wid, len }) => ({ fraction: fr, side, width: wid, length: len }))
        : undefined,
    })
  }
  return channels
}
