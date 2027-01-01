import type { Dataset, File } from 'h5wasm'
import type { NativeClouds } from './satelliteGrid'

/** Shared by the worker and the archive generator. Each passes the Dataset
 * constructor from its own h5wasm entry (browser or Node). */
export function readClouds(file: File, DatasetClass: typeof Dataset): NativeClouds {
  function dataset(name: string) {
    const data = file.get(name)
    if (!(data instanceof DatasetClass)) throw new Error('Missing NOAA cloud dataset.')
    return data
  }
  function number(data: Dataset, name: string) {
    const value = Number(data.attrs[name]?.value ?? NaN)
    if (!Number.isFinite(value)) throw new Error('Invalid NOAA cloud metadata.')
    return value
  }
  const top = dataset('HT')
  const quality = dataset('DQF')
  const x = dataset('x'),
    y = dataset('y')
  const projection = dataset('goes_imager_projection')
  const [height, width] = top.shape ?? []
  const range = top.attrs.valid_range?.value
  if (
    !width ||
    !height ||
    width > 2048 ||
    height > 2048 ||
    quality.shape?.join(',') !== top.shape?.join(',') ||
    top.attrs.units?.value !== 'm' ||
    top.attrs.standard_name?.value !== 'geopotential_height_at_cloud_top' ||
    !(range instanceof Uint16Array) ||
    range.length !== 2 ||
    !String(quality.attrs.flag_meanings?.value).startsWith('good_quality_qf ') ||
    projection.attrs.sweep_angle_axis?.value !== 'x' ||
    x.attrs.units?.value !== 'rad' ||
    y.attrs.units?.value !== 'rad'
  )
    throw new Error('Unsupported NOAA cloud product.')
  const data = top.value,
    flags = quality.value
  if (
    !(data instanceof Uint16Array) ||
    !(flags instanceof Uint8Array) ||
    data.length !== width * height ||
    flags.length !== data.length
  )
    throw new Error('Incomplete NOAA cloud scan.')
  return {
    startTime: String(file.attrs.time_coverage_start?.value),
    endTime: String(file.attrs.time_coverage_end?.value),
    width,
    height,
    data,
    flags,
    fill: number(top, '_FillValue'),
    scale: number(top, 'scale_factor'),
    offset: number(top, 'add_offset'),
    validRange: [range[0], range[1]],
    xStart: number(x, 'add_offset'),
    xStep: number(x, 'scale_factor'),
    yStart: number(y, 'add_offset'),
    yStep: number(y, 'scale_factor'),
    origin: number(projection, 'longitude_of_projection_origin'),
    semiMajor: number(projection, 'semi_major_axis'),
    semiMinor: number(projection, 'semi_minor_axis'),
    perspectiveHeight: number(projection, 'perspective_point_height'),
  }
}
