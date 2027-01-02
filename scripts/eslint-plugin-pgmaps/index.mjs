/**
 * PGMaps' own lint rules: the mechanical rules of AGENTS.md ("never write X, use Y"), held by the
 * linter rather than by an agent remembering the prose. Each rule says what to use instead and
 * names the document that explains why.
 *
 * `SCOPES` says where each rule applies (`files`) and where it never will (`ignores`: the shared
 * piece that owns the pattern on purpose). Files that break a rule today are excused in
 * `allowlist.json`, which only shrinks: `check-allowlist.mjs` fails on a listed file that no longer
 * breaks its rule (see `scripts/core-typecheck/exceptions.json` for the same idea).
 */

import path from 'node:path'

const SRC = 'src/**/*.{ts,tsx,mts,mjs,js}'
const TESTS = ['src/**/*.test.{ts,tsx,mjs}', 'src/**/*TestDouble.ts', 'src/lib/testing/**']

/** The forestry tools, as AGENTS.md's "Forestry tools" section and docs/forestry-tool-standard.md mean them. */
const FORESTRY = [
  'src/pages/dev-forestry/**/*.{ts,tsx}',
  'src/pages/dev-forestry-roads/**/*.{ts,tsx}',
  'src/pages/dev-forestry-volume/**/*.{ts,tsx}',
  'src/pages/block-planning/**/*.{ts,tsx}',
  'src/pages/DevForestry*.tsx',
  'src/pages/ForestryRoadWorkspace.tsx',
]

/** A static string's value, or null when the node is not one. */
function stringValue(node) {
  if (!node) return null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked
  if (node.type === 'JSXExpressionContainer') return stringValue(node.expression)
  return null
}

function propertyName(node) {
  if (!node) return null
  if (node.type === 'Identifier' || node.type === 'JSXIdentifier') return node.name
  return stringValue(node)
}

/** `import.meta.env.BASE_URL` */
function isBaseUrl(node) {
  return (
    node?.type === 'MemberExpression' &&
    propertyName(node.property) === 'BASE_URL' &&
    node.object.type === 'MemberExpression' &&
    propertyName(node.object.property) === 'env' &&
    node.object.object.type === 'MetaProperty'
  )
}

/** Whether an import's source, written in `filename`, names a module under `src/pages/` (by alias or relative path). */
function importsPage(source, filename) {
  if (typeof source !== 'string') return false
  if (/^@\/pages(\/|$)/.test(source)) return true
  if (!source.startsWith('.')) return false
  const resolved = path.posix.join(path.posix.dirname(filename.split(path.sep).join('/')), source)
  return /(^|\/)src\/pages(\/|$)/.test(resolved)
}

/** What `text.replace(find, …)` looks for, whether `find` is a string or a regular expression of one plain character. */
function searchedFor(node) {
  return node?.type === 'Literal' && node.regex ? node.regex.pattern.replace(/^\\/, '') : stringValue(node)
}

/** `text.replace(find, put)` or `replaceAll`, with both given as they are written. */
function isReplace(node, find, put) {
  return (
    node.callee.type === 'MemberExpression' &&
    ['replace', 'replaceAll'].includes(propertyName(node.callee.property)) &&
    searchedFor(node.arguments[0]) === find &&
    stringValue(node.arguments[1]) === put
  )
}

/** `new Date()` or `new Date(Date.now())`: this moment, not a stored one. */
function isNow(node) {
  if (node?.type !== 'NewExpression' || propertyName(node.callee) !== 'Date') return false
  const [at] = node.arguments
  return (
    !at ||
    (at.type === 'CallExpression' &&
      at.callee.type === 'MemberExpression' &&
      propertyName(at.callee.object) === 'Date' &&
      propertyName(at.callee.property) === 'now')
  )
}

function rule(message, create) {
  return { meta: { type: 'problem', schema: [], messages: { use: message } }, create }
}

const rules = {
  'named-button-size': rule(
    'Use size for labelled or square actions and touchSize for larger touch targets. See Control heights in docs/shared-ui.md.',
    (context) => {
      const actions = new Set(['Button', 'FileButton', 'SaveAsButton', 'CopyImageButton'])
      const check = (node, text) => {
        // Ignore descendant selectors such as [&_svg]:size-4 and flexible heights such as h-auto.
        if (
          !/(?:^|\s)(?:(?:touch|(?:max-)?(?:sm|md|lg|xl|2xl)):)*!?(?:h|size)-(?:\d+(?:\.\d+)?|\[\d[^\]]*\])(?=\s|$)/.test(
            text,
          )
        )
          return
        for (let at = node.parent; at; at = at.parent) {
          if (at.type === 'JSXElement' || at.type === 'JSXOpeningElement') return
          if (at.type !== 'JSXAttribute') continue
          if (propertyName(at.name) === 'className' && actions.has(propertyName(at.parent.name))) {
            context.report({ node, messageId: 'use' })
          }
          return
        }
      }
      return {
        Literal(node) {
          if (typeof node.value === 'string') check(node, node.value)
        },
        TemplateElement(node) {
          check(node, node.value.raw)
        },
      }
    },
  ),

  'no-empty-inert': rule(
    "React 19 reads `inert` as a boolean and drops `inert: ''` with only a console warning, leaving a hidden panel focusable. Use `inertProps(on)` (src/lib/inertProps.ts) or set `node.inert`. See docs/shared-ui.md, Hidden panels are inert.",
    (context) => ({
      JSXAttribute(node) {
        if (propertyName(node.name) === 'inert' && stringValue(node.value) === '')
          context.report({ node, messageId: 'use' })
      },
      Property(node) {
        if (propertyName(node.key) === 'inert' && stringValue(node.value) === '')
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-color-input': rule(
    'A colour a person picks is `ColorField`, never an `<input type="color">`. See docs/shared-ui.md, Colours, patterns and line styles.',
    (context) => ({
      JSXOpeningElement(node) {
        if (propertyName(node.name) !== 'input') return
        const type = node.attributes.find((a) => a.type === 'JSXAttribute' && propertyName(a.name) === 'type')
        if (type && stringValue(type.value) === 'color') context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-native-select': rule(
    'Dropdowns are the shared styled select (`StyledSelect`, or `SelectField` around it); a native `<select>` only for `multiple`. See docs/shared-ui.md, Dropdowns.',
    (context) => ({
      JSXOpeningElement(node) {
        if (propertyName(node.name) !== 'select') return
        const multiple = node.attributes.some(
          (a) => a.type === 'JSXSpreadAttribute' || propertyName(a.name) === 'multiple',
        )
        if (!multiple) context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'select-option-elements': rule(
    'A styled select reads the `<option>` and `<optgroup>` elements it is given and never renders a component, so `<MyOptions />` inside one leaves the list empty. Call a function that returns the options, or pass `options`. See docs/shared-ui.md, Dropdowns.',
    (context) => ({
      JSXOpeningElement(node) {
        const name = node.name.type === 'JSXIdentifier' ? node.name.name : null
        if (!name || !/^[A-Z]/.test(name) || name === 'Fragment') return
        // Climb out of conditions and lists to the element that would read this one as a child.
        for (let at = node.parent.parent; at; at = at.parent) {
          if (at.type === 'JSXAttribute' || /Function(Declaration|Expression)$/.test(at.type)) {
            if (at.type === 'JSXAttribute' || at.parent?.type !== 'CallExpression') return
          }
          if (at.type !== 'JSXElement') continue
          const parent = propertyName(at.openingElement.name)
          if (parent === 'SelectField' || parent === 'StyledSelect') context.report({ node, messageId: 'use' })
          if (parent !== 'Fragment' && parent !== 'optgroup') return
        }
      },
    }),
  ),

  'maplibre-namespace-import': rule(
    "MapLibre 6 has no default export: `import * as maplibregl from 'maplibre-gl'` (a test mock exports names, not `default`). See AGENTS.md, MapLibre 6.",
    (context) => ({
      ImportDeclaration(node) {
        if (node.source.value !== 'maplibre-gl') return
        for (const specifier of node.specifiers) {
          const isDefault =
            specifier.type === 'ImportDefaultSpecifier' ||
            (specifier.type === 'ImportSpecifier' && propertyName(specifier.imported) === 'default')
          if (isDefault) context.report({ node: specifier, messageId: 'use' })
        }
      },
    }),
  ),

  'no-mapbox-overlay': rule(
    "Attach deck.gl only through the toolkit's `useDeckOverlay` (`@/components/ui/map-deck`), which exposes MapLibre 6's transform first; a page's own `MapboxOverlay` draws nothing. See AGENTS.md, MapLibre 6.",
    (context) => ({
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'MapboxOverlay')
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-empty-glyphs': rule(
    "A style with `glyphs: ''` never finishes loading, so every effect gated on `isLoaded` no-ops while tests pass. Leave `glyphs` out of a stubbed style. See docs/forestry-visual-quality.md (glyphs) and AGENTS.md, Forestry visual quality.",
    (context) => ({
      Property(node) {
        if (propertyName(node.key) === 'glyphs' && stringValue(node.value) === '')
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-use-atom-refresh': rule(
    '`useAtomRefresh` mounts its atom and so starts a read the page switched off. Use `useRefresh(atom)` from src/lib/state/web/hooks.ts. See docs/state-atoms.md.',
    (context) => ({
      ImportSpecifier(node) {
        if (propertyName(node.imported) === 'useAtomRefresh') context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-base-url-data': rule(
    "A data URL goes through `withBase('/data/…')` (src/lib/dataUrl.ts), or `fetchJson`/`fetchBytes`: one built from `import.meta.env.BASE_URL` always loads from this site and breaks once its folder moves to another host. See docs/data-hosts.md.",
    (context) => ({
      TemplateLiteral(node) {
        node.expressions.forEach((expression, index) => {
          if (isBaseUrl(expression) && /^\/?data\//.test(node.quasis[index + 1].value.cooked ?? ''))
            context.report({ node, messageId: 'use' })
        })
      },
      BinaryExpression(node) {
        if (node.operator === '+' && isBaseUrl(node.left) && /^\/?data\//.test(stringValue(node.right) ?? ''))
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-utc-today': rule(
    '`new Date().toISOString().slice(0, 10)` is the day in Greenwich: from 4 or 5 in the afternoon in B.C. it is already tomorrow. Use `localDayOf()` (src/lib/localDay.ts), or `localDay` from src/lib/state/clock.ts in an atom. See AGENTS.md, Traps anywhere.',
    (context) => ({
      // The day is cut from the text: `.slice(0, 10)`, `.substring(0, 10)` or `.split('T')`.
      CallExpression(node) {
        const cut = node.callee
        if (cut.type !== 'MemberExpression' || !['slice', 'substring', 'split'].includes(propertyName(cut.property)))
          return
        if (
          propertyName(cut.property) === 'split'
            ? stringValue(node.arguments[0]) !== 'T'
            : node.arguments[1]?.value !== 10
        )
          return
        const iso = cut.object
        if (
          iso.type === 'CallExpression' &&
          iso.callee.type === 'MemberExpression' &&
          propertyName(iso.callee.property) === 'toISOString' &&
          isNow(iso.callee.object)
        )
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-private-escaper': rule(
    'Escape text with `escapeHtml` (src/lib/escapeHtml.ts) for a page or `escapeXml` (src/lib/escapeXml.ts) for SVG, KML, GPX and other XML: private copies missed quotes, or control characters that make an XML file unreadable. See AGENTS.md, Traps anywhere.',
    (context) => ({
      CallExpression(node) {
        if (isReplace(node, '&', '&amp;')) context.report({ node, messageId: 'use' })
      },
      Property(node) {
        if (stringValue(node.key) === '&' && stringValue(node.value) === '&amp;')
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-private-csv-cell': rule(
    "Write CSV cells with `csvPlain` or `csvValue` (src/lib/csv.ts), or the toolkit's `csvRows`: a private quote-doubling cell lets a name that starts with `=` run as a formula when the file is opened in a spreadsheet. See AGENTS.md, Traps anywhere.",
    (context) => ({
      CallExpression(node) {
        if (isReplace(node, '"', '""')) context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-plain-add-image': rule(
    'A plain `map.addImage` disappears on the next `setStyle`. Add map patterns and icons through `keepSymbolImages` (or `mapSymbolImages` with `addSymbolImage`), which also answers `styleimagemissing`. See docs/forestry-block-map-sheets.md and AGENTS.md, Block map sheets.',
    (context) => ({
      CallExpression(node) {
        const callee = node.callee
        if (callee.type !== 'MemberExpression' || propertyName(callee.property) !== 'addImage') return
        // A map, `mapRef.current`, `this.map`; never a jsPDF document or an exceljs workbook.
        if (/map/i.test(context.sourceCode.getText(callee.object))) context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-forestry-map-layers': rule(
    "A forestry tool's map is the toolkit's `Map`: give it data through `MapFillLayer`, `MapLineLayer`, `MapCircleLayer`, `MapRasterLayer`, `MapImageLayer` or `MapCanvasLayer`, never `map.addSource`/`map.addLayer` in a page. See docs/forestry-tool-standard.md, which lists the exceptions.",
    (context) => ({
      CallExpression(node) {
        const name = node.callee.type === 'MemberExpression' ? propertyName(node.callee.property) : null
        if (name === 'addSource' || name === 'addLayer') context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-static-whitebox': rule(
    "`whitebox-wasm` is imported dynamically (`import('whitebox-wasm')`), never from code that loads with the route, so its 4.5 MB and 17.6 MB WASM files stay lazy. See AGENTS.md, Forestry road design.",
    (context) => ({
      ImportDeclaration(node) {
        if (node.importKind === 'type') return
        if (!/^whitebox-wasm(\/|$)/.test(node.source.value)) return
        if (node.specifiers.length > 0 && node.specifiers.every((s) => s.importKind === 'type')) return
        context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'geotiff-through-shared-modules': rule(
    "Open geotiff through `openGeoTiffModule()` (src/lib/geotiff/), which registers the decoders a LERC file needs, and write a raster through `writeGeoTiff`, never geotiff.js's uncompressed `writeArrayBuffer`. See docs/raster-file-formats.md.",
    (context) => ({
      ImportExpression(node) {
        if (stringValue(node.source) === 'geotiff') context.report({ node, messageId: 'use' })
      },
      ImportSpecifier(node) {
        const declaration = node.parent
        if (declaration.source?.value === 'geotiff' && propertyName(node.imported) === 'writeArrayBuffer')
          context.report({ node, messageId: 'use' })
      },
    }),
  ),

  'no-native-scrollbar-styles': rule(
    'The application draws one overlay scrollbar over every scroller. Never add `scrollbar-gutter`, a `::-webkit-scrollbar` rule or a thin scrollbar: change the look once in `.overlay-scrollbar` (src/index.css). A scroller with no bar on purpose sets `[scrollbar-width:none]`. See docs/shared-ui.md, Scrollbars.',
    (context) => {
      const pattern = /scrollbar-gutter|::-webkit-scrollbar|scrollbar-width:\s*thin|(^|[\s:])scrollbar-thin\b/
      const check = (node, text) => {
        if (pattern.test(text)) context.report({ node, messageId: 'use' })
      }
      const inClassName = (node) => {
        for (let at = node.parent; at; at = at.parent) {
          if (at.type === 'JSXAttribute') return propertyName(at.name) === 'className'
          if (at.type === 'CallExpression')
            return at.callee.type === 'Identifier' && ['cn', 'clsx'].includes(at.callee.name)
        }
        return false
      }
      return {
        Literal(node) {
          if (typeof node.value === 'string' && inClassName(node)) check(node, node.value)
        },
        TemplateElement(node) {
          if (inClassName(node)) check(node, node.value.raw)
        },
        Property(node) {
          const key = propertyName(node.key)
          if (key === 'scrollbarGutter' || (key === 'scrollbarWidth' && stringValue(node.value) === 'thin'))
            context.report({ node, messageId: 'use' })
        },
      }
    },
  ),

  'engine-host-no-page-imports': rule(
    "The shared engine host (src/lib/engines/) imports nothing from a page: the protocol's types and functions (the scene package, its posting and negotiation, the camera, the environment, the package species) live in the host, and pages import them from there. Move what the host needs into it, or have the page hand it in as an input. See docs/agent-rules/engine-live-scenes.md.",
    (context) => {
      const check = (node, source) => {
        if (importsPage(stringValue(source) ?? source?.value, context.filename))
          context.report({ node, messageId: 'use' })
      }
      return {
        ImportDeclaration: (node) => check(node, node.source),
        ExportNamedDeclaration: (node) => node.source && check(node, node.source),
        ExportAllDeclaration: (node) => check(node, node.source),
        ImportExpression: (node) => check(node, node.source),
      }
    },
  ),
}

/** Where each rule applies, and where it never will. */
export const SCOPES = {
  'named-button-size': { files: ['src/**/*.tsx'], ignores: [] },
  'no-empty-inert': { files: [SRC], ignores: ['src/lib/inertProps.ts'] },
  'no-color-input': { files: ['src/**/*.tsx'], ignores: [] },
  'no-native-select': {
    // `StyledSelect` renders the native element for `multiple`; test doubles stand in for it.
    files: ['src/**/*.tsx'],
    ignores: ['src/components/ui/styled-select.tsx', ...TESTS],
  },
  'select-option-elements': { files: ['src/**/*.tsx'], ignores: [] },
  'maplibre-namespace-import': { files: [SRC], ignores: [] },
  'no-mapbox-overlay': { files: [SRC], ignores: [] },
  'no-empty-glyphs': { files: [SRC], ignores: [] },
  'no-use-atom-refresh': { files: [SRC], ignores: [] },
  'no-base-url-data': { files: [SRC], ignores: ['src/lib/dataUrl.ts'] },
  'no-utc-today': {
    files: [SRC],
    // Sources that keep Greenwich days themselves: NEXRAD's daily listings, and Canada's daily fire danger map.
    ignores: ['src/pages/dev-weather/nexradScan.ts', 'src/maps/aqmap/lib/wmsLayers.ts', ...TESTS],
  },
  // The one address compared as the page wrote it, not escaped for output.
  'no-private-escaper': {
    files: [SRC],
    ignores: ['src/lib/escapeHtml.ts', 'src/lib/escapeXml.ts', 'src/lib/mapHtml/collect.ts', ...TESTS],
  },
  'no-private-csv-cell': {
    files: [SRC],
    ignores: [
      // Names quoted for SQL and QGIS expressions, which double a quote the same way.
      'src/lib/fieldNotes/packageReader.ts',
      'src/lib/floodplain/testing/gpkgRead.ts',
      'src/lib/gis/geoPackage.ts',
      'src/lib/styleExchange/qgis/expression.ts',
      'src/maps/nechako/data/geopaparazzi.ts',
      'src/pages/dev-forestry/exportFilePreview.ts',
      // Goes into a saved page by itself, where the shared file cannot follow; it guards formulas the same way.
      'src/lib/mapHtml/viewer/analysis.js',
      // Tables read back by a program, which has to find the text as it was: the monitor API, the office
      // directory's own round trip, and Softree's haul table.
      'src/maps/aqmap/server/aqmapDataAdapter.ts',
      'src/pages/dev-indoor-maps/officeTable.ts',
      'src/pages/dev-forestry-roads/softreeHaulCsv.ts',
      ...TESTS,
    ],
  },
  'no-plain-add-image': { files: [SRC], ignores: ['src/lib/mapSheet/mapSymbols.ts'] },
  'no-forestry-map-layers': {
    files: FORESTRY,
    // The exceptions docs/forestry-tool-standard.md keeps on purpose.
    ignores: [
      'src/pages/dev-forestry/ForestOverlay.tsx',
      'src/pages/dev-forestry/mapCapture.ts',
      'src/pages/dev-forestry-roads/PlanView.tsx',
      ...TESTS,
    ],
  },
  'no-static-whitebox': { files: [SRC], ignores: TESTS },
  'geotiff-through-shared-modules': { files: [SRC], ignores: ['src/lib/geotiff/**', ...TESTS] },
  'no-native-scrollbar-styles': { files: ['src/**/*.tsx'], ignores: [] },
  // Tests too: a host test that needs a page's module belongs beside that page.
  'engine-host-no-page-imports': { files: ['src/lib/engines/**/*.{ts,tsx,mts,mjs,js}'], ignores: [] },
}

export default { meta: { name: 'eslint-plugin-pgmaps' }, rules }
