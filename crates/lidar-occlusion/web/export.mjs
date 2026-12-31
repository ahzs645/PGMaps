// Emit bounded chunks to avoid allocating a second full string for large plots.
export function exportParts(plot, kind) {
  if (kind === 'voxels') {
    const { origin, shape, size, seconds, cells } = plot
    const classes = ['Unobserved', 'Occluded', 'Empty', 'Filled']
    const header = {
      origin,
      shape,
      voxel_m: size,
      fit_seconds: seconds,
      units: 'm',
      order: 'x + nx*(y + ny*z)',
      classes,
    }
    const parts = [JSON.stringify(header).slice(0, -1) + ',"cells":[']
    for (let i = 0; i < cells.length; i += 65536) parts.push((i ? ',' : '') + cells.subarray(i, i + 65536).join(','))
    parts.push(']}')
    return parts
  }
  const headers =
    kind === 'track'
      ? 'source,channel,gps_time,x_m,y_m,z_m,support,rms_m'
      : 'source,channel,gps_time,x_m,y_m,z_m,last_x_m,last_y_m,last_z_m,ground_or_water'
  const n = headers.split(',').length
  const rows = plot[kind]
  const parts = [headers + '\n']
  let batch = ''
  for (let i = 0; i < rows.length; i += n) {
    batch += rows.subarray(i, i + n).join(',') + '\n'
    if (batch.length > 262144) {
      parts.push(batch)
      batch = ''
    }
  }
  parts.push(batch)
  return parts
}
