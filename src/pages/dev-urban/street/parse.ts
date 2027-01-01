import { readLabel } from '../validation'
import {
  acceptsBlocks,
  bandMax,
  bandMin,
  blockEnd,
  blockTypes,
  maxBlocks,
  maxUtilities,
  maxZones,
  networks,
  streetMax,
  zones,
  type Block,
  type Frontage,
  type StreetProfile,
  type Utility,
  type Zone,
} from './profile'

function check(valid: unknown, what: string): asserts valid {
  if (!valid) throw new Error(`Invalid street ${what}.`)
}

function record(input: unknown, fields: string[]): Record<string, unknown> {
  check(input && typeof input === 'object' && !Array.isArray(input), 'record')
  check(
    Object.keys(input).length === fields.length &&
      fields.every((key) => Object.prototype.hasOwnProperty.call(input, key)),
    'fields',
  )
  return input as Record<string, unknown>
}

function list(input: unknown, max: number): unknown[] {
  check(Array.isArray(input) && input.length <= max, 'list')
  return Array.from(input)
}

function value(input: unknown, min: number, max: number, decimals = 2) {
  check(
    typeof input === 'number' && input >= min && input <= max && Number(input.toFixed(decimals)) === input,
    'measurement',
  )
  return input
}

function choice<T extends object>(input: unknown, choices: T) {
  check(typeof input === 'string' && Object.prototype.hasOwnProperty.call(choices, input), 'category')
  return input as keyof T
}

function building(input: unknown): Frontage {
  const { floors, setback, use } = record(input, ['floors', 'setback', 'use'])
  check(use === 'shops' || use === 'office' || use === 'homes', 'building use')
  return { use, floors: value(floors, 0, 10, 0), setback: value(setback, 0, 15) }
}

function band(input: unknown, length: number): Zone {
  const zone = record(input, ['kind', 'width', 'direction', 'level', 'locked', 'blocks'])
  const kind = choice(zone.kind, zones)
  check(zone.direction === -1 || zone.direction === 1, 'direction')
  check(typeof zone.locked === 'boolean', 'lock')
  let edge = 0
  const blocks = list(zone.blocks, acceptsBlocks(kind) ? maxBlocks : 0).map((item): Block => {
    const block = record(item, ['kind', 'start', 'length'])
    const parsed = {
      kind: choice(block.kind, blockTypes),
      start: value(block.start, edge, length),
      length: value(block.length, 1, length),
    }
    edge = blockEnd(parsed)
    check(edge <= length, 'block length')
    return parsed
  })
  return {
    kind,
    blocks,
    direction: zone.direction,
    locked: zone.locked,
    width: value(zone.width, bandMin, bandMax),
    level: value(zone.level, -0.5, 0.5),
  }
}

/** Accept only a bounded, serializable host profile. Do not spread imported properties into the scene. */
export function parseStreetProfile(input: unknown): StreetProfile {
  const data = record(input, ['name', 'width', 'length', 'bands', 'left', 'right', 'crosswalk', 'utilities'])
  check(typeof data.crosswalk === 'boolean', 'crosswalk')
  const length = value(data.length, 8, 80)
  return {
    name: readLabel(data.name, 'street name', 80),
    width: value(data.width, bandMin, streetMax),
    length,
    left: building(data.left),
    right: building(data.right),
    bands: list(data.bands, maxZones).map((b) => band(b, length)),
    crosswalk: data.crosswalk,
    utilities: list(data.utilities, maxUtilities).map((item): Utility => {
      const { kind, fraction, depth } = record(item, ['kind', 'fraction', 'depth'])
      return { kind: choice(kind, networks), fraction: value(fraction, 0, 1, 6), depth: value(depth, 0.2, 5) }
    }),
  }
}
