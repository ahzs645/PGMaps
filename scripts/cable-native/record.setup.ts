// Records every request the cable-layout TypeScript tests send the WebAssembly engine, for the
// native parity check (`parity.ts`). Loaded only by `vitest.record.config.mts`; it wraps
// `CableLayoutEngine`'s three entry points and leaves their results untouched.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { afterAll, expect } from 'vitest'
import {
  CableLayoutEngine,
  encodeCoverInput,
  encodeLayoutInput,
} from '../../src/pages/dev-forestry-roads/cableLayout/cableLayout'

const dir = process.env.CABLE_PARITY_RECORD
const lines: string[] = []
const keep = (op: number, data: Float64Array, source: string) =>
  lines.push(
    JSON.stringify({ op, source, data: Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64') }),
  )

if (dir) {
  const proto = CableLayoutEngine.prototype
  const { begin, analyzeRaw, coverRaw } = proto
  const source = () => expect.getState().testPath ?? 'unknown'
  proto.begin = function (input) {
    keep(1, encodeLayoutInput(input), source())
    return begin.call(this, input)
  }
  proto.analyzeRaw = function (input, layout) {
    keep(2, encodeLayoutInput(input, layout), source())
    return analyzeRaw.call(this, input, layout)
  }
  proto.coverRaw = function (input) {
    keep(3, encodeCoverInput(input), source())
    return coverRaw.call(this, input)
  }
  afterAll(() => {
    if (lines.length) appendFileSync(join(dir, `requests-${process.pid}.jsonl`), lines.join('\n') + '\n')
    lines.length = 0
  })
}
