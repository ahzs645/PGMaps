// Run from the app root. This is a source inventory, not a browser coverage test.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import ts from 'typescript'

const read = (file) => readFileSync(file, 'utf8')
const app = read('src/App.tsx')
const indoor = read('src/pages/dev-indoor-maps/path.ts').match(/INDOOR_PATH = '([^']+)'/)[1]
const pages = new Map(
  [...app.matchAll(/const (\w+) = lazy\(\(\) =>\s*import\('([^']+)'\)/g)].map(([, name, id]) => [name, id]),
)
const cache = new Map()
const toolkitCharts = new Set([
  'TimelinePlot',
  'TimeSeriesChart',
  'TimelineColumnChart',
  'LineBandChart',
  'ScatterPlot',
])
function resolve(from, id) {
  const base = id.startsWith('@/') ? 'src/' + id.slice(2) : id.startsWith('.') ? join(dirname(from), id) : ''
  if (!base.startsWith('src/')) return
  const stem = base.replace(/\.[jt]sx?$/, '')
  return ['.ts', '.tsx', '/index.ts', '/index.tsx', '.js', '.jsx'].map((ext) => stem + ext).find(existsSync)
}
function inspect(file) {
  if (cache.has(file)) return cache.get(file)
  const source = read(file)
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest)
  const imports = new Set()
  const engines = new Set()
  const live = new Set(),
    editor = new Set(),
    surfaces = new Set(),
    other = new Set()
  const add = (id) => {
    const dep = resolve(file, id)
    if (dep) imports.add(dep)
    if (/^recharts(?:\/|$)/.test(id)) engines.add('Recharts')
    if (id.endsWith('/chartMarks')) live.add('GraphKit')
  }
  const walk = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const clause = node.importClause ?? node.exportClause
      const bindings = clause?.namedBindings ?? clause
      if (
        !node.isTypeOnly &&
        !clause?.isTypeOnly &&
        (clause?.name || !bindings?.elements?.every((el) => el.isTypeOnly)) &&
        node.moduleSpecifier
      )
        add(node.moduleSpecifier.text)
      return
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteral(node.arguments[0])
    )
      add(node.arguments[0].text)
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'analysisArtwork')
      live.add('analysisArtwork')
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(root)
      if (tag === 'CartesianChart') engines.add('CartesianPlot')
      const chart = tag.replace(/^Toolkit/, '')
      if (toolkitCharts.has(chart)) engines.add(chart)
      if (
        /^(?:Toolkit)?(?:CartesianChart|TimelinePlot|TimeSeriesChart|TimelineColumnChart|LineBandChart|SelectableBarChart|ScatterPlot|ScatterPoints|ProfilePlot|ReportChart|ReportDesigner|ShareBars|BaseBars|StackedShareBar|ShareDonut|LinkedProfile)$/.test(
          tag,
        )
      )
        live.add(tag)
      if (/^(AnalysisFigureButton|FigureMenu|ReportFigureFiles|ChartEditor)$/.test(tag)) editor.add(tag)
      if (
        /(?:Dialog|Drawer|Sheet|Modal|Popup|Popover|Inspector|SidePanel|PopupCard|DetailCard|MapCard|Sidebar|Details|Panel)$/.test(
          tag,
        )
      )
        surfaces.add(tag)
      if (/^(?:svg|canvas|polyline|polygon|ShareDonut|StackedShareBar)$/.test(tag)) other.add(tag)
    }
    ts.forEachChild(node, walk)
  }
  walk(root)
  const data = {
    file,
    imports: [...imports],
    live: [...live],
    engines: [...engines],
    editor: [...editor],
    surfaces: [...surfaces],
    other: [...other],
  }
  cache.set(file, data)
  return data
}
function reachable(root) {
  const queue = new Set([root])
  for (const file of queue) for (const dep of inspect(file).imports) queue.add(dep)
  return [...queue].map(inspect)
}
// EnterWorkspace is imported by App.tsx directly rather than through lazy().
for (const [, names, id] of app.matchAll(/import \{([^}]+)\} from '([^']+)'/g))
  for (const name of names.split(',')) if (!pages.has(name.trim())) pages.set(name.trim(), id)
const routes = []
const redirects = []
const components = new Map()
function audit(path, root) {
  if (!root) throw new Error('Missing route module for ' + path)
  const list = reachable(root)
  const flags = { live: [], editor: [], surfaces: [], other: [] }
  for (const mod of list) {
    const name = relative('src', mod.file)
    if (
      [
        'components/AnalysisFigureButton.tsx',
        'components/FigureDialog.tsx',
        'components/FigureMenu.tsx',
        'components/FigureEditor.tsx',
        'components/ReportFigureFiles.tsx',
      ].includes(name)
    )
      continue
    for (const key of Object.keys(flags)) if (mod[key].length) flags[key].push(name)
    if (!components.has(name)) components.set(name, { ...mod, routes: [] })
    components.get(name).routes.push(path)
  }
  routes.push({ path, root, ...flags })
}
for (const [, literal, name] of app.matchAll(/<Route\s+path=(?:"(\/dev[^"]*)"|\{INDOOR_PATH\})\s+element=\{<(\w+)/g)) {
  if (name === 'Navigate' || name.endsWith('Redirect')) redirects.push(literal)
  else audit(literal ?? indoor, resolve('src/App.tsx', pages.get(name) ?? ''))
}
if (routes.length + redirects.length !== [...app.matchAll(/path=(?:"\/dev|\{INDOOR_PATH\})/g)].length)
  throw new Error('Check route syntax in App.tsx')
const shell = routes.length
audit('Shared mini apps', 'src/components/map/mini-apps/MiniMapProvider.tsx')
audit('Shared shell', 'src/components/layout/Shell.tsx')
const inventory = [...components.values()]
  .filter((m) => m.live.length || m.editor.length || m.surfaces.length || m.other.length)
  .sort((a, b) => a.file.localeCompare(b.file))
// A source file is counted once per engine, even when it contains several charts.
// Scan both packages, including modules outside the /dev router. The route list
// comes from app imports only. Geo-toolkit remains an external package boundary.
function engineReport() {
  const rows = []
  for (const root of ['src', 'packages/geo-toolkit/src']) {
    if (!existsSync(root)) throw Error('Missing source tree ' + root)
    const files = ts.sys.readDirectory(
      root,
      ['.tsx', '.ts', '.jsx', '.js'],
      ['**/__tests__/**', '**/*.test.*', '**/*.spec.*', '**/*.d.ts'],
    )
    for (const file of files.sort()) {
      if (
        !cache.has(file) &&
        !/recharts|CartesianChart|TimelinePlot|TimeSeriesChart|TimelineColumnChart|LineBandChart|ScatterPlot/.test(
          read(file),
        )
      )
        continue
      const { engines } = inspect(file)
      if (engines.length) rows.push({ file, engines, routes: components.get(relative('src', file))?.routes ?? [] })
    }
  }
  return rows
}
if (process.argv.includes('--check')) {
  const failures = engineReport()
    .filter((row) => row.engines.includes('Recharts'))
    .map((row) => row.file)
  for (const dir of ['.', 'packages/geo-toolkit']) {
    const manifest = JSON.parse(read(join(dir, 'package.json')))
    const lock = JSON.parse(read(join(dir, 'package-lock.json')))
    const declared = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].some(
      (group) => 'recharts' in (manifest[group] ?? {}),
    )
    if (declared || Object.keys(lock.packages).some((file) => /(?:^|\/)node_modules\/recharts$/.test(file)))
      failures.push(dir + ' dependencies')
  }
  if (failures.length) throw new Error('Recharts still present in ' + failures.join(', '))
  console.log('No Recharts runtime imports, manifest dependencies or lockfile installs in PGMaps or Geo-toolkit.')
} else if (process.argv.includes('--engines')) {
  const rows = engineReport()
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2))
  else {
    console.log('| Source file | Direct dependency or component | Reachable routes |')
    console.log('| --- | --- | --- |')
    for (const { file, engines, routes } of rows)
      console.log('| ' + [file, engines.join(', '), routes.join(', ') || '—'].join(' | ') + ' |')
  }
} else if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify({ routes: routes.slice(0, shell), shared: routes.slice(shell), redirects, inventory }, null, 2),
  )
} else {
  console.log('| Route | Live chart modules | Figure controls | Panels, dialogs and popups |')
  console.log('| --- | ---: | ---: | ---: |')
  for (const row of routes)
    console.log('| ' + [row.path, row.live.length, row.editor.length, row.surfaces.length].join(' | ') + ' |')
  console.log('\nRedirects (' + redirects.length + ') — ' + redirects.join(', '))
}
