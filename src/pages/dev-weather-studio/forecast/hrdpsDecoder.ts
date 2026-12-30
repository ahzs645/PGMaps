import type { Module } from '@cornerstonejs/codec-openjpeg/decodewasmjs'
import type { HrdpsField } from './hrdpsFetch'

const NX = 2540
const NY = 1290
const N = NX * NY

function check(condition: boolean, section: string) {
  if (!condition) throw new Error('Unsupported or incomplete ECCC HRDPS ' + section + '.')
}

// WMO GRIB2 signed integers store sign and magnitude separately.
const signed = (value: number) => (value >= 0x8000 ? 0x8000 - value : value)

/** Accept a single continental HRDPS GRIB2 field, not arbitrary JPEG2000 images.
 * Confirm the run, parameter, grid, scan and packing before allocating the decoder. */
export function decodeHrdps(
  bytes: ArrayBuffer,
  field: HrdpsField,
  codec: Module,
  issued: number,
  leadHours: number,
): Float32Array {
  const message = new DataView(bytes)
  const n = bytes.byteLength
  check(
    n >= 240 &&
      n <= 3 * 1024 * 1024 &&
      message.getUint32(0) === 0x47524942 &&
      message.getUint16(6) === 2 &&
      message.getUint32(8) === 0 &&
      message.getUint32(12) === n &&
      message.getUint32(n - 4) === 0x37373737,
    'message',
  )
  let pos = 16
  function section(id: number, len: number) {
    check(pos + len <= n - 4 && message.getUint32(pos) === len && message.getUint8(pos + 4) === id, 'section ' + id)
    const view = new DataView(bytes, pos, len)
    pos += len
    return view
  }
  const run = section(1, 21)
  const grid = section(3, 84)
  const product = section(4, 34)
  const packing = section(5, 23)
  const bitmap = section(6, 6)
  const raw = section(7, n - pos - 4)

  check(
    run.getUint16(5) === 54 &&
      Date.UTC(
        run.getUint16(12),
        run.getUint8(14) - 1,
        run.getUint8(15),
        run.getUint8(16),
        run.getUint8(17),
        run.getUint8(18),
      ) === issued,
    'run',
  )
  // Template 3.1, coordinates in microdegrees (signed magnitude). The projection
  // assumes this origin and pole, grid-relative wind and south-first rows.
  check(
    grid.getUint16(12) === 1 &&
      grid.getUint32(6) === N &&
      grid.getUint32(30) === NX &&
      grid.getUint32(34) === NY &&
      grid.getUint32(38) === 0 &&
      grid.getUint32(46) === 0x80bbb8a5 &&
      grid.getUint32(50) === 345178780 &&
      grid.getUint8(54) === 0x38 &&
      grid.getUint32(63) === 22500 &&
      grid.getUint32(67) === 22500 &&
      grid.getUint8(71) === 0x40 &&
      grid.getUint32(72) === 0x8226aac8 &&
      grid.getUint32(76) === 245305142 &&
      grid.getUint32(80) === 0,
    'grid',
  )

  // Template 4.0, instantaneous U/V 10 m above ground or mean sea-level pressure.
  const [category, parameter, level] = field === 'PRMSL' ? [3, 1, 101] : [2, field === 'UGRD' ? 2 : 3, 103]
  check(
    product.getUint16(7) === 0 &&
      product.getUint8(9) === category &&
      product.getUint8(10) === parameter &&
      product.getUint8(22) === level &&
      (level === 101 || (product.getUint8(23) === 0 && product.getUint32(24) === 10)),
    'field',
  )
  const unit = product.getUint8(17)
  check((unit === 0 || unit === 1) && product.getUint32(18) === leadHours * (unit === 0 ? 60 : 1), 'forecast time')

  // Template 5.40, reversible unsigned JPEG2000, no missing-value bitmap.
  const precision = packing.getUint8(19)
  check(
    bitmap.getUint8(5) === 255 &&
      packing.getUint16(9) === 40 &&
      packing.getUint32(5) === N &&
      packing.getUint8(21) === 0 &&
      precision > 8 &&
      precision <= 16,
    'packing',
  )
  const reference = packing.getFloat32(11)
  const binary = 2 ** signed(packing.getUint16(15))
  const decimal = 10 ** -signed(packing.getUint16(17))
  check([reference, binary, decimal].every(Number.isFinite) && binary > 0 && decimal > 0, 'scaling')

  const image = new Uint8Array(bytes, raw.byteOffset + 5, raw.byteLength - 5)
  const siz = new DataView(bytes, image.byteOffset, image.byteLength)
  check(
    siz.getUint32(0) === 0xff4fff51 && siz.getUint16(4) === 41 && siz.getUint16(siz.byteLength - 2) === 0xffd9,
    'codestream',
  )
  check(
    siz.getUint32(8) === NX &&
      siz.getUint32(12) === NY &&
      siz.getUint32(16) === 0 &&
      siz.getUint32(20) === 0 &&
      siz.getUint32(24) === NX &&
      siz.getUint32(28) === NY &&
      siz.getUint32(32) === 0 &&
      siz.getUint32(36) === 0,
    'tile',
  )
  check(siz.getUint16(40) === 1 && siz.getUint8(42) === precision - 1 && siz.getUint16(43) === 0x0101, 'components')
  const decoder = new codec.J2KDecoder()
  try {
    decoder.getEncodedBuffer(image.byteLength).set(image)
    decoder.decode()
    const info = decoder.getFrameInfo()
    const out = decoder.getDecodedBuffer()
    check(
      info.width === NX &&
        info.height === NY &&
        info.componentCount === 1 &&
        !info.isSigned &&
        info.bitsPerSample === precision &&
        out.byteLength === N * 2 &&
        decoder.getIsReversible(),
      'decoded frame',
    )
    const pixels = new Uint16Array(out.buffer, out.byteOffset, N)
    const values = new Float32Array(N)
    for (let i = 0; i < N; i++) values[i] = (reference + pixels[i] * binary) * decimal
    return values
  } finally {
    decoder.delete()
  }
}
