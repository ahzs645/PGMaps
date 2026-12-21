// This one pure function is shared by the compiler, the offline viewer and tests.
// No imports or outer scope. The compiler embeds its source in a classic script.
export function readPredictions(bytes, expectedRows, expectedDigest) {
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true)
  const { version, n, classes, sha256, models } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, size + 4)))
  if (version !== 1 || n !== expectedRows || bytes.length !== 4 + size + 4 * n || sha256 !== expectedDigest)
    throw Error('Mismatched prediction grid')
  if (
    !Array.isArray(classes) ||
    !classes.length ||
    classes.length > 255 ||
    classes.some(
      (c) =>
        typeof c.name !== 'string' ||
        typeof c.latin !== 'string' ||
        !(c.conifer === null || typeof c.conifer === 'boolean'),
    )
  )
    throw Error('Invalid prediction classes')
  const [label, score, conifer, flags] = [0, 1, 2, 3].map((k) =>
    bytes.subarray(4 + size + n * k, 4 + size + n * (k + 1)),
  )
  for (let i = 0; i < n; i++)
    if (label[i] >= classes.length || score[i] > 100 || conifer[i] > 100 || flags[i] > 63)
      throw Error('Invalid prediction row ' + i)
  const group = (i) => (conifer[i] >= 70 ? 0 : conifer[i] <= 30 ? 1 : 2)
  const confidence = (i) => Math.min(4, Math.floor(score[i] / 20))
  const groupNames = ['Conifer', 'Broadleaf', 'Group uncertain']
  const confidenceNames = ['Below 20', '20–39', '40–59', '60–79', '80–100']
  const reason = [
    'Held-out City record',
    'No seasonal pixel',
    'Over 1 km from training sites',
    'Unusual canopy shape',
    'Linear model disagrees',
    'Extreme height',
  ]
  function notes(i) {
    const list = reason.filter((_, j) => flags[i] & (1 << j))
    const cls = classes[label[i]]
    if (cls.conifer !== null && group(i) !== 2 && cls.conifer !== (group(i) === 0)) list.push('Tree group disagrees')
    if (score[i] < 40) list.push('Weak species score')
    return list.join(' · ')
  }
  function shortlist(i) {
    const cls = classes[label[i]]
    return (
      score[i] >= 60 &&
      !(flags[i] & 62) &&
      cls.conifer !== null &&
      cls.latin !== 'Malus spp' &&
      group(i) === (cls.conifer ? 0 : 1)
    )
  }
  return {
    label,
    score,
    conifer,
    flags,
    classes,
    models,
    group,
    confidence,
    groupNames,
    confidenceNames,
    notes,
    shortlist,
  }
}
