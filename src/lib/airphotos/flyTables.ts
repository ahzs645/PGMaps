/**
 * Measured tables from the fly R package (https://github.com/NewGraphEnvironment/fly, v0.24.3,
 * `inst/extdata/`), MIT, © 2026 New Graph Environment Ltd. (`NOTICE-FLY.md`). Copied as data, not
 * re-derived:
 *
 * - `CAMERA_FORMATS`: the digital cameras' pixel counts, keyed by the calibration file a frame's
 *   `CAMERA_CALIBRATION_URL` names (`camera_formats.csv`, rows of `key_type` `calib_file`). A digital
 *   frame is sized as pixels × ground sample distance; the catalogue's `SCALE` is never used for one.
 * - `WITHHELD_CALIBRATIONS`: calibrations fly could not corroborate (`camera_formats_excluded.csv`);
 *   a frame naming one is left unsized, never guessed.
 * - `ROLL_ROTATIONS`: the film rolls whose scans' orientation fly measured from adjacent-frame overlap
 *   (`film_rotations.csv`, method `overlap_r25_signtest`, measured 2 October 2026): the quarter turns
 *   from the flight heading to the top edge of the picture. Every other film roll's orientation is
 *   unknown; the reviewer turns the picture until it matches the map.
 *
 * DOM- and network-free.
 */

export type QuarterTurn = 0 | 90 | 180 | 270

export const CAMERA_FORMATS: Record<string, { camera: string; pxCross: number; pxAlong: number }> = {
  '121201_2011': { camera: 'DMC II', pxCross: 15552, pxAlong: 14144 },
  '20114172_2019': { camera: 'UltraCam Falcon M2', pxCross: 17310, pxAlong: 11310 },
  '20814295_2013': { camera: 'UltraCam Eagle', pxCross: 20010, pxAlong: 13080 },
  '20814295_2014': { camera: 'UltraCam Eagle', pxCross: 20010, pxAlong: 13080 },
  '20814295_2016': { camera: 'UltraCam Eagle', pxCross: 20010, pxAlong: 13080 },
  '20814295_2017': { camera: 'UltraCam Eagle', pxCross: 20010, pxAlong: 13080 },
  '20814295_2018': { camera: 'UltraCam Eagle M3', pxCross: 26460, pxAlong: 17004 },
  '20910461_2016': { camera: 'UltraCamXp', pxCross: 17310, pxAlong: 11310 },
  '40112365_2015': { camera: 'UltraCamXp', pxCross: 17310, pxAlong: 11310 },
  '50311261_2014': { camera: 'UltraCam Eagle', pxCross: 20010, pxAlong: 13080 },
  '70912643_2015': { camera: 'UltraCam X', pxCross: 14430, pxAlong: 9420 },
  dmc100039_2006: { camera: 'DMC', pxCross: 13824, pxAlong: 7680 },
  dmc327542_2017: { camera: 'DMC III', pxCross: 25728, pxAlong: 14592 },
  dmc327550_2018: { camera: 'DMC III', pxCross: 25728, pxAlong: 14592 },
}

export const WITHHELD_CALIBRATIONS: readonly string[] = [
  '10210206_2015',
  '11937933_2009',
  '12335326_2017',
  '72914123_2019',
]

/** fly's measured mapping for digital frames: image columns run along the flight, rows flight-right. */
export const DIGITAL_ROTATION: QuarterTurn = 270

// prettier-ignore
export const ROLL_ROTATIONS: Record<string, QuarterTurn> = {
  bc4218: 270, bc4234: 270, bc4261: 270, bc5270: 0, bc5282: 0, bc7012: 270, bc7049: 270, bc7581: 90,
  bc7616: 90, bc7680: 90, bc78100: 90, bc7896: 90, bc81028: 90, bc83045: 90, bc83062: 90, bc84032: 90,
  bc86015: 90, bc87085: 90, bc89006: 90, bc89067: 90, bcb01015: 90, bcb01018: 90, bcb01028: 90, bcb94005: 90,
  bcb94069: 90, bcb95065: 90, bcb96084: 90, bcb97002: 90, bcb99031: 90, bcc00116: 270, bcc02009: 90,
  bcc04036: 90, bcc05143: 90, bcc06099: 90, bcc06161: 90, bcc10004: 90, bcc159: 90, bcc16: 270, bcc171: 90,
  bcc177: 90, bcc217: 90, bcc23: 270, bcc24: 270, bcc248: 90, bcc270: 90, bcc278: 90, bcc528: 90, bcc644: 90,
  bcc72: 270, bcc738: 90, bcc861: 90, bcc87: 270, bcc91078: 90, bcc96011: 90, bcc96047: 90, bcc97155: 90,
  bcc98: 90,
}

/** The calibration key a frame's calibration link names: its file name without `.zip`. */
export function calibrationKey(url: string | null): string | null {
  if (!url) return null
  const name = url.split(/[/\\]/).pop() ?? ''
  const key = name.replace(/\.zip$/i, '')
  return key || null
}
