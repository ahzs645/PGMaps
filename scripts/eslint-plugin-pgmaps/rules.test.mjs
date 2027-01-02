import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { afterAll, describe, expect, it } from 'vitest'
import plugin, { SCOPES } from './index.mjs'
import { checkAllowlist } from './check-allowlist.mjs'

RuleTester.afterAll = afterAll
RuleTester.describe = describe
RuleTester.it = it
RuleTester.itOnly = it.only

const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
})

const run = (name, valid, invalid) =>
  tester.run(name, plugin.rules[name], {
    valid: valid.map((code) => ({ code, filename: 'src/x.tsx' })),
    invalid: invalid.map((code) => ({ code, filename: 'src/x.tsx', errors: [{ messageId: 'use' }] })),
  })

run(
  'named-button-size',
  [
    '<Button size="field" touchSize="default" className="gap-1 [&_svg]:size-4" />',
    '<Button size="icon-sm"><Icon className="size-4" /></Button>',
    '<Button className="h-auto min-h-9" />',
    '<div className="h-8" />',
  ],
  [
    '<Button size="icon" className="size-8 shrink-0" />',
    '<Button className={cn(compact && "touch:h-10")} />',
    '<SaveAsButton className={`px-2 h-9`} />',
    '<FileButton className="md:h-[30px]" />',
  ],
)

run(
  'no-empty-inert',
  ['<div {...inertProps(hidden)} />', 'node.inert = true', '<div inert={on} />', 'const p = { inert: true }'],
  ['<div inert="" />', "<div inert={''} />", "const p = { inert: '' }"],
)

run(
  'no-color-input',
  ['<ColorField value={c} onChange={set} />', '<input type="text" />', '<input type={kind} />'],
  ['<input type="color" />', "<input type={'color'} value={c} />"],
)

run(
  'no-native-select',
  ['<StyledSelect value={v} />', '<select multiple value={v} />', '<select {...props} />'],
  ['<select value={v} onChange={f}><option /></select>'],
)

run(
  'select-option-elements',
  [
    '<SelectField label="Zone">{zoneOptions(true)}</SelectField>',
    '<SelectField>{rows.map((r) => <option key={r}>{r}</option>)}</SelectField>',
    '<StyledSelect><Fragment><option /></Fragment></StyledSelect>',
    '<SelectField label={<Hint />} hintAction={<Info />}><option /></SelectField>',
    '<Panel><ZoneOptions /></Panel>',
  ],
  [
    '<SelectField><ZoneOptions /></SelectField>',
    '<StyledSelect>{open && <SiteOptions sites={sites} />}</StyledSelect>',
    '<SelectField><optgroup label="A">{rows.map((r) => <Row key={r} />)}</optgroup></SelectField>',
    '<SelectField><><Options /></></SelectField>',
  ],
)

run(
  'maplibre-namespace-import',
  [
    "import * as maplibregl from 'maplibre-gl'",
    "import { Map } from 'maplibre-gl'",
    "import type { StyleSpecification } from 'maplibre-gl'",
  ],
  ["import maplibregl from 'maplibre-gl'", "import { default as maplibregl } from 'maplibre-gl'"],
)

run(
  'no-mapbox-overlay',
  ['useDeckOverlay(layers)', 'new Overlay()'],
  ['const o = new MapboxOverlay({ interleaved: true })'],
)

run(
  'no-empty-glyphs',
  [
    'const style = { version: 8, sources: {}, layers: [] }',
    "const style = { glyphs: 'https://x/{fontstack}/{range}.pbf' }",
  ],
  ["const style = { version: 8, glyphs: '' }"],
)

run(
  'no-use-atom-refresh',
  ["import { useRefresh } from '@/lib/state/web/hooks'", "import { useAtomValue } from '@effect/atom-react'"],
  ["import { useAtomRefresh } from '@effect/atom-react'"],
)

run(
  'no-base-url-data',
  [
    "withBase('/data/flatten-pg/sources.json')",
    '`${import.meta.env.BASE_URL}help?${search}`',
    '`${import.meta.env.BASE_URL}brand/access.css`',
    '`${base}data/x.json`',
  ],
  [
    '`${import.meta.env.BASE_URL}data/flatten-pg/sources.json`',
    '`${import.meta.env.BASE_URL}/data/lidar/`',
    "import.meta.env.BASE_URL + 'data/x.json'",
  ],
)

run(
  'no-plain-add-image',
  ['keepSymbolImages(map, images)', "pdf.addImage(url, 'PNG', 0, 0, 10, 10)", 'workbook.addImage({ base64 })'],
  ['map.addImage(id, image)', 'mapRef.current.addImage(id, image)', 'this.map.addImage(id, image)'],
)

run(
  'no-forestry-map-layers',
  ['<MapFillLayer id="blocks" data={data} />', 'map.getSource(id)'],
  ["map.addSource('x', { type: 'geojson', data })", "map.addLayer({ id: 'x', type: 'line', source: 'x' })"],
)

run(
  'no-static-whitebox',
  [
    "const w = await import('whitebox-wasm')",
    "type Whitebox = typeof import('whitebox-wasm')",
    "import type { Tool } from 'whitebox-wasm/tools'",
  ],
  ["import { initTools } from 'whitebox-wasm/tools'", "import * as whitebox from 'whitebox-wasm'"],
)

run(
  'geotiff-through-shared-modules',
  [
    'const geotiff = await openGeoTiffModule()',
    "import { fromArrayBuffer } from 'geotiff'",
    "import type { GeoTIFF } from 'geotiff'",
  ],
  ["const geotiff = await import('geotiff')", "import { writeArrayBuffer } from 'geotiff'"],
)

run(
  'no-native-scrollbar-styles',
  [
    '<div className="overflow-auto [scrollbar-width:none]" />',
    "<div className={cn('overflow-x-auto', open && 'p-2')} />",
    "const label = 'scrollbar-gutter'",
  ],
  [
    '<div className="overflow-auto [scrollbar-gutter:stable]" />',
    '<div className="[&::-webkit-scrollbar]:hidden" />',
    "<div className={cn('overflow-auto', 'scrollbar-thin')} />",
    '<div className={`a ${b} [scrollbar-width:thin]`} />',
    "<div style={{ scrollbarGutter: 'stable' }} />",
  ],
)

// Written in the engine host, so a relative path is read from there.
tester.run('engine-host-no-page-imports', plugin.rules['engine-host-no-page-imports'], {
  valid: [
    "import { packScene } from './scenePosting'",
    "import type { ScenePackage } from '@/lib/engines/scenePackage'",
    "import { sunPosition } from '@/lib/geo/solarPosition'",
    "import { withBase } from '../dataUrl'",
    "export { ENGINE_CLOUDS } from './environment'",
    "const pages = '@/pages/x'",
  ].map((code) => ({ code, filename: 'src/lib/engines/x.ts' })),
  invalid: [
    "import type { ScenePackage } from '@/pages/dev-forestry/scenePackage'",
    "import { forest } from '../../pages/dev-forestry/forest'",
    "export { ENGINE_CLOUDS } from '@/pages/dev-forestry/externalRenderers'",
    "export * from '../../pages/dev-ski-hills/rideScene'",
    "const m = await import('@/pages/DevSkiHills')",
  ].map((code) => ({ code, filename: 'src/lib/engines/x.test.ts', errors: [{ messageId: 'use' }] })),
})

run(
  'no-utc-today',
  [
    'const day = localDayOf()',
    'const at = new Date().toISOString()',
    'const day = new Date(scene.acquired).toISOString().slice(0, 10)',
    'const minute = new Date().toISOString().slice(0, 16)',
  ],
  [
    'const day = new Date().toISOString().slice(0, 10)',
    'const day = new Date(Date.now()).toISOString().substring(0, 10)',
    "const [day] = new Date().toISOString().split('T')",
    'const file = `backup-${new Date().toISOString().slice(0, 10)}.json`',
  ],
)

run(
  'no-private-escaper',
  ['escapeHtml(name)', "text.replace(/&amp;/g, '&')", "const plain = { '&amp;': '&' }", "url.replace(/&/g, ' and ')"],
  [
    "text.replace(/&/g, '&amp;').replace(/</g, '&lt;')",
    "text.replaceAll('&', '&amp;')",
    "const entities = { '&': '&amp;', '<': '&lt;' }",
  ],
)

run(
  'no-private-csv-cell',
  ['csvPlain(name)', `text.replace(/"/g, "'")`, `text.replace(/""/g, '"')`],
  ['`"${text.replace(/"/g, \'""\')}"`', `'"' + text.replaceAll('"', '""') + '"'`],
)

describe('the plugin', () => {
  it('scopes every rule and has a rule for every scope', () => {
    expect(Object.keys(SCOPES).sort()).toEqual(Object.keys(plugin.rules).sort())
  })

  it('names what to use instead and a document in every message', () => {
    for (const [name, rule] of Object.entries(plugin.rules))
      expect(rule.meta.messages.use, name).toMatch(/(docs\/[\w./-]+\.md|AGENTS\.md)/)
  })
})

describe('allowlist.json', () => {
  it('excuses only files that still break their rule', async () => {
    expect(await checkAllowlist()).toEqual([])
  }, 60_000)

  it('fails on a listed file that is clean, missing or under an unknown rule', async () => {
    const problems = await checkAllowlist({
      'no-native-select': ['src/lib/dataUrl.ts', 'src/no/such/file.tsx'],
      'no-such-rule': [],
    })
    expect(problems).toEqual([
      'no-native-select: src/no/such/file.tsx does not exist; remove it from the list',
      'no-such-rule: no such rule',
      'no-native-select: src/lib/dataUrl.ts no longer breaks the rule; remove it from allowlist.json',
    ])
  }, 60_000)
})
