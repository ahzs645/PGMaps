import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { mapColours } from '@/lib/mapApps/colours'
import type { Place } from '@/lib/mapApps/places'

const root = join(import.meta.dirname, '../../..')

it('gives MapLibre Android four sides of padding round an icon', () => {
  const files = ['apps/mobile/src', 'src/lib/mapApps', 'packages/map-apps/src'].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
      .map((file) => folder + '/' + file),
  )
  // One number closes the app there.
  expect(files.filter((file) => /'icon-padding': *\d/.test(readFileSync(join(root, file), 'utf8')))).toEqual([])
})

it('matches rows by text, since MapLibre Android rejects a list of numbers', () => {
  const place = (legendLabel: string, color: string): Place => ({
    title: legendLabel,
    layer: 'Wells',
    detail: [],
    geometry: { type: 'Point', coordinates: [-122, 53] },
    legendLabel,
    color,
  })
  const { paint } = mapColours('bcer', [
    place('Vertical', '#2563eb'),
    place('Vertical', '#2563eb'),
    place('Horizontal', '#f97316'),
  ])
  expect(Array.isArray(paint)).toBe(true)
  expect(JSON.stringify(paint)).toMatch(/^\["match",\["to-string",\["get","row"\]\],\["\d/)
})
